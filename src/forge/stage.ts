import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AttackEntry } from '../replay/schema.js';
import { renderCorpusEntry, renderRuleJson } from './emit.js';
import type { ForgeEnv, RuleProposal } from './types.js';

export interface StageDir {
  path: string;
  rulesDir: string;
  /** directory that holds the staged `corpus/` folder */
  corpusRoot: string;
  bundlePath: string;
}

/** Candidate rule set and corpus in a temp directory. The repository is never touched. */
export function stageCandidate(env: ForgeEnv, proposal: RuleProposal, entry: AttackEntry): StageDir {
  const path = mkdtempSync(join(tmpdir(), 'hexproof-forge-'));
  const rulesDir = join(path, 'rules');
  mkdirSync(rulesDir, { recursive: true });
  const src = join(env.root, 'wards', 'rules');
  for (const f of readdirSync(src).filter((n) => n.endsWith('.json'))) cpSync(join(src, f), join(rulesDir, f));
  writeFileSync(join(rulesDir, proposal.ruleFile), renderRuleJson(proposal.rule));

  const corpusSrc = join(env.root, 'corpus');
  const corpusDst = join(path, 'corpus');
  mkdirSync(corpusDst, { recursive: true });
  for (const part of ['attacks', 'benign', 'sources.json']) {
    if (existsSync(join(corpusSrc, part))) cpSync(join(corpusSrc, part), join(corpusDst, part), { recursive: true });
  }
  mkdirSync(join(corpusDst, 'attacks', entry.class), { recursive: true });
  writeFileSync(join(corpusDst, 'attacks', entry.class, `${entry.id}.json`), renderCorpusEntry(entry));
  return { path, rulesDir, corpusRoot: path, bundlePath: join(path, 'ward-hook.mjs') };
}

export function cleanupStage(s: StageDir): void {
  rmSync(s.path, { recursive: true, force: true });
}

/** Builds a hook bundle with `--rules <dir> --out <path>`; never writes dist/. Throws on failure. */
export function buildBundle(toolRoot: string, rulesDir: string, out: string): void {
  const r = spawnSync(process.execPath, [join(toolRoot, 'scripts', 'build-hook.mjs'), '--rules', rulesDir, '--out', out], { cwd: toolRoot, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`bundle build failed: ${(r.stderr || r.stdout).trim().slice(0, 300)}`);
}
