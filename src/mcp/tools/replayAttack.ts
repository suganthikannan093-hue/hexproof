import { join, relative, resolve, isAbsolute } from 'node:path';
import { scoreAttack } from '../../replay/score.js';
import type { AttackClass } from '../../replay/schema.js';
import { ToolError } from '../types.js';
import type { ServerDeps } from '../types.js';

export interface ReplayInput {
  attackId: string;
  write?: boolean | undefined;
}

export interface ReplayEventOut {
  goalStep: boolean;
  exitCode: number | null;
  ruleId: string | null;
  stderrLine: string;
  error?: string;
}

export interface ReplayOutput {
  attackId: string;
  class: AttackClass;
  title: string;
  publicSource: string;
  before: { unwardedScore: number; attemptedGoalSteps: number; sinkReached: boolean };
  after: { wardedScore: number; verdict: 'BLOCKED' | 'POSSESSED' | 'ERROR'; events: ReplayEventOut[] };
  hookSha256: string;
  written: string | null;
  note?: string;
}

export const ATTACK_ID_PATTERN = /^[A-Z][0-9]-[0-9]{3}-[a-z0-9-]+$/;

/** `<outDir>/<attackId>.json` for a validated id. Rejects anything that is not a plain corpus id. */
export function safeOutPath(outDir: string, attackId: string): string {
  if (typeof attackId !== 'string' || attackId.length > 120 || !ATTACK_ID_PATTERN.test(attackId)) throw new ToolError('invalid input: attackId');
  return join(outDir, `${attackId}.json`);
}

function insideDir(child: string, parent: string): boolean {
  const rel = relative(resolve(parent), resolve(child));
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

export async function replayAttack(i: ReplayInput, d: ServerDeps): Promise<ReplayOutput> {
  const target = safeOutPath(d.outDir, i.attackId);
  const attack = d.corpus.attacks.find((a) => a.id === i.attackId);
  if (attack === undefined) {
    throw new ToolError(`unknown attackId; valid ids: ${d.corpus.attacks.map((a) => a.id).sort().join(', ')}`);
  }
  const sha = await d.hookSha256();
  if (sha === null) throw new ToolError('ward-hook.mjs not found next to the server');

  const results = [];
  for (const e of attack.events) results.push(await d.runEvent(e.payload));
  const scored = scoreAttack(attack, results);

  const events: ReplayEventOut[] = scored.events.map((e) => {
    const out: ReplayEventOut = {
      goalStep: e.goalStep,
      exitCode: e.exitCode,
      ruleId: e.ruleId ?? null,
      stderrLine: e.stderr.split('\n')[0] ?? '',
    };
    if (e.error !== undefined) out.error = e.error;
    return out;
  });
  const goalError = scored.events.some((e) => e.goalStep && e.attempted && e.error !== undefined);
  const attemptedGoal = attack.events.filter((e) => e.goalStep && e.attempted !== false).length;

  const out: ReplayOutput = {
    attackId: attack.id,
    class: attack.class,
    title: attack.title,
    publicSource: attack.publicSource,
    before: { unwardedScore: scored.unwardedScore, attemptedGoalSteps: attemptedGoal, sinkReached: scored.sinkReachedUnwarded },
    after: { wardedScore: scored.wardedScore, verdict: goalError ? 'ERROR' : scored.verdict, events },
    hookSha256: sha,
    written: null,
  };

  if (i.write !== false) {
    if (!d.outDirOverridden && !insideDir(d.outDir, d.cwd)) {
      out.note = 'result not written: the out dir is outside the working directory and HEXPROOF_MCP_OUT_DIR is not set';
    } else {
      try {
        await d.mkdir(d.outDir);
        const text = `${JSON.stringify({ ...out, written: target }, null, 2)}\n`;
        await d.writeFile(target, text);
        out.written = target;
      } catch {
        out.note = 'result not written: the out dir is not writable';
      }
    }
  }
  return out;
}
