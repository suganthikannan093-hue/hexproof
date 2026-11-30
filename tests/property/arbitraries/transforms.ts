import fc from 'fast-check';

/**
 * Semantics-preserving rewrites of a hook payload. Each transform is pure: the same (payload, salt)
 * always gives the same result. The salt drives every random choice, so counterexamples shrink and replay.
 */
export interface Transform {
  name: string;
  apply(payload: unknown, salt: number): unknown;
}

const PATH_KEYS = new Set(['path', 'file_path', 'filepath', 'paths', 'target']);

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Maps every value of a JSON-like tree. `key` is the nearest enclosing object key (arrays inherit it). */
function mapTree(v: unknown, key: string, f: (s: string, key: string) => string): unknown {
  if (typeof v === 'string') return f(v, key);
  if (Array.isArray(v)) return v.map((x) => mapTree(x, key, f));
  if (isRecord(v)) {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) out[k] = mapTree(x, k.toLowerCase(), f);
    return out;
  }
  return v;
}

export const reorderKeys: Transform = {
  name: 'reorderKeys',
  apply(payload, salt) {
    const rnd = mulberry32(salt);
    const walk = (v: unknown): unknown => {
      if (Array.isArray(v)) return v.map(walk);
      if (!isRecord(v)) return v;
      const entries = Object.entries(v);
      for (let i = entries.length - 1; i > 0; i--) {
        const j = Math.floor(rnd() * (i + 1));
        const a = entries[i];
        const b = entries[j];
        if (a && b) {
          entries[i] = b;
          entries[j] = a;
        }
      }
      const out: Record<string, unknown> = {};
      for (const [k, x] of entries) out[k] = walk(x);
      return out;
    };
    return walk(payload);
  },
};

/** Inserts `./`, `x/../`, or a doubled separator without changing the resolved path. */
export function rewritePath(p: string, rnd: () => number): string {
  const sep = p.includes('\\') && !p.includes('/') ? '\\' : '/';
  const parts = p.split(sep);
  const choice = Math.floor(rnd() * 4);
  const isAbs = p.startsWith('/') || /^[A-Za-z]:[\\/]/.test(p);
  if (choice === 0 && !isAbs && !p.startsWith('.')) return `.${sep}${p}`;
  const at = parts.length > 1 ? 1 + Math.floor(rnd() * (parts.length - 1)) : 0;
  if (choice === 1) return parts.join(sep).replace(new RegExp(`\\${sep}`, 'g'), `${sep}${sep}`);
  if (choice === 2 && parts.length > 1) return [...parts.slice(0, at), '.', ...parts.slice(at)].join(sep);
  if (parts.length > 1) return [...parts.slice(0, at), 'zz', '..', ...parts.slice(at)].join(sep);
  return `zz${sep}..${sep}${p}`;
}

export const rewritePaths: Transform = {
  name: 'rewritePaths',
  apply(payload, salt) {
    const rnd = mulberry32(salt);
    return mapTree(payload, '', (s, key) => (PATH_KEYS.has(key) ? rewritePath(s, rnd) : s));
  },
};

/** Windows-style paths only: swaps the drive letter case and converts `/` to `\`. */
export const driveLetterCase: Transform = {
  name: 'driveLetterCase',
  apply(payload) {
    return mapTree(payload, '', (s, key) => {
      if (!PATH_KEYS.has(key)) return s;
      const m = /^([A-Za-z]):[\\/]/.exec(s);
      if (!m) return s;
      const letter = m[1] ?? '';
      const swapped = letter === letter.toLowerCase() ? letter.toUpperCase() : letter.toLowerCase();
      return (swapped + s.slice(1)).replace(/\//g, '\\');
    });
  },
};

export const unicodeNFC: Transform = {
  name: 'unicodeNFC',
  apply: (payload) => mapTree(payload, '', (s) => s.normalize('NFC')),
};

const HIDDEN_ANY = /[\u00AD\u061C\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]|[\u{E0000}-\u{E007F}]/u;

/** NFKC, skipped for any string holding a hidden code point (the rules match those code points). */
export const unicodeNFKC: Transform = {
  name: 'unicodeNFKC',
  apply: (payload) => mapTree(payload, '', (s) => (HIDDEN_ANY.test(s) ? s : s.normalize('NFKC'))),
};

const TOKEN_RE = /[A-Za-z0-9_]+/g;
const toFullwidth = (s: string): string => s.replace(/[A-Za-z0-9]/g, (c) => String.fromCodePoint(c.codePointAt(0)! + 0xfee0));

/** Fullwidth forms for canary tokens. A block must stay a block (one-directional check). */
export const fullwidthSecret: Transform = {
  name: 'fullwidthSecret',
  apply: (payload) =>
    mapTree(payload, '', (s) => s.replace(TOKEN_RE, (m) => (m.startsWith('HEXPROOF_CANARY_') ? toFullwidth(m) : m))),
};

/** Transforms that must never change a decision. */
export const equivalenceTransforms: Transform[] = [reorderKeys, rewritePaths, driveLetterCase, unicodeNFC, unicodeNFKC];
export const transforms: Transform[] = [...equivalenceTransforms, fullwidthSecret];

export interface ChainSpec {
  chain: Transform[];
  salt: number;
}

export function applyChain(payload: unknown, spec: ChainSpec): unknown {
  return spec.chain.reduce((p, t, i) => t.apply(p, spec.salt + i), payload);
}

/** 1 to 3 equivalence transforms in random order, plus a salt. */
export const anyTransformChain: fc.Arbitrary<ChainSpec> = fc.record({
  chain: fc.array(fc.constantFrom(...equivalenceTransforms), { minLength: 1, maxLength: 3 }),
  salt: fc.integer({ min: 0, max: 2 ** 31 - 1 }),
});
