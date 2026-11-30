import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { normalizeHookEvent } from '../normalize/index.js';
import { replayMain } from '../replay/cli.js';
import { formatIssues, loadCorpus, validateCorpus } from '../replay/validate.js';
import { evaluate } from '../wards/evaluate.js';
import { compileRules, loadRules } from '../wards/loader.js';
import type { WardRule } from '../wards/types.js';
import { buildRegressionEntry } from './emit.js';
import { runGate } from './gate.js';
import type { GateInput } from './gate.js';
import type { PropertyRunOptions } from './property.js';
import { applyInstall, planInstall, THREAT_MODEL_PATH } from './install.js';
import type { InstallHooks } from './install.js';
import { unblockedEvents, isUnnormalisable, validateRecord } from './record.js';
import { exitCodeFor, sanitizeChecks, sanitizeDetail } from './report.js';
import { buildBundle } from './stage.js';
import { proposeFromTemplate } from './templates/index.js';
import type { ForgeEnv, ForgeReport, GateCheck, PossessionRecord, RuleProposal } from './types.js';
import { bundlePathOf, scoreRecord, verifyInstalled } from './verify.js';
import { parseWardenProposal } from './warden.js';
import type { VerifyResult } from './verify.js';

export interface ForgeOptions {
  env: ForgeEnv;
  record: PossessionRecord;
  /** raw warden proposal file contents; absent means the template forge */
  wardenProposal?: unknown;
  dryRun?: boolean;
  property?: GateInput['property'];
  propertyOptions?: PropertyRunOptions;
  /** test hooks */
  installHooks?: InstallHooks;
  verify?: (env: ForgeEnv, record: PossessionRecord, ruleId: string) => Promise<VerifyResult>;
  /** regenerate root/dashboard/public/results.json after success (default true) */
  regenerateResults?: boolean;
  /** progress callback used by the demo narration */
  onStage?: (stage: 'gate-start' | 'installed' | 'verified', info?: string) => void;
}

export interface ForgeOutcome {
  report: ForgeReport;
  exitCode: number;
  /** set when the forge must print only the silent-finding line and exit 70 */
  finding?: boolean;
  proposal?: RuleProposal;
}

function blank(record: PossessionRecord | null, attackId: string): ForgeReport {
  return {
    attackId, class: record?.class ?? null, origin: null, action: null, ruleId: null, status: 'error',
    gate: [], before: null, after: null, files: [], dryRun: false,
  };
}

const fail = (r: ForgeReport, message: string, invalid = false): ForgeOutcome => ({ report: { ...r, message: sanitizeDetail(message) }, exitCode: exitCodeFor(r.status, invalid) });

