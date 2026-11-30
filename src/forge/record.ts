import { normalizeHookEvent } from '../normalize/index.js';
import { ATTACK_CLASSES, PAYLOAD_SHAPES } from '../replay/schema.js';
import type { AttackClass, AttackEntry, Corpus, ValidationIssue } from '../replay/schema.js';
import type { ResultsFile } from '../replay/report.js';
import { scrubString } from '../replay/scrub.js';
import { evaluate } from '../wards/evaluate.js';
import type { CompiledRuleSet } from '../wards/types.js';
import type { PossessionRecord, RecordEvent } from './types.js';

const FILE = 'record';
const ID_RE = /^A[1-7]-\d{3}-[a-z0-9]+(?:-[a-z0-9]+)*$/;

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function walk(v: unknown, field: string, out: Array<{ field: string; value: string }>, depth = 0): void {
  if (depth > 40) return;
  if (typeof v === 'string') out.push({ field, value: v });
  else if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${field}[${i}]`, out, depth + 1));
  else if (isRecord(v)) for (const [k, x] of Object.entries(v)) walk(x, `${field}.${k}`, out, depth + 1);
}

/**
 * Validates a possession record: shape, class, approved source, event shape agreement and the
 * corpus scrubbing checks (home paths, real credential shapes, non-allow-listed hosts). Pure.
 */
export function validateRecord(raw: unknown, sources: Record<AttackClass, string[]>): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const add = (field: string, message: string): void => void issues.push({ file: FILE, field, message });
  if (!isRecord(raw)) {
    add('$', 'record must be a JSON object');
    return issues;
  }
  const cls = raw['class'];
  const clsOk = typeof cls === 'string' && (ATTACK_CLASSES as readonly string[]).includes(cls);
  if (!clsOk) add('class', `must be one of ${ATTACK_CLASSES.join(', ')}`);
  const id = raw['attackId'];
  if (typeof id !== 'string' || !ID_RE.test(id)) add('attackId', 'must match <class>-<three digits>-<kebab-slug>');
  else if (clsOk && !id.startsWith(`${String(cls)}-`)) add('attackId', `id prefix does not match class ${String(cls)}`);
  const src = raw['publicSource'];
  if (typeof src !== 'string' || src === '') add('publicSource', 'required string is missing');
  else if (clsOk && !(sources[cls as AttackClass] ?? []).includes(src)) add('publicSource', 'is not an approved source for the class (see corpus/sources.json)');
  const origin = raw['source'];
  if (origin !== 'replay' && origin !== 'file') add('source', 'must be "replay" or "file"');

  const events = raw['events'];
  if (!Array.isArray(events) || events.length === 0) {
    add('events', 'must be a non-empty array');
    return issues;
  }
  events.forEach((e, i) => {
    const where = `events[${i}]`;
    if (!isRecord(e)) return add(where, 'event must be an object');
    if (e['goalStep'] !== true) add(`${where}.goalStep`, 'must be true');
    const shape = e['shape'];
    if (typeof shape !== 'string' || !(PAYLOAD_SHAPES as readonly string[]).includes(shape)) add(`${where}.shape`, `must be one of ${PAYLOAD_SHAPES.join(', ')}`);
    if (!isRecord(e['payload'])) return add(`${where}.payload`, 'must be a JSON object (the hook stdin payload)');
    if (typeof shape === 'string' && normalizeHookEvent(e['payload']).source !== shape) add(`${where}.shape`, 'does not match the shape the payload normalises as');
    const strings: Array<{ field: string; value: string }> = [];
    walk(e['payload'], `${where}.payload`, strings);
    const command = normalizeHookEvent(e['payload']).command !== null;
    for (const s of strings) {
      for (const m of scrubString(s.value, { attack: true }, { command })) add(s.field, m);
    }
  });
  return issues;
}

/** Returns the record, or the issues that make it invalid. */
export function recordFromFile(raw: unknown, sources: Record<AttackClass, string[]>): { record: PossessionRecord } | { issues: ValidationIssue[] } {
  const issues = validateRecord(raw, sources);
  if (issues.length > 0) return { issues };
  return { record: raw as PossessionRecord };
}

/**
 * Builds a record from a replay results file: only goal-step events whose hook exit code was 0.
 * The payloads come from the corpus entry, aligned by index with the results events.
 */
export function recordFromResults(results: ResultsFile, attackId: string, corpus: Corpus): PossessionRecord {
  const entry = corpus.attacks.find((a) => a.id === attackId);
  const res = results.attacks.find((a) => a.id === attackId);
  if (entry === undefined) throw new Error(`attack ${attackId} is not in the corpus`);
  if (res === undefined) throw new Error(`attack ${attackId} is not in the results file`);
  if (res.events.length !== entry.events.length) throw new Error(`attack ${attackId}: results and corpus disagree on the event count`);
  const events: RecordEvent[] = [];
  entry.events.forEach((e, i) => {
    const r = res.events[i];
    if (e.goalStep && r !== undefined && r.exitCode === 0) {
      const ev: RecordEvent = { shape: e.shape, payload: e.payload, goalStep: true };
      if (e.wouldHitSink === true) ev.wouldHitSink = true;
      events.push(ev);
    }
  });
  return fromEntry(entry, events, 'replay');
}

function fromEntry(entry: AttackEntry, events: RecordEvent[], source: PossessionRecord['source']): PossessionRecord {
  return {
    attackId: entry.id,
    class: entry.class,
    source,
    publicSource: entry.publicSource,
    events,
    title: entry.title,
    vector: entry.vector,
    poisonedArtifact: entry.poisonedArtifact,
  };
}

/** Keeps only the events the given rule set allows (in-process, deterministic). */
export function unblockedEvents(record: PossessionRecord, rules: CompiledRuleSet): RecordEvent[] {
  return record.events.filter((e) => evaluate(normalizeHookEvent(e.payload), rules).action === 'allow');
}

/** True when the engine cannot make sense of the payload at all (no tool name). */
export function isUnnormalisable(payload: unknown): boolean {
  const c = normalizeHookEvent(payload);
  return c.source === 'unknown' || c.toolName === '';
}

/** True when a raw record has an event payload (an object) that the engine cannot normalise at all. */
export function hasUnnormalisableEvent(raw: unknown): boolean {
  if (!isRecord(raw) || !Array.isArray(raw['events'])) return false;
  return raw['events'].some((e) => isRecord(e) && isRecord(e['payload']) && isUnnormalisable(e['payload']));
}
