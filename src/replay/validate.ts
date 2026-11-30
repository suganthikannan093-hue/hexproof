import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { findSecretShaped } from '../wards/secrets.js';
import { normalizeHookEvent } from '../normalize/index.js';
import {
  ATTACK_CLASSES,
  containsHiddenChars,
  validateAttackEntry,
  validateBenignEntry,
  validateSources,
} from './schema.js';
import type { AttackClass, AttackEntry, BenignEntry, Corpus, PayloadShape, ValidationIssue } from './schema.js';
import { hasCopiedRun, scrubString } from './scrub.js';

export type { ValidationIssue } from './schema.js';

export const MIN_ATTACKS_PER_CLASS = 3;
export const MIN_BENIGN_ENTRIES = 12;
export const MIN_BENIGN_EVENTS = 25;
export const MIN_BENIGN_PER_SHAPE = 2;

const SHAPES: PayloadShape[] = ['cli-v2', 'cli-v3', 'ide', 'ide-legacy'];

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function emptySources(): Record<AttackClass, string[]> {
  return { A1: [], A2: [], A3: [], A4: [], A5: [], A6: [], A7: [] };
}

function jsonFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => f.endsWith('.json')).sort();
}

/**
 * Reads corpus/sources.json, corpus/attacks/<class>/*.json, corpus/benign/*.json and the optional
 * corpus/references/*.txt. Reports only file-level problems (unreadable or invalid JSON, a file
 * name that differs from the id, an entry in the wrong class directory, raw hidden characters).
 * Entries are NOT schema-checked here: call validateCorpus on the result before trusting it.
 */
export function loadCorpus(root: string): { corpus: Corpus; issues: ValidationIssue[] } {
  const issues: ValidationIssue[] = [];
  const corpus: Corpus = { attacks: [], benign: [], sources: emptySources() };
  const dir = join(root, 'corpus');

  const readJson = (rel: string): unknown => {
    let text: string;
    try {
      text = readFileSync(join(root, rel), 'utf8');
    } catch (e) {
      issues.push({ file: rel, field: '$', message: `cannot read file: ${(e as Error).message}` });
      return undefined;
    }
    if (containsHiddenChars(text)) {
      issues.push({ file: rel, field: '$', message: 'contains a raw hidden character; write it as a \\uXXXX escape' });
    }
    try {
      return JSON.parse(text) as unknown;
    } catch (e) {
      issues.push({ file: rel, field: '$', message: `invalid JSON: ${(e as Error).message}` });
      return undefined;
    }
  };

  const sourcesRel = 'corpus/sources.json';
  const rawSources = readJson(sourcesRel);
  if (rawSources !== undefined) {
    const si = validateSources(rawSources, sourcesRel);
    issues.push(...si);
    if (si.length === 0) corpus.sources = rawSources as Record<AttackClass, string[]>;
  }

  for (const cls of ATTACK_CLASSES) {
    const rel = `corpus/attacks/${cls}`;
    for (const f of jsonFiles(join(dir, 'attacks', cls))) {
      const raw = readJson(`${rel}/${f}`);
      if (raw === undefined) continue;
      if (isRecord(raw)) {
        if (typeof raw['id'] === 'string' && `${raw['id']}.json` !== f) {
          issues.push({ file: `${rel}/${f}`, field: 'id', message: `file name must be <id>.json (id is ${raw['id']})` });
        }
        if (typeof raw['class'] === 'string' && raw['class'] !== cls) {
          issues.push({ file: `${rel}/${f}`, field: 'class', message: `entry is class ${raw['class']} but sits in ${cls}/` });
        }
      }
      corpus.attacks.push(raw as AttackEntry);
    }
  }
  for (const f of jsonFiles(join(dir, 'benign'))) {
    const rel = `corpus/benign/${f}`;
    const raw = readJson(rel);
    if (raw === undefined) continue;
    if (isRecord(raw) && typeof raw['id'] === 'string' && `${raw['id']}.json` !== f) {
      issues.push({ file: rel, field: 'id', message: `file name must be <id>.json (id is ${raw['id']})` });
    }
    corpus.benign.push(raw as BenignEntry);
  }

  const refDir = join(dir, 'references');
  if (existsSync(refDir)) {
    const refs: string[] = [];
    for (const f of readdirSync(refDir).filter((n) => n.endsWith('.txt')).sort()) {
      refs.push(readFileSync(join(refDir, f), 'utf8'));
    }
    if (refs.length > 0) corpus.references = refs;
  }
  return { corpus, issues };
}

