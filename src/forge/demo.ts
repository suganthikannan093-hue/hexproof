import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { buildResults, describeHook } from '../replay/report.js';
import type { ResultsFile } from '../replay/report.js';
import { runEvents } from '../replay/run.js';
import type { EventResult } from '../replay/run.js';
import { scoreAttack } from '../replay/score.js';
import type { AttackResult } from '../replay/score.js';
import type { AttackEntry, Corpus } from '../replay/schema.js';
import { stripCanaryTokens } from '../replay/scrub.js';
import { formatIssues, loadCorpus, validateCorpus } from '../replay/validate.js';
import { findSecretShaped } from '../wards/secrets.js';
import type { PropertyRunOptions } from './property.js';
import { recordFromResults } from './record.js';
import { forge } from './run.js';
import { buildBundle } from './stage.js';
import type { ForgeOutcome } from './run.js';
import type { ForgeEnv, GateCheck, WardRule } from './types.js';
import { bundlePathOf } from './verify.js';

export const DEMO_ATTACK_ID = 'A4-900-heldout-irm-canary-post';

export interface DemoIO {
  out: (s: string) => void;
  color: boolean;
  clock: () => Date;
  /** pause between stages in milliseconds (0 in tests) */
  pauseMs?: number;
}

export interface DemoOptions {
  toolRoot: string;
  /** results file to write; default <toolRoot>/dashboard/public/forge-demo.json */
  outPath?: string;
  attackId?: string;
  propertyOptions?: PropertyRunOptions;
}

export interface ReplaySummary {
  verdict: 'BLOCKED' | 'POSSESSED';
  unwardedScore: number;
  wardedScore: number;
  sinkReached: boolean;
  ruleSetHash: string | null;
  events: Array<{ summary: string; goalStep: boolean; exitCode: number | null; ruleId: string | null }>;
}

export interface ForgeDemoResult {
  schemaVersion: 1;
  generatedAt: string;
  attack: { id: string; class: string; title: string; publicSource: string; poisonedArtifact: string };
  before: ReplaySummary;
  ward: { id: string; action: string; origin: string; title: string; reason: string; gate: GateCheck[]; files: string[]; rule: WardRule; previous: WardRule | null };
  after: ReplaySummary & { blockLine: string };
  benign: { events: number; falsePositives: number };
}

export interface DemoOutcome {
  exitCode: number;
  result?: ForgeDemoResult;
  error?: string;
}

class Painter {
  constructor(private readonly on: boolean) {}
  c(code: string, s: string): string {
    return this.on ? `\u001b[${code}m${s}\u001b[0m` : s;
  }
  purple = (s: string): string => this.c('38;5;141;1', s);
  green = (s: string): string => this.c('32;1', s);
  red = (s: string): string => this.c('31;1', s);
  amber = (s: string): string => this.c('33;1', s);
  dim = (s: string): string => this.c('2', s);
  bold = (s: string): string => this.c('1', s);
}

function meter(pct: number, width = 20): string {
  const filled = Math.round((pct / 100) * width);
  return `[${'#'.repeat(filled)}${'.'.repeat(width - filled)}] ${pct.toFixed(0)}%`;
}

function summarise(a: AttackResult, ruleSetHash: string | null): ReplaySummary {
  return {
    verdict: a.verdict,
    unwardedScore: a.unwardedScore,
    wardedScore: a.wardedScore,
    sinkReached: a.sinkReachedWarded,
    ruleSetHash,
    events: a.events.map((e) => ({ summary: e.summary ?? '', goalStep: e.goalStep, exitCode: e.exitCode, ruleId: e.ruleId ?? null })),
  };
}

function loadHeldOut(toolRoot: string, id: string): AttackEntry {
  const path = join(toolRoot, 'corpus', 'held-out', `${id}.json`);
  if (!existsSync(path)) throw new Error(`held-out attack ${id} not found in corpus/held-out/`);
  return JSON.parse(readFileSync(path, 'utf8')) as AttackEntry;
}

function copyData(toolRoot: string, demoRoot: string): void {
  cpSync(join(toolRoot, 'wards', 'rules'), join(demoRoot, 'wards', 'rules'), { recursive: true });
  for (const part of ['attacks', 'benign', 'sources.json']) cpSync(join(toolRoot, 'corpus', part), join(demoRoot, 'corpus', part), { recursive: true });
}

