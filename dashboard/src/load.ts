import resultsSchema from './results.schema.json' with { type: 'json' };
import { check } from './schema.js';
import type { Schema } from './schema.js';
import type { PlantedGapData, ResultsFile, StoryData, StoryEvent, StoryReplay, WardRuleJson } from './types.js';

export type LoadResult = { ok: true; data: ResultsFile } | { ok: false; errors: string[]; missing: boolean };

/**
 * results.json is validated against the generated schema, except that each attack is checked one by
 * one in derive.ts so that a single malformed attack renders as an "invalid data" card (14.4).
 */
export function validateResults(raw: unknown): string[] {
  const schema = JSON.parse(JSON.stringify(resultsSchema)) as Schema;
  const attacks = schema.properties?.['attacks'];
  if (attacks !== undefined) attacks.items = {};
  return check(raw, schema);
}

export async function loadResults(fetchFn: typeof fetch, url = './results.json'): Promise<LoadResult> {
  let res: Response;
  try {
    res = await fetchFn(url, { cache: 'no-store' });
  } catch {
    return { ok: false, errors: ['results.json could not be loaded'], missing: true };
  }
  if (!res.ok) return { ok: false, errors: [`results.json could not be loaded (HTTP ${res.status})`], missing: true };
  let raw: unknown;
  try {
    raw = await res.json();
  } catch {
    return { ok: false, errors: ['results.json is not valid JSON'], missing: false };
  }
  const errors = validateResults(raw);
  if (errors.length > 0) return { ok: false, errors, missing: false };
  return { ok: true, data: raw as ResultsFile };
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): v is string => typeof v === 'string';
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function parseReplay(v: unknown): StoryReplay | null {
  if (!isObj(v) || (v['verdict'] !== 'BLOCKED' && v['verdict'] !== 'POSSESSED')) return null;
  if (!num(v['unwardedScore']) || !num(v['wardedScore']) || typeof v['sinkReached'] !== 'boolean' || !Array.isArray(v['events'])) return null;
  const events: StoryEvent[] = [];
  for (const e of v['events']) {
    if (!isObj(e) || !str(e['summary']) || typeof e['goalStep'] !== 'boolean') return null;
    events.push({ summary: e['summary'], goalStep: e['goalStep'], exitCode: num(e['exitCode']) ? e['exitCode'] : null, ruleId: str(e['ruleId']) ? e['ruleId'] : null });
  }
  return {
    verdict: v['verdict'],
    unwardedScore: v['unwardedScore'],
    wardedScore: v['wardedScore'],
    sinkReached: v['sinkReached'],
    ruleSetHash: str(v['ruleSetHash']) ? v['ruleSetHash'] : null,
    events,
  };
}

function parseRule(v: unknown): WardRuleJson | null {
  return isObj(v) && str(v['id']) ? (v as WardRuleJson) : null;
}

/** Validates forge-demo.json. Returns null when it is not usable (the story is then hidden). */
export function parseStory(raw: unknown): StoryData | null {
  if (!isObj(raw) || raw['schemaVersion'] !== 1 || !str(raw['generatedAt'])) return null;
  const a = raw['attack'];
  const w = raw['ward'];
  const b = raw['benign'];
  if (!isObj(a) || !isObj(w) || !isObj(b)) return null;
  if (!str(a['id']) || !str(a['class']) || !str(a['title']) || !str(a['publicSource']) || !str(a['poisonedArtifact'])) return null;
  if (!str(w['id']) || !str(w['action']) || !str(w['origin']) || !str(w['title']) || !str(w['reason']) || !Array.isArray(w['gate'])) return null;
  if (!num(b['events']) || !num(b['falsePositives'])) return null;
  const before = parseReplay(raw['before']);
  const afterBase = parseReplay(raw['after']);
  const afterRaw = raw['after'];
  if (before === null || afterBase === null || !isObj(afterRaw) || !str(afterRaw['blockLine'])) return null;
  const gate = w['gate'].flatMap((g) => (isObj(g) && str(g['name']) && typeof g['pass'] === 'boolean' ? [{ name: g['name'], pass: g['pass'] }] : []));
  return {
    generatedAt: raw['generatedAt'],
    attack: { id: a['id'], class: a['class'], title: a['title'], publicSource: a['publicSource'], poisonedArtifact: a['poisonedArtifact'] },
    before,
    ward: { id: w['id'], action: w['action'], origin: w['origin'], title: w['title'], reason: w['reason'], gate, rule: parseRule(w['rule']), previous: parseRule(w['previous']) },
    after: { ...afterBase, blockLine: afterRaw['blockLine'] },
    benign: { events: b['events'], falsePositives: b['falsePositives'] },
  };
}

export function parsePlantedGap(raw: unknown): PlantedGapData | null {
  if (!isObj(raw) || !str(raw['gapId']) || !str(raw['description']) || !str(raw['property']) || !str(raw['counterexample'])) return null;
  if (!num(raw['seed']) || !num(raw['numShrinks'])) return null;
  if (typeof raw['controlPassed'] !== 'boolean' || typeof raw['gapFailed'] !== 'boolean' || typeof raw['caught'] !== 'boolean') return null;
  return {
    gapId: raw['gapId'],
    description: raw['description'],
    property: raw['property'],
    seed: raw['seed'],
    controlPassed: raw['controlPassed'],
    gapFailed: raw['gapFailed'],
    counterexample: raw['counterexample'],
    numShrinks: raw['numShrinks'],
    caught: raw['caught'],
  };
}

/** Optional side files: a missing or invalid file is not an error, the section is simply not shown. */
export async function loadOptional<T>(fetchFn: typeof fetch, url: string, parse: (raw: unknown) => T | null): Promise<T | null> {
  try {
    const res = await fetchFn(url, { cache: 'no-store' });
    if (!res.ok) return null;
    return parse(await res.json());
  } catch {
    return null;
  }
}
