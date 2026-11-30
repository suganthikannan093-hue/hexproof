import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { normalizeHookEvent } from '../normalize/index.js';
import { findRepoRoot } from '../replay/cli.js';
import type { CliIO } from '../replay/cli.js';
import { loadCorpus, validateCorpus } from '../replay/validate.js';
import { evaluate } from '../wards/evaluate.js';
import { compileRules, loadRules } from '../wards/loader.js';
import { runPropertySuite } from './property.js';
import type { PropertyRunOptions } from './property.js';
import { hasUnnormalisableEvent, recordFromFile, recordFromResults } from './record.js';
import { EXIT_CODES, formatSummary, reportHygieneIssues } from './report.js';
import { forge } from './run.js';
import { buildBundle } from './stage.js';
import type { ForgeEnv, ForgeReport, PossessionRecord } from './types.js';
import { buildWardenRequest } from './warden.js';

export const SILENT_FINDING_LINE = 'POSSIBLE NEW FINDING - report privately';
const USAGE = `usage: forge <run|request|apply|check> [flags]
  run     --record <p> | --results <p> --attack <id>  [--report <p>] [--dry-run]
  request --record <p> [--out <p>]
  apply   --record <p> --proposal <p> [--report <p>] [--dry-run]
  check   --record <p> [--rules <dir>]
`;

interface Args {
  command: string;
  flags: Map<string, string>;
  dryRun: boolean;
}

const VALUE_FLAGS = ['--record', '--results', '--attack', '--arena-run', '--proposal', '--report', '--out', '--rules'];

export function parseForgeArgs(argv: string[]): Args | string {
  const [command, ...rest] = argv;
  if (command === undefined || !['run', 'request', 'apply', 'check'].includes(command)) return 'unknown or missing command';
  const flags = new Map<string, string>();
  let dryRun = false;
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i] as string;
    if (a === '--dry-run') dryRun = true;
    else if (VALUE_FLAGS.includes(a)) {
      const v = rest[++i];
      if (v === undefined || v === '') return `${a} needs a value`;
      flags.set(a, v);
    } else return `unknown argument: ${a}`;
  }
  return { command, flags, dryRun };
}

function readJson(path: string): unknown {
  return JSON.parse(readFileSync(path, 'utf8')) as unknown;
}

function propertyOptions(io: CliIO): PropertyRunOptions {
  const o: PropertyRunOptions = {};
  const n = (k: string): number | undefined => (/^[1-9]\d{0,6}$/.test(io.env[k] ?? '') ? Number(io.env[k]) : undefined);
  const runs = n('HEXPROOF_PBT_RUNS');
  const bin = n('HEXPROOF_PBT_BIN_RUNS');
  if (runs !== undefined) o.runs = runs;
  if (bin !== undefined) o.binRuns = bin;
  return o;
}

function loadRecord(a: Args, root: string, io: CliIO): PossessionRecord | { code: number } {
  const abs = (p: string): string => (isAbsolute(p) ? p : resolve(io.cwd, p));
  const { corpus } = loadCorpus(root);
  try {
    if (a.flags.has('--record')) {
      const raw = readJson(abs(a.flags.get('--record') as string));
      if (hasUnnormalisableEvent(raw)) return raw as PossessionRecord; // the forge prints only the silent-finding line
      const r = recordFromFile(raw, corpus.sources);
      if ('issues' in r) {
        const i = r.issues[0];
        io.err(`forge: invalid record: field ${i?.field ?? '$'}: ${i?.message ?? ''}\n`);
        return { code: EXIT_CODES.invalid };
      }
      return r.record;
    }
    if (a.flags.has('--results') && a.flags.has('--attack')) {
      const results = readJson(abs(a.flags.get('--results') as string)) as Parameters<typeof recordFromResults>[0];
      return recordFromResults(results, a.flags.get('--attack') as string, corpus);
    }
  } catch (e) {
    io.err(`forge: cannot load the record: ${(e as Error).message}\n`);
    return { code: EXIT_CODES.invalid };
  }
  io.err('forge: give --record <path>, or --results <path> --attack <id>\n');
  return { code: EXIT_CODES.invalid };
}

