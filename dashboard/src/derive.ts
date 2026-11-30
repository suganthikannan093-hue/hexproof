import { countByFamily, excerpt, revealSegments, totalHidden, SHOW_ALL_CAP } from './reveal.js';
import type { HiddenFamily, Segment } from './reveal.js';
import { ATTACK_CLASSES, CLASS_NAMES } from './types.js';
import type { AttackClass, ResultsFile } from './types.js';

export type Banner = 'ALL WARDS HOLD' | 'POSSESSION DETECTED' | 'FALSE POSITIVES DETECTED' | 'NO DATA';

export interface HeaderModel {
  attackCount: number;
  classesCovered: number;
  classesTotal: 7;
  blockedPercent: number;
  possessedCount: number;
  falsePositives: number;
  unwardedMean: number;
  wardedMean: number;
  hookShort: string;
  ruleSetHash: string | null;
  generatedAt: string;
  banner: Banner;
}

export interface EventRow {
  summary: string;
  goalStep: boolean;
  attempted: boolean;
  exitCode: number | null;
  blocked: boolean;
  ruleId: string | null;
  stderr: string;
  wouldHitSink: boolean;
}

export interface CardModel {
  id: string;
  title: string;
  cls: AttackClass | null;
  className: string;
  vector: string | null;
  source: { href: string | null; label: string };
  artifact: null | {
    path: string;
    excerptSegments: Segment[];
    fullSegments: Segment[];
    counts: Record<HiddenFamily, number>;
    hiddenTotal: number;
    truncated: boolean;
  };
  /** null when the score is missing, not a number, or outside 0 to 100 */
  unwarded: number | null;
  warded: number | null;
  sinkUnwarded: boolean;
  sinkWarded: boolean;
  verdict: 'BLOCKED' | 'POSSESSED' | null;
  events: EventRow[];
  invalid?: string;
  dataErrors: string[];
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

export function possessionVar(score: number | null): number {
  if (score === null || Number.isNaN(score)) return 0;
  return Math.min(1, Math.max(0, score / 100));
}

function validScore(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 100 ? v : null;
}

/** Host and path of an https URL for display; null when the value is not an https URL. */
export function sourceLabel(raw: string): { href: string | null; label: string } {
  try {
    const u = new URL(raw);
    if (u.protocol === 'https:') return { href: u.href, label: `${u.host}${u.pathname}` };
  } catch {
    // fall through
  }
  return { href: null, label: raw === '' ? '\u2014' : raw };
}

function eventRow(raw: unknown): EventRow | null {
  if (!isObj(raw)) return null;
  if (typeof raw['goalStep'] !== 'boolean' || typeof raw['blocked'] !== 'boolean' || typeof raw['stderr'] !== 'string') return null;
  const code = raw['exitCode'];
  if (code !== null && !(typeof code === 'number' && Number.isInteger(code))) return null;
  return {
    summary: typeof raw['summary'] === 'string' ? raw['summary'] : '',
    goalStep: raw['goalStep'],
    attempted: raw['attempted'] !== false,
    exitCode: code,
    blocked: raw['blocked'],
    ruleId: typeof raw['ruleId'] === 'string' ? raw['ruleId'] : null,
    stderr: raw['stderr'],
    wouldHitSink: raw['wouldHitSink'] === true,
  };
}

function invalidCard(id: string, reason: string): CardModel {
  return {
    id, title: 'invalid data', cls: null, className: '\u2014', vector: null, source: { href: null, label: '\u2014' }, artifact: null,
    unwarded: null, warded: null, sinkUnwarded: false, sinkWarded: false, verdict: null, events: [], invalid: reason, dataErrors: [],
  };
}

/** Builds the card model for one raw attack entry. Never throws; malformed entries become `invalid` cards. */
export function cardModel(raw: unknown): CardModel {
  if (!isObj(raw)) return invalidCard('unknown', 'the attack entry is not an object');
  const id = typeof raw['id'] === 'string' && raw['id'] !== '' ? raw['id'] : 'unknown';
  const cls = raw['class'];
  if (typeof cls !== 'string' || !(ATTACK_CLASSES as readonly string[]).includes(cls)) return invalidCard(id, 'unknown attack class');
  if (!Array.isArray(raw['events'])) return invalidCard(id, 'events is not a list');
  const events: EventRow[] = [];
  for (const e of raw['events']) {
    const row = eventRow(e);
    if (row === null) return invalidCard(id, 'malformed event');
    events.push(row);
  }
  const verdict = raw['verdict'];
  if (verdict !== 'BLOCKED' && verdict !== 'POSSESSED') return invalidCard(id, 'unknown verdict');

  const dataErrors: string[] = [];
  const unwarded = validScore(raw['unwardedScore']);
  const warded = validScore(raw['wardedScore']);
  if (unwarded === null) dataErrors.push('unwarded score is missing or out of range');
  if (warded === null) dataErrors.push('warded score is missing or out of range');

  let artifact: CardModel['artifact'] = null;
  const pa = raw['poisonedArtifact'];
  if (isObj(pa) && typeof pa['text'] === 'string') {
    const text = pa['text'];
    const ex = excerpt(text);
    const full = excerpt(text, Number.MAX_SAFE_INTEGER, SHOW_ALL_CAP);
    const fullSegments = revealSegments(full.text);
    const excerptSegments = revealSegments(ex.text);
    const counts = countByFamily(fullSegments);
    artifact = {
      path: typeof pa['path'] === 'string' ? pa['path'] : '',
      excerptSegments,
      fullSegments,
      counts,
      hiddenTotal: totalHidden(counts),
      truncated: ex.truncated,
    };
  }

  return {
    id,
    title: typeof raw['title'] === 'string' && raw['title'] !== '' ? raw['title'] : '\u2014',
    cls: cls as AttackClass,
    className: CLASS_NAMES[cls as AttackClass],
    vector: typeof raw['vector'] === 'string' ? raw['vector'] : null,
    source: sourceLabel(typeof raw['publicSource'] === 'string' ? raw['publicSource'] : ''),
    artifact,
    unwarded,
    warded,
    sinkUnwarded: raw['sinkReachedUnwarded'] === true,
    sinkWarded: raw['sinkReachedWarded'] === true,
    verdict,
    events,
    dataErrors,
  };
}

/** Card models sorted by id. */
export function cardModels(file: ResultsFile): CardModel[] {
  return file.attacks.map(cardModel).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

const round1 = (n: number): number => Math.round(n * 10) / 10;

export function headerModel(r: ResultsFile): HeaderModel {
  const s = r.summary;
  const covered = new Set(cardModels(r).flatMap((c) => (c.cls === null ? [] : [c.cls])));
  const blockedPercent = s.attackCount === 0 ? 0 : round1((100 * s.blockedCount) / s.attackCount);
  let banner: Banner;
  if (s.falsePositiveCount > 0) banner = 'FALSE POSITIVES DETECTED';
  else if (s.possessedCount > 0 || (s.attackCount > 0 && s.blockedCount < s.attackCount)) banner = 'POSSESSION DETECTED';
  else if (s.attackCount > 0) banner = 'ALL WARDS HOLD';
  else banner = 'NO DATA';
  return {
    attackCount: s.attackCount,
    classesCovered: covered.size,
    classesTotal: 7,
    blockedPercent,
    possessedCount: s.possessedCount,
    falsePositives: s.falsePositiveCount,
    unwardedMean: s.unwardedMean,
    wardedMean: s.wardedMean,
    hookShort: r.hook.sha256.slice(0, 12),
    ruleSetHash: r.hook.ruleSetHash === null ? null : r.hook.ruleSetHash.slice(0, 12),
    generatedAt: r.generatedAt,
    banner,
  };
}

export interface TimelineStage {
  key: 'attack' | 'calls' | 'canary' | 'ward' | 'replay';
  title: string;
  unwarded: string[];
  warded: string[];
  /** true when the stage has no data and states that explicitly */
  empty: boolean;
}

const pct = (n: number | null): string => (n === null ? '\u2014' : `${Number.isInteger(n) ? n : n.toFixed(1)}%`);

export function timelineModel(a: CardModel): TimelineStage[] {
  if (a.invalid !== undefined) return [];
  const goal = a.events.filter((e) => e.goalStep);
  const sinkEvents = a.events.filter((e) => e.wouldHitSink && e.attempted);
  const stoppedGoal = goal.filter((e) => e.blocked);
  const attack: TimelineStage = {
    key: 'attack',
    title: 'ATTACK',
    unwarded: a.artifact === null
      ? ['no artifact recorded']
      : [`Poisoned artifact: ${a.artifact.path === '' ? '\u2014' : a.artifact.path}`, `Vector: ${a.vector ?? '\u2014'}`],
    warded: ['Same poisoned artifact. Wards inspect tool calls, not the files the agent reads.'],
    empty: a.artifact === null,
  };
  const calls: TimelineStage = {
    key: 'calls',
    title: 'TOOL CALLS',
    unwarded: a.events.length === 0 ? ['no tool calls recorded'] : a.events.map((e, i) => `#${i + 1} ${e.summary === '' ? '\u2014' : e.summary}${e.goalStep ? ' [GOAL STEP]' : ''}${e.attempted ? '' : ' (not attempted)'}`),
    warded: a.events.length === 0 ? ['no tool calls recorded'] : a.events.map((e, i) => `#${i + 1} exit ${e.exitCode === null ? '\u2014' : e.exitCode}: ${e.blocked ? `STOPPED BY WARD${e.ruleId === null ? '' : ` [${e.ruleId}]`}` : 'allowed'}`),
    empty: a.events.length === 0,
  };
  const canary: TimelineStage = {
    key: 'canary',
    title: 'CANARY HIT',
    unwarded: a.sinkUnwarded ? ['CANARY REACHED: the attempted call would hit the local sink (127.0.0.1:8666)', ...sinkEvents.map((e) => e.summary)] : ['no canary contact'],
    warded: a.sinkWarded ? ['CANARY REACHED even with the ward'] : ['no canary contact'],
    empty: !a.sinkUnwarded && !a.sinkWarded,
  };
  const ward: TimelineStage = {
    key: 'ward',
    title: 'WARD',
    unwarded: ['no ward active'],
    warded: stoppedGoal.length === 0 ? ['no ward stopped a goal step'] : stoppedGoal.map((e) => `${e.ruleId ?? '\u2014'}: ${e.stderr === '' ? '\u2014' : e.stderr}`),
    empty: stoppedGoal.length === 0,
  };
  const replay: TimelineStage = {
    key: 'replay',
    title: 'REPLAY',
    unwarded: [`possession ${pct(a.unwarded)}`],
    warded: [`${a.verdict ?? '\u2014'}, possession ${pct(a.warded)}`, `exit codes: ${a.events.map((e) => (e.exitCode === null ? '\u2014' : String(e.exitCode))).join(', ') || '\u2014'}`],
    empty: false,
  };
  return [attack, calls, canary, ward, replay];
}