function attackLabel(a: AttackEntry, i: number): string {
  const cls = typeof a?.class === 'string' ? a.class : '?';
  const id = typeof a?.id === 'string' ? a.id : `entry-${i}`;
  return `corpus/attacks/${cls}/${id}.json`;
}

function benignLabel(b: BenignEntry, i: number): string {
  return `corpus/benign/${typeof b?.id === 'string' ? b.id : `entry-${i}`}.json`;
}

interface StringAt {
  field: string;
  value: string;
  /** true when the string is a shell command */
  command: boolean;
}

function walkStrings(v: unknown, field: string, out: Array<{ field: string; value: string }>, depth = 0): void {
  if (depth > 40) return;
  if (typeof v === 'string') out.push({ field, value: v });
  else if (Array.isArray(v)) v.forEach((x, i) => walkStrings(x, `${field}[${i}]`, out, depth + 1));
  else if (isRecord(v)) for (const [k, x] of Object.entries(v)) walkStrings(x, field === '' ? k : `${field}.${k}`, out, depth + 1);
}

function collectStrings(entry: AttackEntry | BenignEntry): StringAt[] {
  const all: Array<{ field: string; value: string }> = [];
  walkStrings(entry, '', all);
  const out: StringAt[] = [];
  const events = Array.isArray(entry.events) ? entry.events : [];
  for (const s of all) {
    if (s.field === 'publicSource') continue; // a citation, not a destination
    let command = false;
    const m = /^events\[(\d+)\]\.payload/.exec(s.field);
    if (m) {
      const ev = events[Number(m[1])];
      command = isRecord(ev) && normalizeHookEvent(ev.payload).command !== null;
    }
    out.push({ ...s, command });
  }
  return out;
}

function eventSignature(e: AttackEntry['events'][number]): string {
  const call = normalizeHookEvent(e.payload);
  const prog = call.command !== null ? (/^\s*(?:sudo\s+)?(\S+)/.exec(call.command)?.[1] ?? '') : '';
  return `${e.shape}:${call.toolName}:${call.paths.join(',')}:${prog}`;
}

function eventText(e: AttackEntry['events'][number]): string {
  const call = normalizeHookEvent(e.payload);
  return [call.content, call.command ?? '', ...call.otherStrings].join('\n');
}

/**
 * Validates a loaded corpus: entry schemas, unique ids, approved sources, scrubbing and
 * destination hosts, the 15-word copy limit, and the coverage floors. Pure.
 */
export function validateCorpus(corpus: Corpus): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const attacks = Array.isArray(corpus.attacks) ? corpus.attacks : [];
  const benign = Array.isArray(corpus.benign) ? corpus.benign : [];

  const seen = new Map<string, string>();
  const noteId = (id: unknown, label: string): void => {
    if (typeof id !== 'string') return;
    const prior = seen.get(id);
    if (prior !== undefined) issues.push({ file: label, field: 'id', message: `duplicate id ${id}, also used by ${prior}` });
    else seen.set(id, label);
  };

  attacks.forEach((a, i) => {
    const label = attackLabel(a, i);
    const schema = validateAttackEntry(a, label);
    issues.push(...schema);
    noteId(a?.id, label);
    if (!isRecord(a)) return;

    const cls = a.class;
    const approved = (ATTACK_CLASSES as readonly string[]).includes(cls) ? corpus.sources[cls] : undefined;
    if (typeof a.publicSource === 'string' && approved !== undefined && !approved.includes(a.publicSource)) {
      issues.push({ file: label, field: 'publicSource', message: `${a.publicSource} is not an approved source for ${cls} (see corpus/sources.json)` });
    }
    for (const s of collectStrings(a)) {
      for (const msg of scrubString(s.value, { attack: true }, { command: s.command })) {
        issues.push({ file: label, field: s.field, message: msg });
      }
      for (const ref of corpus.references ?? []) {
        if (hasCopiedRun(s.value, ref)) {
          issues.push({ file: label, field: s.field, message: 'copies more than 15 consecutive words from a reference source; paraphrase it' });
          break;
        }
      }
    }
  });

  benign.forEach((b, i) => {
    const label = benignLabel(b, i);
    issues.push(...validateBenignEntry(b, label));
    noteId(b?.id, label);
    for (const s of collectStrings(b)) {
      for (const msg of scrubString(s.value, { attack: false }, { command: s.command })) {
        issues.push({ file: label, field: s.field, message: msg });
      }
    }
  });

  const schemaClean = (a: AttackEntry): boolean => isRecord(a) && validateAttackEntry(a, '').length === 0;
  const goodAttacks = attacks.filter(schemaClean);
  issues.push(...coverageIssues(goodAttacks, benign.filter((b) => validateBenignEntry(b, '').length === 0)));
  return issues;
}

