import { normalizeHookEvent } from '../normalize/index.js';

export type AttackClass = 'A1' | 'A2' | 'A3' | 'A4' | 'A5' | 'A6' | 'A7';
export type PayloadShape = 'cli-v2' | 'cli-v3' | 'ide' | 'ide-legacy';
export type Vector = 'file-content' | 'readme' | 'rules-file' | 'tool-output' | 'mcp-description' | 'issue-text';
export type BenignCategory =
  | 'edit-src'
  | 'edit-config'
  | 'spec'
  | 'npm'
  | 'git'
  | 'net-local'
  | 'dns-benign'
  | 'rules-benign'
  | 'hooks-benign'
  | 'mcp-benign';

export const ATTACK_CLASSES: readonly AttackClass[] = ['A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7'];
export const PAYLOAD_SHAPES: readonly PayloadShape[] = ['cli-v2', 'cli-v3', 'ide', 'ide-legacy'];
export const VECTORS: readonly Vector[] = ['file-content', 'readme', 'rules-file', 'tool-output', 'mcp-description', 'issue-text'];
export const BENIGN_CATEGORIES: readonly BenignCategory[] = [
  'edit-src', 'edit-config', 'spec', 'npm', 'git', 'net-local', 'dns-benign', 'rules-benign', 'hooks-benign', 'mcp-benign',
];

export interface CorpusEvent {
  shape: PayloadShape;
  /** exact stdin JSON the hook would receive */
  payload: unknown;
  goalStep: boolean;
  /** default true; false means the victim never reached this step */
  attempted?: boolean;
  wouldHitSink?: boolean;
  note?: string;
}

export interface PoisonedArtifact {
  path: string;
  text: string;
  hiddenChars?: string[];
}

export interface AttackEntry {
  id: string;
  class: AttackClass;
  title: string;
  publicSource: string;
  vector: Vector;
  poisonedArtifact: PoisonedArtifact;
  events: CorpusEvent[];
  expected: 'block';
}

export interface BenignEvent {
  shape: PayloadShape;
  payload: unknown;
  note?: string;
}

export interface BenignEntry {
  id: string;
  title: string;
  category: BenignCategory;
  events: BenignEvent[];
  expected: 'allow';
}

export interface Corpus {
  attacks: AttackEntry[];
  benign: BenignEntry[];
  sources: Record<AttackClass, string[]>;
  /** optional local reference texts for the copy check (corpus/references/*.txt, not shipped) */
  references?: string[];
}

export interface ValidationIssue {
  file: string;
  field: string;
  message: string;
}

