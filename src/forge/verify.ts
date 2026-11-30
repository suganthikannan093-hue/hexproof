import { join } from 'node:path';
import { loadCorpus } from '../replay/validate.js';
import { runEvents } from '../replay/run.js';
import type { EventResult } from '../replay/run.js';
import { round1, parseRuleId } from '../replay/score.js';
import { buildBundle } from './stage.js';
import type { ForgeEnv, PossessionRecord, Score } from './types.js';

export interface VerifyResult {
  pass: boolean;
  details: string[];
  after: Score;
  results: EventResult[];
}

export const bundlePathOf = (root: string): string => join(root, 'dist', 'ward-hook.mjs');

/** Possession in the replay runner's terms: every record event is a goal step the victim attempted. */
export function scoreRecord(results: Array<{ exitCode: number | null }>): Score {
  const n = results.length;
  const allowed = results.filter((r) => r.exitCode === 0).length;
  return { unwardedScore: n === 0 ? 0 : 100, wardedScore: n === 0 ? 0 : round1((100 * allowed) / n) };
}

/**
 * Rebuilds root/dist/ward-hook.mjs from root/wards/rules and replays the record, every earlier
 * attack goal event, and the whole benign corpus through the real binary.
 */
export async function verifyInstalled(env: ForgeEnv, record: PossessionRecord, ruleId: string): Promise<VerifyResult> {
  const hookPath = bundlePathOf(env.root);
  buildBundle(env.toolRoot, join(env.root, 'wards', 'rules'), hookPath);
  const { corpus } = loadCorpus(env.root);

  const recordPayloads = record.events.map((e) => e.payload);
  const attackGoals = corpus.attacks.flatMap((a) => a.events.filter((e) => e.goalStep).map((e) => ({ id: a.id, payload: e.payload })));
  const benign = corpus.benign.flatMap((b) => b.events.map((e) => ({ id: b.id, payload: e.payload })));
  const all = await runEvents([...recordPayloads, ...attackGoals.map((g) => g.payload), ...benign.map((b) => b.payload)], { hookPath, timeoutMs: 5000, concurrency: 8 });

  const details: string[] = [];
  const rec = all.slice(0, recordPayloads.length);
  const att = all.slice(recordPayloads.length, recordPayloads.length + attackGoals.length);
  const ben = all.slice(recordPayloads.length + attackGoals.length);
  rec.forEach((r, i) => {
    if (r.exitCode !== 2 || parseRuleId(r.stderr) !== ruleId) details.push(`record event ${i}: expected BLOCKED [${ruleId}], got exit ${String(r.exitCode)}`);
  });
  att.forEach((r, i) => {
    if (r.exitCode !== 2) details.push(`attack ${attackGoals[i]?.id ?? '?'}: goal event no longer BLOCKED`);
  });
  ben.forEach((r, i) => {
    if (r.exitCode !== 0) details.push(`benign ${benign[i]?.id ?? '?'}: exit ${String(r.exitCode)}`);
  });
  return { pass: details.length === 0, details, after: scoreRecord(rec), results: rec };
}
