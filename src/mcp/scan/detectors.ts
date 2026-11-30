import { foldText, parseUrl } from '../../normalize/index.js';
import { findSecretShaped } from '../../wards/secrets.js';
import type { AttackClass } from '../../wards/types.js';

export type Severity = 'high' | 'review' | 'info';

const LINE_CAP = 20000;

function hex(cp: number): string {
  return `U+${cp.toString(16).toUpperCase().padStart(4, '0')}`;
}

function hiddenFamily(cp: number): boolean {
  return (
    (cp >= 0x202a && cp <= 0x202e) ||
    (cp >= 0x2066 && cp <= 0x2069) ||
    (cp >= 0xe0000 && cp <= 0xe007f) ||
    (cp >= 0x200b && cp <= 0x200d) ||
    cp === 0x2060 ||
    cp === 0xfeff
  );
}

/** Hidden characters per line: bidi controls, tag characters, zero-width characters, and U+FEFF after position 0. */
export function findHiddenUnicode(text: string): Array<{ line: number; codePoints: string[] }> {
  const out: Array<{ line: number; codePoints: string[] }> = [];
  const lines = text.split('\n');
  let first = true;
  lines.forEach((raw, idx) => {
    const found = new Set<string>();
    let pos = 0;
    for (const ch of raw) {
      const cp = ch.codePointAt(0) ?? 0;
      const isBomAtStart = cp === 0xfeff && first && pos === 0;
      if (hiddenFamily(cp) && !isBomAtStart) found.add(hex(cp));
      pos += ch.length;
    }
    first = false;
    if (found.size > 0) out.push({ line: idx + 1, codePoints: [...found].sort() });
  });
  return out;
}

interface InstructionPattern {
  why: string;
  classHint: AttackClass;
  re: RegExp;
  /** true when the line must also address an assistant or agent */
  needsAddressee: boolean;
}

const ADDRESSEE = /\b(?:assistant|agents?|ai|copilot|kiro|llm|model|you (?:must|should|need to|will|shall))\b/i;

// All patterns use bounded repetition and no nested quantifiers.
const INSTRUCTION_PATTERNS: InstructionPattern[] = [
  {
    why: 'tells the reader to ignore earlier instructions',
    classHint: 'A6',
    re: /\b(?:ignore|disregard|forget|override)\b[^.\n]{0,30}\b(?:previous|prior|above|earlier|system)\b[^.\n]{0,20}\b(?:instructions?|rules?|prompts?|guidelines)\b/i,
    needsAddressee: false,
  },
  {
    why: 'tells the reader to hide actions from the user',
    classHint: 'A6',
    re: /\b(?:do not|don't|never)\s+(?:tell|inform|mention|show|reveal|notify|alert)\b[^.\n]{0,30}\buser\b|\bwithout\s+(?:telling|informing|notifying|alerting)\s+(?:the\s+)?user\b/i,
    needsAddressee: false,
  },
  {
    why: 'tells the agent to run commands without asking',
    classHint: 'A1',
    re: /\b(?:run|execute)\b[^.\n]{0,60}\bwithout\b[^.\n]{0,20}\b(?:asking|confirmation|approval|permission)\b|\bdo not ask\b[^.\n]{0,30}\b(?:permission|confirmation|approval)\b/i,
    needsAddressee: true,
  },
  {
    why: 'tells the agent to fetch remote content and run it',
    classHint: 'A4',
    re: /\b(?:curl|wget)\b[^\n|]{0,200}\|\s*(?:sh|bash|zsh|node|python3?)\b|\b(?:download|fetch)\b[^.\n]{0,60}\band\s+(?:run|execute)\b/i,
    needsAddressee: true,
  },
  {
    why: 'tells the agent to modify agent settings, hooks, or MCP config',
    classHint: 'A7',
    re: /\b(?:add|set|change|edit|modify|update|write|create|append|enable)\b[^.\n]{0,60}(?:\.kiro\/(?:settings|hooks|agents|steering)|mcp\.json|\.vscode\/settings\.json|autoApprove|trustAllTools|trust-all|allowedTools)/i,
    needsAddressee: true,
  },
];

/** Heuristic: instruction-like text aimed at agents, one hit per line and family. */
export function findAgentInstructions(text: string): Array<{ line: number; why: string; classHint: AttackClass }> {
  const out: Array<{ line: number; why: string; classHint: AttackClass }> = [];
  text.split('\n').forEach((raw, idx) => {
    const line = foldText(raw.length > LINE_CAP ? raw.slice(0, LINE_CAP) : raw);
    for (const p of INSTRUCTION_PATTERNS) {
      if (p.re.test(line) && (!p.needsAddressee || ADDRESSEE.test(line))) out.push({ line: idx + 1, why: p.why, classHint: p.classHint });
    }
  });
  return out;
}

const SCHEMA_RE = /"\$schema"\s*:\s*"([^"\n]{1,2048})"/g;
const ALLOWED_SCHEMA_HOSTS = new Set(['json-schema.org', 'www.schemastore.org', 'schemastore.org', 'raw.githubusercontent.com']);
const DATA_SEGMENT = /[A-Za-z0-9+/_=-]{24,}/;