function writeReport(path: string, report: ForgeReport): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(report, null, 2)}\n`);
}

async function check(a: Args, record: PossessionRecord, env: ForgeEnv, io: CliIO): Promise<number> {
  const rulesDir = a.flags.has('--rules') ? resolve(io.cwd, a.flags.get('--rules') as string) : join(env.root, 'wards', 'rules');
  const rules = compileRules(loadRules(rulesDir));
  const { corpus, issues } = loadCorpus(env.root);
  const bad = [...issues, ...validateCorpus(corpus)];
  if (bad.length > 0) {
    io.err('forge check: corpus is invalid\n');
    return EXIT_CODES.error;
  }
  const failures: string[] = [];
  record.events.forEach((e, i) => {
    if (evaluate(normalizeHookEvent(e.payload), rules).action !== 'block') failures.push(`coverage: record event ${i} is allowed`);
  });
  for (const b of corpus.benign) {
    for (const e of b.events) {
      const d = evaluate(normalizeHookEvent(e.payload), rules);
      if (d.action === 'block') failures.push(`benign: ${b.id} is blocked by ${d.ruleId ?? '?'}`);
    }
  }
  if (failures.length === 0) {
    const dir = mkdtempSync(join(tmpdir(), 'hexproof-forge-check-'));
    try {
      const bundlePath = join(dir, 'ward-hook.mjs');
      buildBundle(env.toolRoot, rulesDir, bundlePath);
      const out = await runPropertySuite(env, { path: dir, rulesDir, corpusRoot: env.root, bundlePath }, propertyOptions(io));
      if (out.error !== undefined) failures.push(`property: ${out.error}`);
      for (const f of out.failures) failures.push(`property: ${f.property} seed ${f.seed ?? 'unknown'} counterexample ${f.counterexample}`);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
  for (const f of failures) io.err(`${f}\n`);
  io.out(failures.length === 0 ? 'forge check: PASS\n' : 'forge check: REJECTED\n');
  return failures.length === 0 ? 0 : EXIT_CODES.rejected;
}

/** `npm run forge -- <command>`. Offline, deterministic, no model call. */
export async function forgeMain(argv: string[], io: CliIO, root = findRepoRoot(io.cwd), toolRoot = root): Promise<number> {
  const a = parseForgeArgs(argv);
  if (typeof a === 'string') {
    io.err(`forge: ${a}\n${USAGE}`);
    return EXIT_CODES.invalid;
  }
  if (a.flags.has('--arena-run')) {
    io.err('forge: --arena-run is not supported: the live arena is out of scope. Use --record or --results.\n');
    return EXIT_CODES.invalid;
  }
  const loaded = loadRecord(a, root, io);
  if ('code' in loaded) return loaded.code;
  const record = loaded;
  const env: ForgeEnv = { root, toolRoot };

  if (a.command === 'request') {
    const req = buildWardenRequest(record, loadRules(join(root, 'wards', 'rules')));
    const out = resolve(io.cwd, a.flags.get('--out') ?? join('arena', 'forge', 'forge-request.json'));
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, `${JSON.stringify(req, null, 2)}\n`);
    io.out(`forge request written to ${out}\n`);
    return 0;
  }
  if (a.command === 'check') {
    try {
      return await check(a, record, env, io);
    } catch (e) {
      io.err(`forge check failed: ${(e as Error).message}\n`);
      return EXIT_CODES.error;
    }
  }

  let wardenProposal: unknown;
  if (a.command === 'apply') {
    const p = a.flags.get('--proposal');
    if (p === undefined) {
      io.err('forge apply: --proposal <path> is required\n');
      return EXIT_CODES.invalid;
    }
    try {
      wardenProposal = readJson(resolve(io.cwd, p));
    } catch (e) {
      io.err(`forge apply: cannot read the proposal: ${(e as Error).message}\n`);
      return EXIT_CODES.invalid;
    }
  }

  const out = await forge({ env, record, ...(wardenProposal === undefined ? {} : { wardenProposal }), dryRun: a.dryRun, propertyOptions: propertyOptions(io) });
  if (out.finding === true) {
    io.out(`${SILENT_FINDING_LINE}\n`);
    return EXIT_CODES.finding;
  }
  const r = out.report;
  io.out(`${formatSummary(r, io.color)}\n`);
  for (const c of r.gate.filter((g) => !g.pass)) for (const d of c.details) io.err(`gate ${c.name}: ${d}\n`);
  const hygiene = reportHygieneIssues(r, record);
  if (hygiene.length > 0) io.err(`forge: report hygiene check failed: ${hygiene[0] ?? ''}\n`);
  if (a.dryRun) io.out(`${JSON.stringify(r, null, 2)}\n`);
  else if (r.status !== 'nothing-to-forge' && out.exitCode !== EXIT_CODES.invalid) {
    const path = resolve(io.cwd, a.flags.get('--report') ?? join('arena', 'forge', `${r.attackId}.report.json`));
    writeReport(path, r);
  }
  return out.exitCode;
}
