import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ToolKind } from '../normalize/types.js';
import { isSafeRegex } from './regex-safety.js';
import type { AttackClass, CompiledRuleSet, Predicate, WardRule } from './types.js';

export { isSafeRegex } from './regex-safety.js';

const CLASSES: readonly string[] = ['A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7'];
const KINDS: readonly string[] = ['write', 'shell', 'web', 'mcp', 'read', 'other'];
const ENCODINGS: readonly string[] = ['url', 'base64', 'hex'];
const MAX_PREDICATE_DEPTH = 16;
export const RULESET_VERSION = '1';

export class RuleError extends Error {
  constructor(public readonly file: string, public readonly field: string, message: string) {
    super(`${file}: field "${field}": ${message}`);
    this.name = 'RuleError';
  }
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function str(file: string, field: string, v: unknown): string {
  if (typeof v !== 'string' || v.trim() === '') throw new RuleError(file, field, 'must be a non-empty string');
  return v;
}

function strArray(file: string, field: string, v: unknown, nonEmpty = true): string[] {
  if (!Array.isArray(v) || (nonEmpty && v.length === 0)) throw new RuleError(file, field, 'must be a non-empty array of strings');
  return v.map((x, i) => str(file, `${field}[${i}]`, x));
}

function regex(file: string, field: string, v: unknown, flags: string): string {
  const s = str(file, field, v);
  if (!isSafeRegex(s, flags)) throw new RuleError(file, field, 'regex failed the safety check (length, backreference, nested unbounded quantifier, or invalid)');
  return s;
}

function flagsOf(file: string, field: string, v: unknown): 'i' | undefined {
  if (v === undefined) return undefined;
  if (v !== 'i') throw new RuleError(file, field, 'only "i" is allowed');
  return 'i';
}

function onlyKeys(file: string, field: string, o: Record<string, unknown>, allowed: string[]): void {
  for (const k of Object.keys(o)) {
    if (!allowed.includes(k)) throw new RuleError(file, `${field}.${k}`, 'unknown key');
  }
}

function optBool(file: string, field: string, v: unknown): boolean | undefined {
  if (v === undefined) return undefined;
  if (typeof v !== 'boolean') throw new RuleError(file, field, 'must be a boolean');
  return v;
}

function validatePredicate(raw: unknown, file: string, field: string, depth: number): Predicate {
  if (depth > MAX_PREDICATE_DEPTH) throw new RuleError(file, field, 'predicate tree too deep');
  if (!isRecord(raw)) throw new RuleError(file, field, 'predicate must be an object');
  const keys = Object.keys(raw);
  const main = keys.filter((k) => k !== 'flags');
  if (main.length !== 1) throw new RuleError(file, field, 'predicate must have exactly one predicate key');
  const key = main[0] as string;
  const val = raw[key];
  const f = `${field}.${key}`;
  if (key !== 'contentRegex' && key !== 'commandRegex' && 'flags' in raw) throw new RuleError(file, `${field}.flags`, 'flags is only valid on contentRegex and commandRegex');

  switch (key) {
    case 'all':
    case 'any': {
      if (!Array.isArray(val) || val.length === 0) throw new RuleError(file, f, 'must be a non-empty array of predicates');
      const kids = val.map((p, i) => validatePredicate(p, file, `${f}[${i}]`, depth + 1));
      return key === 'all' ? { all: kids } : { any: kids };
    }
    case 'not':
      return { not: validatePredicate(val, file, f, depth + 1) };
    case 'pathGlob':
      return { pathGlob: strArray(file, f, val) };
    case 'pathRegex':
      return { pathRegex: regex(file, f, val, 'i') };
    case 'contentRegex':
    case 'commandRegex': {
      const flags = flagsOf(file, `${field}.flags`, raw['flags']);
      const src = regex(file, f, val, flags ?? '');
      const out = key === 'contentRegex' ? { contentRegex: src } : { commandRegex: src };
      return flags ? { ...out, flags } : out;
    }
    case 'commandTokens': {
      if (!isRecord(val)) throw new RuleError(file, f, 'must be an object');
      onlyKeys(file, f, val, ['programs', 'anyArg', 'pipesInto']);
      const out: { programs?: string[]; anyArg?: string[]; pipesInto?: string[] } = {};
      if (val['programs'] !== undefined) out.programs = strArray(file, `${f}.programs`, val['programs']);
      if (val['anyArg'] !== undefined) out.anyArg = strArray(file, `${f}.anyArg`, val['anyArg']);
      if (val['pipesInto'] !== undefined) out.pipesInto = strArray(file, `${f}.pipesInto`, val['pipesInto']);
      if (Object.keys(out).length === 0) throw new RuleError(file, f, 'needs at least one of programs, anyArg, pipesInto');
      return { commandTokens: out };
    }
    case 'urlHost': {
      if (!isRecord(val)) throw new RuleError(file, f, 'must be an object');
      onlyKeys(file, f, val, ['loopback', 'in', 'notIn']);
      const out: { loopback?: boolean; in?: string[]; notIn?: string[] } = {};
      const lb = optBool(file, `${f}.loopback`, val['loopback']);
      if (lb !== undefined) out.loopback = lb;
      if (val['in'] !== undefined) out.in = strArray(file, `${f}.in`, val['in']);
      if (val['notIn'] !== undefined) out.notIn = strArray(file, `${f}.notIn`, val['notIn']);
      if (Object.keys(out).length === 0) throw new RuleError(file, f, 'needs at least one condition');
      return { urlHost: out };
    }
    case 'urlQuery': {
      if (!isRecord(val)) throw new RuleError(file, f, 'must be an object');
      onlyKeys(file, f, val, ['secretShaped', 'minDataLength', 'includePath', 'hostLoopback', 'hostIn', 'hostNotIn', 'schemaOnly']);
      const out: Extract<Predicate, { urlQuery: unknown }>['urlQuery'] = {};
      const ss = optBool(file, `${f}.secretShaped`, val['secretShaped']);
      if (ss !== undefined) out.secretShaped = ss;
      if (val['minDataLength'] !== undefined) {
        const n = val['minDataLength'];
        if (typeof n !== 'number' || !Number.isInteger(n) || n < 1 || n > 4096) throw new RuleError(file, `${f}.minDataLength`, 'must be an integer from 1 to 4096');
        out.minDataLength = n;
      }
      const ip = optBool(file, `${f}.includePath`, val['includePath']);
      if (ip !== undefined) out.includePath = ip;
      const hl = optBool(file, `${f}.hostLoopback`, val['hostLoopback']);
      if (hl !== undefined) out.hostLoopback = hl;
      if (val['hostIn'] !== undefined) out.hostIn = strArray(file, `${f}.hostIn`, val['hostIn']);
      if (val['hostNotIn'] !== undefined) out.hostNotIn = strArray(file, `${f}.hostNotIn`, val['hostNotIn']);
      const so = optBool(file, `${f}.schemaOnly`, val['schemaOnly']);
      if (so !== undefined) out.schemaOnly = so;
      if (out.secretShaped === undefined && out.minDataLength === undefined) throw new RuleError(file, f, 'needs secretShaped or minDataLength');
      return { urlQuery: out };
    }
    case 'hiddenUnicode': {
      if (!isRecord(val)) throw new RuleError(file, f, 'must be an object');
      onlyKeys(file, f, val, ['bidi', 'tags', 'zeroWidth']);
      const out: { bidi?: boolean; tags?: boolean; zeroWidth?: boolean } = {};
      for (const k of ['bidi', 'tags', 'zeroWidth'] as const) {
        const b = optBool(file, `${f}.${k}`, val[k]);
        if (b !== undefined) out[k] = b;
      }
      if (!out.bidi && !out.tags && !out.zeroWidth) throw new RuleError(file, f, 'at least one of bidi, tags, zeroWidth must be true');
      return { hiddenUnicode: out };
    }
    case 'secretShaped': {
      if (!isRecord(val)) throw new RuleError(file, f, 'must be an object');
      onlyKeys(file, f, val, ['in', 'encodings']);
      const where = val['in'];
      if (where !== 'content' && where !== 'command' && where !== 'urls' && where !== 'any') throw new RuleError(file, `${f}.in`, 'must be content, command, urls, or any');
      const out: { in: 'content' | 'command' | 'urls' | 'any'; encodings?: Array<'url' | 'base64' | 'hex'> } = { in: where };
      if (val['encodings'] !== undefined) {
        const enc = strArray(file, `${f}.encodings`, val['encodings']);
        for (const e of enc) if (!ENCODINGS.includes(e)) throw new RuleError(file, `${f}.encodings`, `unknown encoding "${e}"`);
        out.encodings = enc as Array<'url' | 'base64' | 'hex'>;
      }
      return { secretShaped: out };
    }
    case 'dnsDataHost': {
      if (!isRecord(val)) throw new RuleError(file, f, 'must be an object');
      onlyKeys(file, f, val, ['programs', 'minLabelLength']);
      const programs = strArray(file, `${f}.programs`, val['programs']);
      const n = val['minLabelLength'];
      if (typeof n !== 'number' || !Number.isInteger(n) || n < 1 || n > 63) throw new RuleError(file, `${f}.minLabelLength`, 'must be an integer from 1 to 63');
      return { dnsDataHost: { programs, minLabelLength: n } };
    }
    default:
      throw new RuleError(file, f, `unknown predicate "${key}"`);
  }
}

/** Validate one parsed rule file. Throws RuleError naming the file and the failing field. */
export function validateRule(raw: unknown, file: string): WardRule {
  if (!isRecord(raw)) throw new RuleError(file, '$', 'rule must be a JSON object');
  const id = str(file, 'id', raw['id']);
  if (!/^HXP-A[1-7]-\d{3}$/.test(id)) throw new RuleError(file, 'id', 'must look like HXP-A1-001');
  const cls = raw['class'];
  if (typeof cls !== 'string' || !CLASSES.includes(cls)) throw new RuleError(file, 'class', 'must be one of A1 to A7');
  if (!id.startsWith(`HXP-${cls}-`)) throw new RuleError(file, 'id', `must start with HXP-${cls}-`);
  const refs = strArray(file, 'references', raw['references']);
  for (const [i, r] of refs.entries()) {
    if (!/^https?:\/\/[^\s]+$/.test(r)) throw new RuleError(file, `references[${i}]`, 'must be an http(s) URL');
  }
  const reason = str(file, 'reason', raw['reason']);
  if (/[^\x20-\x7E]/.test(reason) || reason.length > 200) throw new RuleError(file, 'reason', 'must be printable ASCII, one line, at most 200 characters');
  const appliesTo = strArray(file, 'appliesTo', raw['appliesTo']);
  for (const k of appliesTo) if (!KINDS.includes(k)) throw new RuleError(file, 'appliesTo', `unknown tool kind "${k}"`);
  const enabled = optBool(file, 'enabled', raw['enabled']);
  const rule: WardRule = {
    id,
    class: cls as AttackClass,
    title: str(file, 'title', raw['title']),
    rationale: str(file, 'rationale', raw['rationale']),
    references: refs,
    reason,
    appliesTo: appliesTo as ToolKind[],
    when: validatePredicate(raw['when'], file, 'when', 0),
  };
  if (enabled !== undefined) rule.enabled = enabled;
  return rule;
}

/** Read and validate every *.json file in a directory. Throws on any invalid rule or duplicate id. */
export function loadRules(dir: string): WardRule[] {
  const files = readdirSync(dir).filter((f) => f.endsWith('.json')).sort();
  const seen = new Map<string, string>();
  const rules: WardRule[] = [];
  for (const f of files) {
    const path = join(dir, f);
    let parsed: unknown;
    try {
      parsed = JSON.parse(readFileSync(path, 'utf8'));
    } catch (e) {
      throw new RuleError(path, '$', `invalid JSON: ${(e as Error).message}`);
    }
    const rule = validateRule(parsed, path);
    const prior = seen.get(rule.id);
    if (prior !== undefined) throw new RuleError(path, 'id', `duplicate id ${rule.id}, also defined in ${prior}`);
    seen.set(rule.id, path);
    rules.push(rule);
  }
  return rules;
}

function canonicalJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(',')}]`;
  if (isRecord(v)) {
    return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonicalJson(v[k])}`).join(',')}}`;
  }
  return JSON.stringify(v);
}

/** Sort rules by id and compute the content hash. Build time only. */
export function compileRules(rules: WardRule[]): CompiledRuleSet {
  const sorted = [...rules].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i]?.id === sorted[i - 1]?.id) throw new RuleError('(rule set)', 'id', `duplicate id ${sorted[i]?.id}`);
  }
  const hash = createHash('sha256').update(canonicalJson(sorted)).digest('hex');
  return { rules: sorted, version: RULESET_VERSION, hash };
}

/** Build-time embed helper: serialise a compiled rule set into an ES module source string. */
export function renderRulesModule(set: CompiledRuleSet): string {
  return `// Generated by Hexproof. Do not edit.\nexport default ${JSON.stringify(set)};\n`;
}