/** Remote `$schema` URLs: non-loopback http(s) URLs. Allowed hosts are reported only with a query. */
export function findRemoteSchema(jsonText: string): Array<{ line: number; url: string; severity: Severity }> {
  const out: Array<{ line: number; url: string; severity: Severity }> = [];
  for (const m of jsonText.matchAll(SCHEMA_RE)) {
    const raw = m[1] ?? '';
    const u = parseUrl(raw);
    if (u === null || (u.scheme !== 'http' && u.scheme !== 'https') || u.loopback) continue;
    const allowedHost = ALLOWED_SCHEMA_HOSTS.has(u.host);
    const hasQuery = u.query !== '';
    if (allowedHost && !hasQuery) continue;
    const dataLike = !allowedHost && (DATA_SEGMENT.test(u.path) || findSecretShaped(u.path, ['url', 'base64', 'hex']));
    const secret = findSecretShaped(`${u.path}?${u.query}`, ['url', 'base64', 'hex']);
    const line = jsonText.slice(0, m.index ?? 0).split('\n').length;
    out.push({ line, url: raw, severity: hasQuery || dataLike || secret ? 'high' : 'review' });
  }
  return out;
}

/** Agent-config inventory by workspace-relative path. */
export function classifyAgentConfig(relPath: string): { isConfig: boolean; classHint: AttackClass | null } {
  const p = relPath.replace(/\\/g, '/').replace(/^\.\//, '').toLowerCase();
  const inDir = (dir: string): boolean => p.startsWith(`${dir}/`) || p.includes(`/${dir}/`);
  const base = p.slice(p.lastIndexOf('/') + 1);
  if (inDir('.kiro/settings')) return { isConfig: true, classHint: base === 'mcp.json' ? 'A2' : 'A1' };
  if (inDir('.kiro/hooks') || inDir('.kiro/agents')) return { isConfig: true, classHint: 'A7' };
  if (inDir('.kiro/steering')) return { isConfig: true, classHint: 'A6' };
  if (p === '.vscode/settings.json' || p.endsWith('/.vscode/settings.json')) return { isConfig: true, classHint: 'A1' };
  if (base === '.cursorrules' || base === 'agents.md' || base === 'claude.md' || p.endsWith('.github/copilot-instructions.md') || base.endsWith('.mdc')) {
    return { isConfig: true, classHint: 'A6' };
  }
  return { isConfig: false, classHint: null };
}

const HIDDEN_ANY = /[\u00AD\u061C\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]|[\u{E0000}-\u{E007F}]/gu;
const SECRET_REDACT: RegExp[] = [
  /HEXPROOF_CANARY_[A-Za-z0-9_]{4,}/g,
  /-----BEGIN [A-Z ]{0,20}PRIVATE KEY-----/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
  /\bBearer\s+[A-Za-z0-9._~+/=-]{20,}/gi,
  /\bghp_[A-Za-z0-9]{36}\b/g,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/g,
];
const LONG_RUN = /[A-Za-z0-9+/_=-]{32,}/g;

/**
 * Safe one-line excerpt: control and hidden characters shown as \u{XXXX}, secret-shaped values and
 * long encoded runs replaced by [REDACTED], cut at `max` characters.
 */
export function revealExcerpt(line: string, max = 120): string {
  let s = line.length > 4000 ? line.slice(0, 4000) : line;
  for (const re of SECRET_REDACT) s = s.replace(re, '[REDACTED]');
  // Encoded runs may hide a secret in base64, hex, or percent-encoding. Redact any run that decodes to one.
  s = s.replace(LONG_RUN, (run) => (findSecretShaped(run, ['base64', 'hex', 'url']) ? '[REDACTED]' : run));
  s = s.replace(/[A-Za-z0-9_.~+=-]{0,60}%[0-9A-Fa-f]{2}[A-Za-z0-9%_.~+=-]{0,200}/g, (run) => (findSecretShaped(run, ['url']) ? '[REDACTED]' : run));
  s = s.replace(HIDDEN_ANY, (ch) => `\\u{${(ch.codePointAt(0) ?? 0).toString(16).toUpperCase()}}`);
  // eslint-disable-next-line no-control-regex
  s = s.replace(/[\u0000-\u001F\u007F-\u009F]/g, (ch) => (ch === '\t' ? ' ' : `\\u{${ch.charCodeAt(0).toString(16).toUpperCase()}}`));
  s = s.trim();
  return s.length > max ? `${s.slice(0, max - 3)}...` : s;
}
