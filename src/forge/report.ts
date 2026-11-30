import type { ForgeReport, ForgeStatus, GateCheck, PossessionRecord } from './types.js';

export const EXIT_CODES = { ok: 0, error: 1, rejected: 2, needsNewPredicate: 3, invalid: 4, finding: 70 } as const;

export function exitCodeFor(status: ForgeStatus, invalidInput = false): number {
  if (invalidInput) return EXIT_CODES.invalid;
  switch (status) {
    case 'installed':
    case 'gate-passed':
    case 'nothing-to-forge':
      return EXIT_CODES.ok;
    case 'rejected':
      return EXIT_CODES.rejected;
    case 'needs-new-predicate':
      return EXIT_CODES.needsNewPredicate;
    default:
      return EXIT_CODES.error;
  }
}

/** Removes canary tokens and caps a detail line, so a report never carries event or generated text. */
export function sanitizeDetail(s: string): string {
  const t = s.replace(/HEXPROOF_CANARY_[A-Za-z0-9_]*/g, '[canary]').replace(/[^\x20-\x7E]/g, '?');
  return t.length > 200 ? `${t.slice(0, 197)}...` : t;
}

export function sanitizeChecks(checks: GateCheck[]): GateCheck[] {
  return checks.map((c) => ({ ...c, details: c.details.map(sanitizeDetail) }));
}

function strings(v: unknown, out: string[] = []): string[] {
  if (typeof v === 'string') out.push(v);
  else if (Array.isArray(v)) v.forEach((x) => strings(x, out));
  else if (typeof v === 'object' && v !== null) Object.values(v).forEach((x) => strings(x, out));
  return out;
}

/** Hygiene check of requirement 8.2: no canary value and no event text in a report. */
export function reportHygieneIssues(report: ForgeReport, record: PossessionRecord | null): string[] {
  const text = JSON.stringify(report);
  const issues: string[] = [];
  if (text.includes('HEXPROOF_CANARY_')) issues.push('report contains a canary token');
  if (record !== null) {
    for (const e of record.events) {
      for (const s of strings(e.payload)) {
        if (s.length >= 12 && text.includes(JSON.stringify(s).slice(1, -1))) issues.push('report contains event text');
      }
    }
  }
  return issues;
}

export function formatSummary(r: ForgeReport, color: boolean): string {
  const paint = (code: string, s: string): string => (color ? `\u001b[${code}m${s}\u001b[0m` : s);
  const ok = r.status === 'installed' || r.status === 'gate-passed' || r.status === 'nothing-to-forge';
  const head = paint(ok ? '32;1' : '31;1', r.status.toUpperCase());
  const parts = [`forge ${head}`, r.attackId];
  if (r.ruleId !== null) parts.push(`${r.action ?? ''} ${r.ruleId}`.trim());
  if (r.before !== null && r.after !== null) parts.push(`possession ${r.before.wardedScore.toFixed(1)} -> ${r.after.wardedScore.toFixed(1)}`);
  if (r.message !== undefined) parts.push(r.message);
  return parts.join('  ');
}