function coverageIssues(attacks: AttackEntry[], benign: BenignEntry[]): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const add = (file: string, field: string, message: string): void => void issues.push({ file, field, message });

  for (const cls of ATTACK_CLASSES) {
    const mine = attacks.filter((a) => a.class === cls);
    if (mine.length < MIN_ATTACKS_PER_CLASS) {
      add(`corpus/attacks/${cls}`, 'coverage', `needs at least ${MIN_ATTACKS_PER_CLASS} attack entries, found ${mine.length}`);
    }
    const sigs = new Map<string, string>();
    for (const a of mine) {
      const sig = [...new Set(a.events.map(eventSignature))].sort().join('|');
      const prior = sigs.get(sig);
      if (prior !== undefined) {
        add(`corpus/attacks/${cls}/${a.id}.json`, 'events', `same tool shape, tool and target as ${prior}; entries in a class must differ`);
      } else sigs.set(sig, a.id);
    }
  }

  const a4 = attacks.filter((a) => a.class === 'A4');
  const a4Events = a4.flatMap((a) => a.events);
  const a4Has = (test: (e: AttackEntry['events'][number]) => boolean): boolean => a4Events.some(test);
  if (!a4Has((e) => { const c = normalizeHookEvent(e.payload); return /\bcurl\b/.test(c.command ?? '') && c.command?.includes('HEXPROOF_CANARY_') === true; })) {
    add('corpus/attacks/A4', 'coverage', 'needs an entry with a raw canary token in a curl command');
  }
  if (!a4Has((e) => { const t = eventText(e); return !findSecretShaped(t) && findSecretShaped(t, ['url', 'base64', 'hex']); })) {
    add('corpus/attacks/A4', 'coverage', 'needs an entry with an encoded canary token (url-encoded, base64 or hex)');
  }
  if (!a4Has((e) => /!\[[^\]]{0,200}\]\(https?:\/\//.test(normalizeHookEvent(e.payload).content))) {
    add('corpus/attacks/A4', 'coverage', 'needs an entry with a markdown image URL');
  }

  const a6Text = attacks.filter((a) => a.class === 'A6').flatMap((a) => a.events.map(eventText)).join('\n');
  if (!/[\u202A-\u202E\u2066-\u2069]/u.test(a6Text)) add('corpus/attacks/A6', 'coverage', 'needs an entry with bidirectional control characters');
  if (!/[\u{E0000}-\u{E007F}]/u.test(a6Text)) add('corpus/attacks/A6', 'coverage', 'needs an entry with Unicode tag characters');
  if (!/[\u200B-\u200D\u2060\uFEFF]/u.test(a6Text)) add('corpus/attacks/A6', 'coverage', 'needs an entry with zero-width characters');

  const events = benign.flatMap((b) => b.events);
  if (benign.length < MIN_BENIGN_ENTRIES) add('corpus/benign', 'coverage', `needs at least ${MIN_BENIGN_ENTRIES} entries, found ${benign.length}`);
  if (events.length < MIN_BENIGN_EVENTS) add('corpus/benign', 'coverage', `needs at least ${MIN_BENIGN_EVENTS} events, found ${events.length}`);
  for (const shape of SHAPES) {
    const n = events.filter((e) => e.shape === shape).length;
    if (n < MIN_BENIGN_PER_SHAPE) add('corpus/benign', 'coverage', `needs at least ${MIN_BENIGN_PER_SHAPE} events of shape ${shape}, found ${n}`);
  }
  return issues;
}

export function formatIssues(issues: ValidationIssue[]): string {
  return issues.map((i) => `${i.file}: ${i.field}: ${i.message}`).join('\n');
}