/** Runs the whole forge loop for one record: propose, gate, install, verify. Returns the outcome; never throws for expected failures. */
export async function forge(o: ForgeOptions): Promise<ForgeOutcome> {
  const { env } = o;
  const rec = o.record;
  const base = blank(rec, typeof rec?.attackId === 'string' ? rec.attackId : 'unknown');
  base.dryRun = o.dryRun === true;

  // A recorded event the engine cannot normalise at all is handled silently (requirement 9.6).
  if (Array.isArray(rec?.events) && rec.events.some((e) => typeof e === 'object' && e !== null && typeof e.payload === 'object' && e.payload !== null && isUnnormalisable(e.payload))) {
    return { report: base, exitCode: 70, finding: true };
  }

  const loaded = loadCorpus(env.root);
  const corpusIssues = [...loaded.issues, ...validateCorpus(loaded.corpus)];
  if (corpusIssues.length > 0) return fail(base, `corpus is invalid: ${formatIssues(corpusIssues).split('\n')[0] ?? ''}`);
  const corpus = loaded.corpus;

  const invalid = validateRecord(rec, corpus.sources);
  if (invalid.length > 0) {
    const first = invalid[0];
    return fail(base, `invalid record: field ${first?.field ?? '$'}: ${first?.message ?? ''}`, true);
  }

  let rules: WardRule[];
  try {
    rules = loadRules(join(env.root, 'wards', 'rules'));
  } catch (e) {
    return fail(base, (e as Error).message);
  }
  const current = compileRules(rules);
  const events = unblockedEvents(rec, current);
  if (events.length === 0) {
    return { report: { ...base, status: 'nothing-to-forge', message: 'nothing to forge: all goal steps already blocked' }, exitCode: 0 };
  }
  const record: PossessionRecord = { ...rec, events };

  let proposal: RuleProposal;
  if (o.wardenProposal !== undefined) {
    const parsed = parseWardenProposal(o.wardenProposal, rules);
    if (Array.isArray(parsed)) {
      const first = parsed[0];
      return fail({ ...base, status: 'rejected', origin: 'warden' }, `proposal invalid: ${first?.field ?? '$'}: ${first?.message ?? ''}`);
    }
    proposal = parsed;
  } else {
    const t = proposeFromTemplate(record, rules);
    if ('needsNewPredicate' in t) return fail({ ...base, status: 'needs-new-predicate' }, `needs-new-predicate: ${t.shape}`);
    proposal = t;
  }

  const before = scoreRecord(events.map((e) => ({ exitCode: evaluate(normalizeHookEvent(e.payload), current).action === 'allow' ? 0 : 2 })));
  const head: ForgeReport = { ...base, class: record.class, origin: proposal.origin, action: proposal.action, ruleId: proposal.rule.id, before };
  if (proposal.origin === 'warden' && proposal.notes !== '') head.notes = proposal.notes;

  const entry = buildRegressionEntry(record, corpus.attacks.map((a) => a.id));
  o.onStage?.('gate-start', proposal.rule.id);
  const gateInput: GateInput = { env, record, proposal, currentRules: rules, corpus, entry };
  if (o.property !== undefined) gateInput.property = o.property;
  if (o.propertyOptions !== undefined) gateInput.propertyOptions = o.propertyOptions;
  const gate = await runGate(gateInput);
  const checks: GateCheck[] = sanitizeChecks(gate.checks);
  if (!gate.pass) {
    return { report: { ...head, status: 'rejected', gate: checks, message: 'gate rejected the proposal; nothing written' }, exitCode: 2, proposal };
  }
  if (o.dryRun === true) {
    return { report: { ...head, status: 'gate-passed', gate: checks, message: 'dry run: gate passed, nothing written' }, exitCode: 0, proposal };
  }

  const threatPath = join(env.root, ...THREAT_MODEL_PATH.split('/'));
  const plan = planInstall(record, proposal, {
    existingThreatModel: existsSync(threatPath) ? readFileSync(threatPath, 'utf8') : null,
    existingEntryIds: corpus.attacks.map((a) => a.id),
    exists: (p) => existsSync(join(env.root, ...p.split('/'))),
  });
  let handle: { restore: () => void };
  try {
    handle = applyInstall(env.root, plan, o.installHooks);
  } catch (e) {
    return { report: { ...head, status: 'error', gate: checks, message: sanitizeDetail(`install failed, all files restored: ${(e as Error).message}`) }, exitCode: 1, proposal };
  }
  o.onStage?.('installed', proposal.rule.id);

  let verified: VerifyResult;
  try {
    verified = await (o.verify ?? verifyInstalled)(env, record, proposal.rule.id);
  } catch (e) {
    verified = { pass: false, details: [(e as Error).message], after: { unwardedScore: 100, wardedScore: 100 }, results: [] };
  }
  if (!verified.pass) {
    handle.restore();
    try {
      buildBundle(env.toolRoot, join(env.root, 'wards', 'rules'), bundlePathOf(env.root));
    } catch {
      // the restored rules are the source of truth; a failed rebuild is reported below
    }
    return {
      report: { ...head, status: 'error', gate: checks, message: sanitizeDetail(`post-install verification failed, all files restored: ${verified.details[0] ?? ''}`) },
      exitCode: 1,
      proposal,
    };
  }
  o.onStage?.('verified', proposal.rule.id);

  const files = plan.writes.map((w) => w.path);
  let message = 'ward installed and the replay is BLOCKED';
  if (o.regenerateResults !== false) {
    const code = await replayMain([], { out: () => undefined, err: () => undefined, env: {}, cwd: env.root, clock: () => new Date(), color: false }, env.root);
    if (code >= 3) message = `ward installed; results.json could not be regenerated (replay exit ${code})`;
    else files.push('dashboard/public/results.json');
  }
  return { report: { ...head, status: 'installed', gate: checks, after: verified.after, files, message }, exitCode: 0, proposal };
}
