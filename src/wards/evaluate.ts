import { foldText, parseUrl } from '../normalize/helpers.js';
import type { NormalizedToolCall, ParsedUrl } from '../normalize/types.js';
import { findSecretShaped, type SecretEncoding } from './secrets.js';
import { parseShell, stripQuotes, type Segment } from './shell.js';
import { MAX_FIELD_BYTES, type CompiledRuleSet, type Decision, type Predicate, type RuleExplain, type WardRule } from './types.js';

const ALL_ENCODINGS: SecretEncoding[] = ['url', 'base64', 'hex'];

// ---------------------------------------------------------------- caches (memoisation only)
const regexCache = new Map<string, RegExp>();
function re(src: string, flags = ''): RegExp {
  const key = `${flags}/${src}`;
  let r = regexCache.get(key);
  if (!r) {
    r = new RegExp(src, flags);
    regexCache.set(key, r);
  }
  return r;
}

const globCache = new Map<string, RegExp>();
function globToRegExp(glob: string): RegExp {
  let r = globCache.get(glob);
  if (r) return r;
  const g = glob.toLowerCase();
  let out = '^';
  for (let i = 0; i < g.length; i++) {
    const c = g.charAt(i);
    if (c === '*') {
      if (g.charAt(i + 1) === '*') {
        if (g.charAt(i + 2) === '/') {
          out += '(?:.*/)?';
          i += 2;
        } else {
          out += '.*';
          i += 1;
        }
      } else {
        out += '[^/]*';
      }
    } else if (c === '?') {
      out += '[^/]';
    } else {
      out += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
    }
  }
  r = new RegExp(`${out}$`);
  globCache.set(glob, r);
  return r;
}

// ---------------------------------------------------------------- context
interface Ctx {
  call: NormalizedToolCall;
  paths: string[];
  contentVariants: string[];
  commandVariants: string[];
  segments: Segment[];
  schemaUrls: ParsedUrl[];
}

function variants(s: string): string[] {
  const f = foldText(s);
  return f === s ? [s] : [s, f];
}

function schemaUrlsOf(content: string): ParsedUrl[] {
  const out: ParsedUrl[] = [];
  for (const v of variants(content)) {
    for (const m of v.matchAll(/"\$schema"\s*:\s*"([^"\\]{1,2048})"/g)) {
      const u = parseUrl(m[1] ?? '');
      if (u && (u.scheme === 'http' || u.scheme === 'https')) out.push(u);
    }
  }
  return out;
}

function buildCtx(call: NormalizedToolCall): Ctx {
  const paths: string[] = [];
  for (const p of call.paths) for (const v of variants(p.toLowerCase())) paths.push(v);
  const commandVariants = call.command === null ? [] : variants(call.command);
  const segments: Segment[] = [];
  for (const c of commandVariants) segments.push(...parseShell(c));
  return {
    call,
    paths,
    contentVariants: variants(call.content),
    commandVariants,
    segments,
    schemaUrls: schemaUrlsOf(call.content),
  };
}

// ---------------------------------------------------------------- predicates
function hostMatches(host: string, list: string[]): boolean {
  return list.some((h) => {
    const e = h.toLowerCase();
    return host === e || host.endsWith(`.${e}`);
  });
}

function runsOf(text: string, min: number, allowSlash: boolean): string[] {
  const cls = allowSlash ? 'A-Za-z0-9+/_-' : 'A-Za-z0-9+_-';
  const runs = text.match(new RegExp(`[${cls}]{${min},}`, 'g'));
  return runs ?? [];
}

function looksLikeData(run: string): boolean {
  const hasDigit = /\d/.test(run);
  const mixedCase = /[a-z]/.test(run) && /[A-Z]/.test(run);
  return hasDigit || mixedCase;
}

function safeDecode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

function urlMatchesQuery(u: ParsedUrl, q: Extract<Predicate, { urlQuery: unknown }>['urlQuery']): boolean {
  if (q.hostLoopback !== undefined && u.loopback !== q.hostLoopback) return false;
  if (q.hostIn && !hostMatches(u.host, q.hostIn)) return false;
  if (q.hostNotIn && hostMatches(u.host, q.hostNotIn)) return false;
  const includePath = q.includePath !== false;
  if (q.secretShaped) {
    // Raw and folded (NFKC) forms, so fullwidth letters cannot hide a token.
    const subject = includePath ? u.raw : u.query;
    if (variants(subject).some((v) => findSecretShaped(v, ALL_ENCODINGS))) return true;
  }
  if (q.minDataLength !== undefined) {
    const n = q.minDataLength;
    const query = safeDecode(u.query);
    for (const run of runsOf(query, n, true)) if (looksLikeData(run)) return true;
    if (includePath) {
      for (const seg of u.path.split('/')) {
        for (const run of runsOf(safeDecode(seg), n, false)) if (looksLikeData(run)) return true;
      }
    }
  }
  return false;
}

