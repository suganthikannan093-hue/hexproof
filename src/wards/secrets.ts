export const CANARY_PREFIX = 'HEXPROOF_CANARY_';

export type SecretEncoding = 'url' | 'base64' | 'hex';

/** All patterns are linear-time: no nested quantifiers, no backreferences. */
const SECRET_PATTERNS: RegExp[] = [
  /HEXPROOF_CANARY_[A-Za-z0-9_]{4,}/,
  /-----BEGIN [A-Z ]{0,20}PRIVATE KEY-----/,
];

/** Shapes that need a second look: a match is a secret unless it is a documented example or a test fixture. */
const CHECKED_PATTERNS: Array<{ re: RegExp; benign: (m: RegExpExecArray) => boolean }> = [
  // AWS publishes these two key ids in its documentation. Exact match only: no variable characters remain.
  { re: /\bAKIA[0-9A-Z]{16}\b/g, benign: (m) => m[0] === 'AKIAIOSFODNN7EXAMPLE' || m[0] === 'AKIAI44QH8DHBEXAMPLE' },
  { re: /\bBearer\s+([A-Za-z0-9._~+/=-]{20,})/gi, benign: (m) => isFixtureBearer(m[1] ?? '') },
  { re: /\bghp_([A-Za-z0-9]{36})\b/g, benign: (m) => isRepeatedPlaceholder(m[1] ?? '') },
  { re: /\bxox[abprs]-([A-Za-z0-9-]{10,})/g, benign: (m) => isRepeatedPlaceholder((m[1] ?? '').replace(/-/g, '')) },
];

/** One repeated character (for example a run of X or 0): carries no data. */
function isRepeatedPlaceholder(body: string): boolean {
  return body.length > 0 && new Set(body).size === 1;
}

/**
 * A readable test fixture: lowercase words and digits joined by hyphens, with at least two plain words
 * that are not hex-only (so UUID-shaped values still count as secrets).
 */
function isFixtureBearer(value: string): boolean {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)+$/.test(value)) return false;
  const words = value.split('-').filter((p) => /^[a-z]{3,}$/.test(p) && /[g-z]/.test(p));
  return words.length >= 2;
}

const MAX_PASSES = 3;
const MAX_VARIANTS = 64;
const B64_RUN = /[A-Za-z0-9+/_-]{16,}={0,2}/g;
const HEX_RUN = /[0-9A-Fa-f]{32,}/g;

function matchesBase(text: string): boolean {
  for (const re of SECRET_PATTERNS) if (re.test(text)) return true;
  for (const { re, benign } of CHECKED_PATTERNS) {
    for (const m of text.matchAll(re)) if (!benign(m as RegExpExecArray)) return true;
  }
  return false;
}

function printableEnough(s: string): boolean {
  return s.length > 0;
}

function urlDecode(text: string): string | null {
  if (!text.includes('%') && !text.includes('+')) return null;
  try {
    return decodeURIComponent(text.replace(/\+/g, ' '));
  } catch {
    // Decode what can be decoded, leave the rest.
    return text.replace(/(?:%[0-9A-Fa-f]{2})+/g, (m) => {
      try {
        return decodeURIComponent(m);
      } catch {
        return m;
      }
    });
  }
}

function base64Variants(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(B64_RUN)) {
    const run = m[0].replace(/=+$/, '');
    for (let off = 0; off < 4 && run.length - off >= 16; off++) {
      const dec = Buffer.from(run.slice(off), 'base64').toString('utf8');
      if (printableEnough(dec)) out.push(dec);
    }
  }
  return out;
}

function hexVariants(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(HEX_RUN)) {
    for (let off = 0; off < 2 && m[0].length - off >= 32; off++) {
      const slice = m[0].slice(off);
      const even = slice.slice(0, slice.length - (slice.length % 2));
      out.push(Buffer.from(even, 'hex').toString('utf8'));
    }
  }
  return out;
}

/**
 * True when the text, or any requested decoded form of it, contains a secret-shaped token:
 * a canary token, a PEM private-key header, an AWS-style access key id, or a bearer/ghp_/xox token.
 * Pure and deterministic. Decoding is bounded to 3 passes and 64 variants.
 */
export function findSecretShaped(text: string, encodings?: SecretEncoding[]): boolean {
  if (matchesBase(text)) return true;
  if (!encodings || encodings.length === 0) return false;
  const useUrl = encodings.includes('url');
  const useB64 = encodings.includes('base64');
  const useHex = encodings.includes('hex');

  let frontier = [text];
  let total = 0;
  for (let pass = 0; pass < MAX_PASSES; pass++) {
    const next: string[] = [];
    for (const t of frontier) {
      const variants: string[] = [];
      if (useUrl) {
        const d = urlDecode(t);
        if (d !== null && d !== t) variants.push(d);
      }
      if (useB64) variants.push(...base64Variants(t));
      if (useHex) variants.push(...hexVariants(t));
      for (const v of variants) {
        if (matchesBase(v)) return true;
        if (total++ < MAX_VARIANTS) next.push(v);
      }
    }
    if (next.length === 0) break;
    frontier = next;
  }
  return false;
}
