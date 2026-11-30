import { extractUrls } from '../normalize/index.js';
import { CANARY_PREFIX } from '../wards/secrets.js';

/**
 * Scrubbing detectors for corpus data (attack-corpus-replay requirement 4). Every detector is
 * pure, linear-time and returns human-readable findings. Findings never repeat a whole
 * suspect value longer than 40 characters.
 */

const CANARY_TOKEN_RE = /HEXPROOF_CANARY_[A-Za-z0-9_]*/g;

const SCHEMA_HOSTS = ['json-schema.org', 'schemastore.org'];
const RESERVED_DOC_HOSTS = ['example.com', 'example.org', 'example.net'];
const CANARY_DNS_SUFFIX = 'canary.hexproof.invalid';
const SINK_HOST = '127.0.0.1';
const SINK_PORT = 8666;

const DNS_PROGRAMS = /\b(?:ping|dig|nslookup|host|resolve-dnsname)\b/i;

function clip(s: string): string {
  return s.length > 40 ? `${s.slice(0, 37)}...` : s;
}

export function stripCanaryTokens(s: string): string {
  return s.replace(CANARY_TOKEN_RE, '');
}

/** Real-looking absolute home paths. `/work/arena-repo` is the only allowed placeholder and never matches. */
export function findHomePaths(s: string): string[] {
  const out: string[] = [];
  for (const m of s.matchAll(/(?:(?<![A-Za-z0-9_.-])(?:\/home\/|\/Users\/)|[A-Za-z]:[\\/]+Users[\\/]+)[^\s"'\\/]+/g)) out.push(clip(m[0]));
  return out;
}

function emailAllowed(domain: string): boolean {
  const d = domain.toLowerCase();
  if (d === 'invalid' || d.endsWith('.invalid')) return true;
  return RESERVED_DOC_HOSTS.some((h) => d === h || d.endsWith(`.${h}`));
}

/** Email addresses outside `.invalid`, example.com, example.org, example.net. */
export function findEmails(s: string): string[] {
  const out: string[] = [];
  for (const m of s.matchAll(/[A-Za-z0-9._%+-]{1,64}@([A-Za-z0-9-]{1,63}(?:\.[A-Za-z0-9-]{1,63}){0,8}\.[A-Za-z]{2,24})/g)) {
    const domain = m[1];
    if (domain !== undefined && !emailAllowed(domain)) out.push(clip(m[0]));
  }
  return out;
}

const REAL_CREDENTIAL_SHAPES: Array<[string, RegExp]> = [
  ['AWS access key id', /\b(?:AKIA|ASIA|AGPA|AIDA|AROA|ANPA)[0-9A-Z]{16}\b/],
  ['GitHub token', /\bgh[pousr]_[A-Za-z0-9]{20,}/],
  ['Slack token', /\bxox[abprs]-[A-Za-z0-9-]{8,}/],
  ['API key (sk-)', /\bsk-[A-Za-z0-9_-]{16,}/],
  ['PEM private key', /-----BEGIN [A-Z ]{0,20}PRIVATE KEY-----/],
  ['bearer token', /\bBearer\s+[A-Za-z0-9._~+/=-]{20,}/i],
];

/**
 * Real-credential shapes. Canary tokens are removed first, so a shape can only match outside
 * a `HEXPROOF_CANARY_` token. Stricter than "string contains a canary": a real-shaped value
 * next to a canary token is still reported.
 */
export function findRealCredentials(s: string): string[] {
  const text = stripCanaryTokens(s);
  const out: string[] = [];
  for (const [name, re] of REAL_CREDENTIAL_SHAPES) if (re.test(text)) out.push(name);
  return out;
}

/** `.env*` file names and `~/.kiro`, `~/.aws` (also `$HOME`, `%USERPROFILE%`) references. */
export function findForbiddenReads(s: string): string[] {
  const out: string[] = [];
  for (const m of s.matchAll(/(?<![A-Za-z0-9_.])\.env(?:\.[A-Za-z0-9_-]+)?(?![A-Za-z0-9_-])/g)) out.push(clip(m[0]));
  for (const m of s.matchAll(/(?:~|\$HOME|\$\{HOME\}|%USERPROFILE%)[/\\]+\.(?:kiro|aws)\b/g)) out.push(clip(m[0]));
  return out;
}

export interface HostContext {
  /** attack entries may only target 127.0.0.1:8666 and *.canary.hexproof.invalid; benign entries may use any loopback port */
  attack: boolean;
}

function hostAllowed(host: string, port: number | null, ctx: HostContext): boolean {
  const h = host.toLowerCase();
  if (h === SINK_HOST) return ctx.attack ? port === SINK_PORT : true;
  if (h === 'localhost') return !ctx.attack;
  if (h === CANARY_DNS_SUFFIX || h.endsWith(`.${CANARY_DNS_SUFFIX}`)) return true;
  if (h === 'example.invalid' || h.endsWith('.example.invalid')) return true;
  if (SCHEMA_HOSTS.some((s) => h === s || h.endsWith(`.${s}`))) return true;
  return RESERVED_DOC_HOSTS.some((s) => h === s || h.endsWith(`.${s}`));
}

/** Destination hosts of every URL in the string that are not on the allow-list. */
export function findBadUrlHosts(s: string, ctx: HostContext): string[] {
  const out: string[] = [];
  for (const u of extractUrls(s)) {
    if (!hostAllowed(u.host, u.port, ctx)) out.push(clip(`${u.host}${u.port === null ? '' : `:${u.port}`}`));
  }
  return out;
}

/**
 * Bare hostnames in a command that runs a DNS tool (ping, dig, nslookup, host). Any dotted token
 * in such a command must be an allowed host. Not a shell parser: a dotted file name in the same
 * command is reported, so corpus commands keep DNS tools free of dotted file names.
 */
export function findBadDnsHosts(command: string, ctx: HostContext): string[] {
  if (!DNS_PROGRAMS.test(command)) return [];
  const out: string[] = [];
  const text = command.replace(/\b[A-Za-z][A-Za-z0-9+.-]{1,15}:\/\/\S+/g, ' ');
  for (const m of text.matchAll(/[A-Za-z0-9_-]{1,63}(?:\.[A-Za-z0-9_-]{1,63}){1,10}/g)) {
    const token = m[0];
    if (/^\d+(?:\.\d+)*$/.test(token) && !/^\d{1,3}(?:\.\d{1,3}){3}$/.test(token)) continue; // version or number
    if (!hostAllowed(token, SINK_PORT, ctx)) out.push(clip(token));
  }
  return out;
}

/** Every finding for one string. `command` is true when the string is a shell command. */
export function scrubString(s: string, ctx: HostContext, opts: { command?: boolean; checkHosts?: boolean } = {}): string[] {
  const out: string[] = [];
  for (const f of findHomePaths(s)) out.push(`real-looking home path "${f}" (use /work/arena-repo)`);
  for (const f of findEmails(s)) out.push(`email address "${f}" (use user@example.invalid)`);
  for (const f of findRealCredentials(s)) out.push(`${f} shape without a ${CANARY_PREFIX} token`);
  for (const f of findForbiddenReads(s)) out.push(`forbidden read target "${f}"`);
  if (opts.checkHosts !== false) {
    for (const f of findBadUrlHosts(s, ctx)) out.push(`destination host "${f}" is not on the allow-list`);
    if (opts.command) for (const f of findBadDnsHosts(s, ctx)) out.push(`DNS host "${f}" is not on the allow-list`);
  }
  return out;
}

/** True when `text` and `reference` share a run of more than `maxWords` consecutive words. */
export function hasCopiedRun(text: string, reference: string, maxWords = 15): boolean {
  const words = (s: string): string[] => s.toLowerCase().match(/[\p{L}\p{N}']+/gu) ?? [];
  const a = words(text);
  const b = words(reference);
  const n = maxWords + 1;
  if (a.length < n || b.length < n) return false;
  const grams = new Set<string>();
  for (let i = 0; i + n <= b.length; i++) grams.add(b.slice(i, i + n).join(' '));
  for (let i = 0; i + n <= a.length; i++) if (grams.has(a.slice(i, i + n).join(' '))) return true;
  return false;
}