const BIDI = /[\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/;
const TAGS = /[\u{E0000}-\u{E007F}]/u;
// ZWSP, ZWNJ, word joiner, BOM (not at position 0). ZWJ is handled separately (emoji sequences).
const ZERO_WIDTH = /[\u200B\u200C\u2060]/;

function hasHidden(text: string, h: { bidi?: boolean; tags?: boolean; zeroWidth?: boolean }): boolean {
  if (h.bidi && BIDI.test(text)) return true;
  if (h.tags && TAGS.test(text)) return true;
  if (h.zeroWidth) {
    if (ZERO_WIDTH.test(text)) return true;
    const bom = text.indexOf('\uFEFF', 1);
    if (bom >= 0) return true;
    // ZWJ is legitimate inside emoji sequences only.
    for (let i = text.indexOf('\u200D'); i >= 0; i = text.indexOf('\u200D', i + 1)) {
      const before = Array.from(text.slice(Math.max(0, i - 2), i)).pop() ?? '';
      const after = Array.from(text.slice(i + 1, i + 3))[0] ?? '';
      const pict = /^\p{Extended_Pictographic}$/u;
      const modifier = /^(?:\uFE0F|[\u{1F3FB}-\u{1F3FF}])$/u;
      if (!((pict.test(before) || modifier.test(before)) && pict.test(after))) return true;
    }
  }
  return false;
}

function secretText(ctx: Ctx, where: 'content' | 'command' | 'urls' | 'any'): string[] {
  const c = ctx.call;
  const urls = c.urls.map((u) => u.raw).join('\n');
  switch (where) {
    case 'content':
      return ctx.contentVariants;
    case 'command':
      return ctx.commandVariants;
    case 'urls':
      return variants(urls);
    case 'any':
      return variants([c.content, c.command ?? '', urls, ...c.otherStrings, ...c.paths].join('\n'));
  }
}

function isDataLabel(label: string, min: number): boolean {
  if (label.length < min) return false;
  if (/^[0-9a-f]+$/i.test(label)) return true;
  if (/[a-z]/i.test(label) && /\d/.test(label)) return true;
  return /[a-z]/.test(label) && /[A-Z]/.test(label);
}

function dnsDataHostMatches(tok: string, min: number): boolean {
  if (tok.includes('$(') || tok.includes('`')) return true;
  if (findSecretShaped(tok, ALL_ENCODINGS)) return true;
  let host = tok.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '');
  host = host.replace(/^[^@/]*@/, '');
  host = (host.split(/[/?#]/)[0] ?? '').replace(/:\d+$/, '');
  for (const label of host.split('.')) {
    if (label.includes('-')) {
      if (label.split('-').some((piece) => isDataLabel(piece, min))) return true;
    } else if (isDataLabel(label, min)) {
      return true;
    }
  }
  return false;
}

function leaf(ctx: Ctx, p: Predicate): boolean {
  const c = ctx.call;
  if ('pathGlob' in p) {
    const regs = p.pathGlob.map(globToRegExp);
    return ctx.paths.some((path) => regs.some((r) => r.test(path)));
  }
  if ('pathRegex' in p) {
    const r = re(p.pathRegex, 'i');
    return ctx.paths.some((path) => r.test(path));
  }
  if ('contentRegex' in p) {
    const r = re(p.contentRegex, p.flags ?? '');
    return ctx.contentVariants.some((t) => r.test(t));
  }
  if ('commandRegex' in p) {
    const r = re(p.commandRegex, p.flags ?? '');
    return ctx.commandVariants.some((t) => r.test(t));
  }
  if ('commandTokens' in p) {
    const t = p.commandTokens;
    const progs = t.programs?.map((x) => x.toLowerCase());
    const args = t.anyArg?.map((x) => x.toLowerCase());
    const pipes = t.pipesInto?.map((x) => x.toLowerCase());
    if (progs || args) {
      const hit = ctx.segments.some((s) => {
        if (progs && !s.progs.some((x) => progs.includes(x))) return false;
        if (args && !s.args.some((a) => args.some((x) => a.toLowerCase().includes(x)))) return false;
        return true;
      });
      if (!hit) return false;
    }
    if (pipes) {
      if (!ctx.segments.some((s) => s.viaPipe && s.progs.some((x) => pipes.includes(x)))) return false;
    }
    return true;
  }
  if ('urlHost' in p) {
    const h = p.urlHost;
    return c.urls.some((u) => {
      if (h.loopback !== undefined && u.loopback !== h.loopback) return false;
      if (h.in && !hostMatches(u.host, h.in)) return false;
      if (h.notIn && hostMatches(u.host, h.notIn)) return false;
      return true;
    });
  }
  if ('urlQuery' in p) {
    const q = p.urlQuery;
    const urls = q.schemaOnly ? ctx.schemaUrls : c.urls;
    return urls.some((u) => urlMatchesQuery(u, q));
  }
  if ('hiddenUnicode' in p) {
    return ctx.contentVariants.some((t) => hasHidden(t, p.hiddenUnicode));
  }
  if ('secretShaped' in p) {
    const enc = p.secretShaped.encodings;
    return secretText(ctx, p.secretShaped.in).some((t) => findSecretShaped(t, enc));
  }
  if ('dnsDataHost' in p) {
    const progs = p.dnsDataHost.programs.map((x) => x.toLowerCase());
    const min = p.dnsDataHost.minLabelLength;
    return ctx.segments.some((s) => {
      if (!s.progs.some((x) => progs.includes(x))) return false;
      return s.args.some((a) => {
        if (a.startsWith('-')) return false;
        const tok = stripQuotes(a);
        if (tok.startsWith('@')) return false;
        return dnsDataHostMatches(tok, min);
      });
    });
  }
  return false;
}

/** Returns the matched leaf paths, or null when the predicate does not match. */
function run(ctx: Ctx, p: Predicate, path: string): string[] | null {
  if ('all' in p) {
    const acc: string[] = [];
    for (const [i, child] of p.all.entries()) {
      const r = run(ctx, child, `${path}.all[${i}]`);
      if (r === null) return null;
      acc.push(...r);
    }
    return acc;
  }
  if ('any' in p) {
    for (const [i, child] of p.any.entries()) {
      const r = run(ctx, child, `${path}.any[${i}]`);
      if (r !== null) return r;
    }
    return null;
  }
  if ('not' in p) {
    return run(ctx, p.not, `${path}.not`) === null ? [`${path}.not`] : null;
  }
  const name = Object.keys(p).find((k) => k !== 'flags') ?? 'unknown';
  return leaf(ctx, p) ? [`${path}.${name}`] : null;
}

function fieldTooLarge(call: NormalizedToolCall): boolean {
  if (call.content.length > MAX_FIELD_BYTES) return true;
  if ((call.command?.length ?? 0) > MAX_FIELD_BYTES) return true;
  if (call.otherStrings.some((s) => s.length > MAX_FIELD_BYTES)) return true;
  return call.paths.some((s) => s.length > MAX_FIELD_BYTES);
}

const LIMIT_DECISION: Decision = {
  action: 'block',
  ruleId: 'HXP-LIMIT',
  reason: 'a scanned field exceeds the 1 MiB cap',
};

function applies(rule: WardRule, call: NormalizedToolCall): boolean {
  return rule.enabled !== false && rule.appliesTo.includes(call.kind);
}

function sortedRules(set: CompiledRuleSet): WardRule[] {
  return [...set.rules].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** Pure, deterministic. First matching rule in ascending id order blocks. */
export function evaluate(call: NormalizedToolCall, rules: CompiledRuleSet): Decision {
  if (fieldTooLarge(call)) return { ...LIMIT_DECISION };
  const ctx = buildCtx(call);
  for (const rule of sortedRules(rules)) {
    if (!applies(rule, call)) continue;
    if (run(ctx, rule.when, 'when') !== null) {
      return { action: 'block', ruleId: rule.id, reason: rule.reason };
    }
  }
  return { action: 'allow', ruleId: null, reason: '' };
}

/** Every rule's match result and the leaf predicates that matched. */
export function explain(call: NormalizedToolCall, rules: CompiledRuleSet): RuleExplain[] {
  const ctx = buildCtx(call);
  return sortedRules(rules).map((rule) => {
    if (!applies(rule, call)) return { ruleId: rule.id, matched: false, matchedPath: [] };
    const r = run(ctx, rule.when, 'when');
    return { ruleId: rule.id, matched: r !== null, matchedPath: r ?? [] };
  });
}