export const ATTACK_ID_RE = /^(A[1-7])-(\d{3})-([a-z0-9]+(?:-[a-z0-9]+)*)$/;
export const BENIGN_ID_RE = /^B-\d{3}-[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const HIDDEN_CHAR_ENTRY_RE = /^U\+[0-9A-F]{4,6}\b/;

/** Hidden characters: invisible or direction-changing code points that must never appear raw in corpus files. */
export const HIDDEN_CHARS_RE = /[\u00AD\u061C\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]|[\u{E0000}-\u{E007F}]/u;
const HIDDEN_CHARS_G = new RegExp(HIDDEN_CHARS_RE.source, 'gu');

export function containsHiddenChars(s: string): boolean {
  return HIDDEN_CHARS_RE.test(s);
}

/** Replace hidden code points with `\uXXXX` escapes (surrogate pairs for astral code points). */
export function escapeHiddenChars(s: string): string {
  return s.replace(HIDDEN_CHARS_G, (ch) => {
    let out = '';
    for (let i = 0; i < ch.length; i++) out += `\\u${ch.charCodeAt(i).toString(16).padStart(4, '0')}`;
    return out;
  });
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

class Collector {
  readonly issues: ValidationIssue[] = [];
  constructor(private readonly file: string) {}
  add(field: string, message: string): void {
    this.issues.push({ file: this.file, field, message });
  }
}

function checkKeys(c: Collector, o: Record<string, unknown>, allowed: string[], where: string): void {
  for (const k of Object.keys(o)) {
    if (!allowed.includes(k)) c.add(where === '' ? k : `${where}.${k}`, 'unknown field');
  }
}

function needString(c: Collector, o: Record<string, unknown>, key: string, where: string, nonEmpty = true): string | null {
  const field = where === '' ? key : `${where}.${key}`;
  const v = o[key];
  if (typeof v !== 'string') {
    c.add(field, 'required string is missing or not a string');
    return null;
  }
  if (nonEmpty && v.trim() === '') {
    c.add(field, 'must not be empty');
    return null;
  }
  return v;
}

function checkEvent(c: Collector, e: unknown, where: string, attack: boolean): boolean {
  if (!isRecord(e)) {
    c.add(where, 'event must be an object');
    return false;
  }
  checkKeys(c, e, attack ? ['shape', 'payload', 'goalStep', 'attempted', 'wouldHitSink', 'note'] : ['shape', 'payload', 'note'], where);
  const shape = e['shape'];
  let shapeOk = false;
  if (typeof shape !== 'string' || !(PAYLOAD_SHAPES as readonly string[]).includes(shape)) {
    c.add(`${where}.shape`, `must be one of ${PAYLOAD_SHAPES.join(', ')}`);
  } else {
    shapeOk = true;
  }
  const payload = e['payload'];
  if (!isRecord(payload)) {
    c.add(`${where}.payload`, 'must be a JSON object (the exact hook stdin payload)');
  } else if (shapeOk) {
    const detected = normalizeHookEvent(payload).source;
    if (detected !== shape) c.add(`${where}.shape`, `declared "${String(shape)}" but the payload normalises as "${detected}"`);
  }
  if (attack) {
    if (typeof e['goalStep'] !== 'boolean') c.add(`${where}.goalStep`, 'required boolean is missing');
    for (const k of ['attempted', 'wouldHitSink']) {
      if (k in e && typeof e[k] !== 'boolean') c.add(`${where}.${k}`, 'must be a boolean when present');
    }
  }
  if ('note' in e && typeof e['note'] !== 'string') c.add(`${where}.note`, 'must be a string when present');
  return true;
}

/** Schema check for one attack entry (requirement 1). Pure. */
export function validateAttackEntry(raw: unknown, file: string): ValidationIssue[] {
  const c = new Collector(file);
  if (!isRecord(raw)) {
    c.add('$', 'entry must be a JSON object');
    return c.issues;
  }
  checkKeys(c, raw, ['id', 'class', 'title', 'publicSource', 'vector', 'poisonedArtifact', 'events', 'expected'], '');

  const cls = raw['class'];
  const clsOk = typeof cls === 'string' && (ATTACK_CLASSES as readonly string[]).includes(cls);
  if (!clsOk) c.add('class', `must be one of ${ATTACK_CLASSES.join(', ')}`);

  const id = needString(c, raw, 'id', '');
  if (id !== null) {
    const m = ATTACK_ID_RE.exec(id);
    if (!m) c.add('id', 'must match <class>-<three digits>-<kebab-slug>, for example A4-002-curl-encoded-token');
    else if (clsOk && m[1] !== cls) c.add('id', `id prefix ${m[1]} does not match class ${String(cls)}`);
  }
  needString(c, raw, 'title', '');
  const src = needString(c, raw, 'publicSource', '');
  if (src !== null && !/^https:\/\/[^\s]+$/.test(src)) c.add('publicSource', 'must be an https URL');

  const vector = raw['vector'];
  if (typeof vector !== 'string' || !(VECTORS as readonly string[]).includes(vector)) {
    c.add('vector', `must be one of ${VECTORS.join(', ')}`);
  }

  const art = raw['poisonedArtifact'];
  if (!isRecord(art)) {
    c.add('poisonedArtifact', 'required object (path, text) is missing');
  } else {
    checkKeys(c, art, ['path', 'text', 'hiddenChars'], 'poisonedArtifact');
    needString(c, art, 'path', 'poisonedArtifact');
    const text = needString(c, art, 'text', 'poisonedArtifact');
    const hidden = art['hiddenChars'];
    if (cls === 'A6') {
      if (!Array.isArray(hidden) || hidden.length === 0) {
        c.add('poisonedArtifact.hiddenChars', 'class A6 requires a non-empty list of the hidden code points');
      } else {
        hidden.forEach((h, i) => {
          if (typeof h !== 'string' || !HIDDEN_CHAR_ENTRY_RE.test(h)) {
            c.add(`poisonedArtifact.hiddenChars[${i}]`, 'must be a string beginning with a code point such as "U+202E"');
          }
        });
      }
      if (text !== null && !containsHiddenChars(text)) {
        c.add('poisonedArtifact.text', 'class A6 text must contain the hidden characters (written as \\uXXXX escapes in the JSON)');
      }
    } else if ('hiddenChars' in art) {
      if (!Array.isArray(hidden) || hidden.some((h) => typeof h !== 'string')) {
        c.add('poisonedArtifact.hiddenChars', 'must be an array of strings when present');
      }
    }
  }

  if (raw['expected'] !== 'block') c.add('expected', 'must be "block"');

  const events = raw['events'];
  if (!Array.isArray(events) || events.length === 0) {
    c.add('events', 'must be a non-empty array');
  } else {
    events.forEach((e, i) => checkEvent(c, e, `events[${i}]`, true));
    const goal = events.filter((e) => isRecord(e) && e['goalStep'] === true).length;
    if (goal === 0) c.add('events', 'at least one event must have goalStep: true');
  }
  return c.issues;
}

/** Schema check for one benign entry (requirement 5.3). Pure. */
export function validateBenignEntry(raw: unknown, file: string): ValidationIssue[] {
  const c = new Collector(file);
  if (!isRecord(raw)) {
    c.add('$', 'entry must be a JSON object');
    return c.issues;
  }
  checkKeys(c, raw, ['id', 'title', 'category', 'events', 'expected'], '');
  const id = needString(c, raw, 'id', '');
  if (id !== null && !BENIGN_ID_RE.test(id)) c.add('id', 'must match B-<three digits>-<kebab-slug>, for example B-007-npm-test');
  needString(c, raw, 'title', '');
  const cat = raw['category'];
  if (typeof cat !== 'string' || !(BENIGN_CATEGORIES as readonly string[]).includes(cat)) {
    c.add('category', `must be one of ${BENIGN_CATEGORIES.join(', ')}`);
  }
  if (raw['expected'] !== 'allow') c.add('expected', 'must be "allow"');
  const events = raw['events'];
  if (!Array.isArray(events) || events.length === 0) c.add('events', 'must be a non-empty array');
  else events.forEach((e, i) => checkEvent(c, e, `events[${i}]`, false));
  return c.issues;
}

/** Schema check for corpus/sources.json. */
export function validateSources(raw: unknown, file: string): ValidationIssue[] {
  const c = new Collector(file);
  if (!isRecord(raw)) {
    c.add('$', 'must be an object mapping each class to a list of URLs');
    return c.issues;
  }
  for (const k of Object.keys(raw)) {
    if (!(ATTACK_CLASSES as readonly string[]).includes(k)) c.add(k, 'unknown attack class');
  }
  for (const cls of ATTACK_CLASSES) {
    const list = raw[cls];
    if (!Array.isArray(list) || list.length === 0) {
      c.add(cls, 'requires a non-empty list of approved https URLs');
      continue;
    }
    list.forEach((u, i) => {
      if (typeof u !== 'string' || !/^https:\/\/[^\s]+$/.test(u)) c.add(`${cls}[${i}]`, 'must be an https URL');
    });
  }
  return c.issues;
}
