import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { compileRules, isSafeRegex, loadRules, renderRulesModule, validateRule } from '../../src/wards/loader.js';

const dirs: string[] = [];
afterEach(() => {
  while (dirs.length) rmSync(dirs.pop() as string, { recursive: true, force: true });
});

function tmp(files: Record<string, unknown>): string {
  const d = mkdtempSync(join(tmpdir(), 'hxp-loader-'));
  dirs.push(d);
  for (const [name, body] of Object.entries(files)) {
    writeFileSync(join(d, name), typeof body === 'string' ? body : JSON.stringify(body));
  }
  return d;
}

function rule(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'HXP-A1-001',
    class: 'A1',
    title: 't',
    rationale: 'r',
    references: ['https://example.com/ref'],
    reason: 'because',
    appliesTo: ['write'],
    when: { pathGlob: ['**/x.json'] },
    ...over,
  };
}

describe('validateRule', () => {
  it('accepts a valid rule', () => {
    expect(validateRule(rule(), 'f.json').id).toBe('HXP-A1-001');
  });
  it.each([
    ['id', { id: 'nope' }],
    ['class', { class: 'A9' }],
    ['references', { references: [] }],
    ['references[0]', { references: ['ftp://x'] }],
    ['reason', { reason: '' }],
    ['reason', { reason: 'multi\nline' }],
    ['appliesTo', { appliesTo: ['bogus'] }],
    ['when', { when: {} }],
    ['when', { when: { pathGlob: [] } }],
    ['when.nope', { when: { nope: 1 } }],
    ['when.contentRegex', { when: { contentRegex: '(a+)+' } }],
    ['when.secretShaped.in', { when: { secretShaped: { in: 'bogus' } } }],
    ['when.dnsDataHost.minLabelLength', { when: { dnsDataHost: { programs: ['ping'], minLabelLength: 0 } } }],
    ['title', { title: undefined }],
  ])('rejects bad %s with file and field in the message', (field, over) => {
    let err: Error | null = null;
    try {
      validateRule(rule(over), 'bad.json');
    } catch (e) {
      err = e as Error;
    }
    expect(err).not.toBeNull();
    expect(err?.message).toContain('bad.json');
    expect(err?.message).toContain(`"${field}`);
  });
  it('rejects id and class mismatch', () => {
    expect(() => validateRule(rule({ id: 'HXP-A2-001' }), 'f.json')).toThrow(/HXP-A1-/);
  });
  it('accepts every predicate type and combinator', () => {
    const when = {
      all: [
        { any: [{ pathGlob: ['a'] }, { pathRegex: 'a$' }] },
        { not: { contentRegex: 'x', flags: 'i' } },
        { commandRegex: 'curl' },
        { commandTokens: { programs: ['curl'], anyArg: ['@'], pipesInto: ['sh'] } },
        { urlHost: { loopback: false, notIn: ['example.com'] } },
        { urlQuery: { secretShaped: true, minDataLength: 24, schemaOnly: true } },
        { hiddenUnicode: { bidi: true } },
        { secretShaped: { in: 'any', encodings: ['url', 'base64', 'hex'] } },
        { dnsDataHost: { programs: ['dig'], minLabelLength: 20 } },
      ],
    };
    expect(() => validateRule(rule({ when }), 'f.json')).not.toThrow();
  });
});

describe('loadRules', () => {
  it('loads and sorts', () => {
    const d = tmp({ 'b.json': rule({ id: 'HXP-A1-002' }), 'a.json': rule() });
    expect(loadRules(d).map((r) => r.id)).toEqual(['HXP-A1-001', 'HXP-A1-002']);
    expect(compileRules(loadRules(d).reverse()).rules.map((r) => r.id)).toEqual(['HXP-A1-001', 'HXP-A1-002']);
  });
  it('names both files for a duplicate id', () => {
    const d = tmp({ 'a.json': rule(), 'b.json': rule() });
    expect(() => loadRules(d)).toThrow(/b\.json.*duplicate id HXP-A1-001.*a\.json/);
  });
  it('names the file for invalid JSON and bad schema', () => {
    expect(() => loadRules(tmp({ 'x.json': '{nope' }))).toThrow(/x\.json/);
    expect(() => loadRules(tmp({ 'y.json': rule({ class: 'A8' }) }))).toThrow(/y\.json.*class/);
  });
  it('compile hash is stable and order independent', () => {
    const a = compileRules([rule() as never, rule({ id: 'HXP-A1-002' }) as never]);
    const b = compileRules([rule({ id: 'HXP-A1-002' }) as never, rule() as never]);
    expect(a.hash).toBe(b.hash);
    expect(a.hash).toMatch(/^[0-9a-f]{64}$/);
  });
  it('renders an embeddable module', () => {
    const src = renderRulesModule(compileRules([validateRule(rule(), 'f.json')]));
    expect(src.startsWith('// Generated')).toBe(true);
    expect(src).toContain('export default {"rules"');
  });
});

describe('isSafeRegex', () => {
  it.each(['a+b', '\\s*:\\s*', '(?:ab){1,3}', '[^"\\n]{0,200}', '(?:curl|wget)\\b', '(?:a|b)?c', '(?<=x)y', '(?:"[^"]{0,5}"\\s*,){0,4}'])('accepts %s', (s) => {
    expect(isSafeRegex(s)).toBe(true);
  });
  it.each([
    ['(a+)+', 'nested unbounded'],
    ['(a*)*', 'nested star'],
    ['(?:a|b)*', 'alternation under star'],
    ['(a+){2,}', 'nested bounded-below'],
    ['(a)\\1', 'backreference'],
    ['(?<n>a)\\k<n>', 'named backreference'],
    ['a'.repeat(513), 'too long'],
    ['a{1,5000}', 'huge bound'],
    ['(', 'invalid'],
    ['', 'empty'],
  ])('rejects %s (%s)', (s) => {
    expect(isSafeRegex(s)).toBe(false);
  });
});