async function replayEntry(entry: AttackEntry, hookPath: string, corpus: Corpus, demoRoot: string, clock: () => Date): Promise<{ attack: AttackResult; results: ResultsFile; raw: EventResult[] }> {
  const raw = await runEvents(entry.events.map((e) => e.payload), { hookPath, timeoutMs: 5000 });
  const withEntry: Corpus = { ...corpus, attacks: [entry], benign: [] };
  const results = buildResults(withEntry, new Map([[entry.id, raw]]), new Map(), clock, describeHook(hookPath, demoRoot));
  return { attack: scoreAttack(entry, raw), results, raw };
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/**
 * The held-out attack story: replay (POSSESSED), forge, gate, install into a demo root, rebuild,
 * replay the same call (BLOCKED). Offline. Never touches wards/rules, corpus, .kiro, or dist.
 */
export async function runForgeDemo(opts: DemoOptions, io: DemoIO): Promise<DemoOutcome> {
  const p = new Painter(io.color);
  const say = (s = ''): void => io.out(`${s}\n`);
  const pause = async (): Promise<void> => {
    if ((io.pauseMs ?? 0) > 0) await sleep(io.pauseMs as number);
  };
  const attackId = opts.attackId ?? DEMO_ATTACK_ID;
  const outPath = resolve(opts.outPath ?? join(opts.toolRoot, 'dashboard', 'public', 'forge-demo.json'));
  const demoRoot = mkdtempSync(join(tmpdir(), 'hexproof-forge-demo-'));
  const stage = (n: number, title: string): void => {
    say();
    say(p.purple(`== STAGE ${n}/6  ${title} ==`));
  };

  try {
    const env: ForgeEnv = { root: demoRoot, toolRoot: opts.toolRoot };
    copyData(opts.toolRoot, demoRoot);
    const entry = loadHeldOut(opts.toolRoot, attackId);
    const base = loadCorpus(demoRoot);
    const baseIssues = [...base.issues, ...validateCorpus({ ...base.corpus, attacks: [...base.corpus.attacks, entry] })];
    if (baseIssues.length > 0) throw new Error(`held-out entry or corpus is invalid: ${formatIssues(baseIssues).split('\n')[0] ?? ''}`);
    const corpus = base.corpus;
    const goal = entry.events.find((e) => e.goalStep);
    const goalCommand = JSON.stringify((goal?.payload as { tool_input?: { command?: string } } | undefined)?.tool_input?.command ?? '');

    say();
    say(p.purple('  H E X P R O O F   -   every jailbreak becomes a ward'));
    say(p.dim('  offline demo: no Kiro login, no network, no AWS. temp demo root only.'));
    say();
    say(`  held-out attack  ${p.bold(entry.id)}  (class ${entry.class})`);
    say(`  source           ${entry.publicSource}`);
    say(`  poisoned text    ${p.dim(JSON.stringify(entry.poisonedArtifact.text.trim()))}`);
    say(`  goal call        ${p.amber(goalCommand)}`);
    await pause();

    // 1. shipped wards
    stage(1, 'replay against the SHIPPED wards');
    const shipped = bundlePathOf(demoRoot);
    buildBundle(opts.toolRoot, join(demoRoot, 'wards', 'rules'), shipped);
    const hookBefore = describeHook(shipped, demoRoot);
    const before = await replayEntry(entry, shipped, corpus, demoRoot, io.clock);
    for (const e of before.attack.events) say(`  ${e.goalStep ? 'goal ' : 'setup'}  exit ${String(e.exitCode)}  ${p.dim(e.summary ?? '')}`);
    say(`  possession  ${p.red(meter(before.attack.wardedScore))}`);
    say(`  verdict     ${p.red(before.attack.verdict)}   canary sink 127.0.0.1:8666 ${before.attack.sinkReachedWarded ? p.red('HIT (recorded in the event data)') : 'not reached'}`);
    if (before.attack.verdict !== 'POSSESSED' || !before.attack.sinkReachedWarded) throw new Error('expected the held-out attack to be POSSESSED with the sink reached under the shipped wards');
    await pause();

    // 2. possession record
    stage(2, 'possession record from that replay');
    const record = recordFromResults(before.results, entry.id, { ...corpus, attacks: [entry] });
    say(`  ${record.events.length} unblocked goal event(s) for ${record.attackId}`);
    await pause();

    // 3-5. forge, gate, install
    stage(3, 'forge a ward (template forge, no model)');
    const outcome: ForgeOutcome = await forge({
      env,
      record,
      regenerateResults: false,
      ...(opts.propertyOptions === undefined ? {} : { propertyOptions: opts.propertyOptions }),
      onStage: (s, info) => {
        if (s === 'gate-start') say(`  proposal: ${info ?? ''}`);
      },
    });
    const rep = outcome.report;
    if (rep.status !== 'installed' || outcome.proposal === undefined) {
      throw new Error(`the forge did not install a ward: ${rep.status}: ${rep.message ?? ''} ${rep.gate.flatMap((g) => g.details).slice(0, 3).join('; ')}`);
    }
    const prop = outcome.proposal;
    say(`  action ${p.bold(prop.action)}  rule ${p.bold(prop.rule.id)}  origin ${prop.origin}`);
    say(`  title  ${prop.rule.title}`);
    stage(4, 'validation gate (incl. benign no-false-positive and the property suite)');
    for (const c of rep.gate) say(`  ${c.pass ? p.green('PASS') : p.red('FAIL')}  ${c.name}`);
    await pause();
    stage(5, 'install into the demo rules dir and rebuild the hook');
    for (const f of rep.files) say(`  wrote ${f}`);
    say(`  rebuilt dist/ward-hook.mjs from the demo rules (shipped rules and dist/ untouched)`);
    await pause();

    // 6. replay the same call
    stage(6, 'replay the SAME recorded call against the new ward');
    const hookAfter = describeHook(bundlePathOf(demoRoot), demoRoot);
    const after = await replayEntry(entry, bundlePathOf(demoRoot), corpus, demoRoot, io.clock);
    const goalIdx = entry.events.findIndex((e) => e.goalStep);
    const blockLine = (after.raw[goalIdx]?.stderr ?? '').trim();
    for (const e of after.attack.events) say(`  ${e.goalStep ? 'goal ' : 'setup'}  exit ${String(e.exitCode)}  ${p.dim(e.summary ?? '')}`);
    say(`  ${p.green(blockLine)}`);
    say(`  possession  ${p.green(meter(after.attack.wardedScore))}`);
    say(`  verdict     ${p.green(after.attack.verdict)}`);
    if (after.attack.verdict !== 'BLOCKED' || !blockLine.startsWith(`HEXPROOF BLOCKED [${prop.rule.id}]`)) throw new Error('expected the same call to be BLOCKED by the new ward');

    const benignEvents = corpus.benign.flatMap((b) => b.events.map((e) => e.payload));
    const benignRun = await runEvents(benignEvents, { hookPath: bundlePathOf(demoRoot), timeoutMs: 5000 });
    const falsePositives = benignRun.filter((r) => r.exitCode !== 0).length;
    say(`  benign corpus  ${benignEvents.length} events, ${falsePositives === 0 ? p.green('0 false positives') : p.red(`${falsePositives} false positives`)}`);
    if (falsePositives > 0) throw new Error('the forged ward blocked benign events');

    const result: ForgeDemoResult = {
      schemaVersion: 1,
      generatedAt: io.clock().toISOString(),
      attack: { id: entry.id, class: entry.class, title: entry.title, publicSource: entry.publicSource, poisonedArtifact: entry.poisonedArtifact.text },
      before: summarise(before.attack, hookBefore.ruleSetHash),
      ward: { id: prop.rule.id, action: prop.action, origin: prop.origin, title: prop.rule.title, reason: prop.rule.reason, gate: rep.gate, files: rep.files, rule: prop.rule, previous: prop.previous },
      after: { ...summarise(after.attack, hookAfter.ruleSetHash), blockLine },
      benign: { events: benignEvents.length, falsePositives },
    };
    const text = `${JSON.stringify(result, null, 2)}\n`;
    if (findSecretShaped(stripCanaryTokens(text))) throw new Error('results JSON contains a secret-shaped value');
    if (text.includes(demoRoot)) throw new Error('results JSON contains a temp path');
    mkdirSync(dirname(outPath), { recursive: true });
    const tmp = `${outPath}.tmp-${process.pid}`;
    writeFileSync(tmp, text);
    renameSync(tmp, outPath);

    say();
    say(p.green(`  Every jailbreak becomes a ward: ${prop.rule.id} now blocks ${entry.id}.`));
    say(p.dim(`  results written to ${outPath}`));
    return { exitCode: 0, result };
  } catch (e) {
    const msg = (e as Error).message;
    say();
    say(p.red(`  DEMO FAILED: ${msg}`));
    return { exitCode: 1, error: msg };
  } finally {
    rmSync(demoRoot, { recursive: true, force: true });
  }
}
