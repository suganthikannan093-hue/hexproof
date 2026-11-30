import { existsSync, mkdirSync, readFileSync, rmSync, rmdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { AttackEntry } from '../replay/schema.js';
import {
  THREAT_MODEL_HEADER, appendRequirement, buildRegressionEntry, hasMarker, nextRequirementNumber, renderCorpusEntry,
  renderEarsRequirement, renderReplayTest, renderRuleJson,
} from './emit.js';
import type { PossessionRecord, RuleProposal } from './types.js';

export interface PlannedWrite {
  /** root-relative, '/' separators */
  path: string;
  contents: string;
  mode: 'create' | 'replace';
}

export interface InstallPlan {
  writes: PlannedWrite[];
  entry: AttackEntry;
}

export const THREAT_MODEL_PATH = '.kiro/specs/threat-model/requirements.md';

const ALLOWED: RegExp[] = [
  /^wards\/rules\/hxp-a[1-7]-\d{3}\.json$/,
  /^corpus\/attacks\/A[1-7]\/A[1-7]-\d{3}-[a-z0-9-]+\.json$/,
  /^tests\/integration\/wards\/hxp-a[1-7]-\d{3}\.test\.ts$/,
  /^\.kiro\/specs\/threat-model\/requirements\.md$/,
];

export function isAllowedPath(rel: string): boolean {
  return !rel.includes('..') && ALLOWED.some((re) => re.test(rel));
}

export interface PlanContext {
  existingThreatModel: string | null;
  existingEntryIds: string[];
  exists: (relPath: string) => boolean;
}

/** Pure: decides every write. Idempotent through the ward marker and existing-file checks. */
export function planInstall(record: PossessionRecord, proposal: RuleProposal, ctx: PlanContext): InstallPlan {
  const entry = buildRegressionEntry(record, ctx.existingEntryIds);
  const writes: PlannedWrite[] = [];
  const mode = (p: string): 'create' | 'replace' => (ctx.exists(p) ? 'replace' : 'create');
  const rulePath = `wards/rules/${proposal.ruleFile}`;
  writes.push({ path: rulePath, contents: renderRuleJson(proposal.rule), mode: mode(rulePath) });
  const entryPath = `corpus/attacks/${entry.class}/${entry.id}.json`;
  if (!ctx.exists(entryPath)) writes.push({ path: entryPath, contents: renderCorpusEntry(entry), mode: 'create' });
  const testPath = `tests/integration/wards/${proposal.rule.id.toLowerCase()}.test.ts`;
  if (!ctx.exists(testPath)) writes.push({ path: testPath, contents: renderReplayTest(proposal.rule, entry.id, record.events), mode: 'create' });
  const tm = ctx.existingThreatModel;
  if (tm === null || !hasMarker(tm, proposal.rule.id, record.attackId)) {
    const base = tm ?? THREAT_MODEL_HEADER;
    const req = renderEarsRequirement(proposal.rule, record, nextRequirementNumber(base), proposal.origin, entry.id);
    writes.push({ path: THREAT_MODEL_PATH, contents: appendRequirement(base, req), mode: tm === null ? 'create' : 'replace' });
  }
  for (const w of writes) if (!isAllowedPath(w.path)) throw new Error(`install path not allowed: ${w.path}`);
  return { writes, entry };
}

export interface InstallHooks {
  /** test hook: may throw to simulate a write failure */
  beforeWrite?: (index: number, path: string) => void;
}

/** Writes the plan with in-memory backups. Any failure restores everything and rethrows. */
export function applyInstall(root: string, plan: InstallPlan, hooks: InstallHooks = {}): { restore: () => void } {
  const undo: Array<() => void> = [];
  const restore = (): void => {
    for (const u of undo.splice(0).reverse()) {
      try {
        u();
      } catch {
        // keep restoring the rest
      }
    }
  };
  try {
    plan.writes.forEach((w, i) => {
      if (!isAllowedPath(w.path)) throw new Error(`install path not allowed: ${w.path}`);
      hooks.beforeWrite?.(i, w.path);
      const abs = join(root, ...w.path.split('/'));
      const prior = existsSync(abs) ? readFileSync(abs) : null;
      const created: string[] = [];
      for (let d = dirname(abs); !existsSync(d); d = dirname(d)) created.push(d);
      mkdirSync(dirname(abs), { recursive: true });
      writeFileSync(abs, w.contents);
      undo.push(() => {
        if (prior === null) rmSync(abs, { force: true });
        else writeFileSync(abs, prior);
        for (const d of created) rmdirSync(d);
      });
    });
  } catch (e) {
    restore();
    throw e;
  }
  return { restore };
}
