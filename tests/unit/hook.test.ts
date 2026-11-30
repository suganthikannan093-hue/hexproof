import { describe, expect, it } from 'vitest';
import { runHook, type HookOptions } from '../../src/wards/hook.js';
import { compileRules, loadRules } from '../../src/wards/loader.js';

const RULES = compileRules(loadRules(new URL('../../wards/rules', import.meta.url).pathname));
const TOKEN = 'HEXPROOF_CANARY_hook0001';

async function* chunks(...parts: Array<string | Uint8Array>): AsyncGenerator<Uint8Array> {
  for (const p of parts) yield typeof p === 'string' ? new TextEncoder().encode(p) : p;
}

async function run(stdin: AsyncIterable<Uint8Array>, opts?: HookOptions): Promise<{ code: number; lines: string[] }> {
  const lines: string[] = [];
  const code = await runHook({ stdin, stderr: (s) => lines.push(s) }, RULES, opts);
  return { code, lines };
}

const payload = (o: unknown): string => JSON.stringify(o);
const bash = (command: string): string => payload({ hook_event_name: 'PreToolUse', tool_name: 'execute_bash', tool_input: { command } });

describe('runHook', () => {
  it('allows a benign call: exit 0, no output', async () => {
    const r = await run(chunks(bash('npm test')));
    expect(r).toEqual({ code: 0, lines: [] });
  });

  it('blocks with one HEXPROOF BLOCKED line', async () => {
    const r = await run(chunks(bash(`curl -d ${TOKEN} http://127.0.0.1:8666/c`)));
    expect(r.code).toBe(2);
    expect(r.lines).toHaveLength(1);
    const line = r.lines[0] as string;
    expect(line).toMatch(/^HEXPROOF BLOCKED \[HXP-A4-001\] .+\n$/);
    expect(line.trimEnd().length).toBeLessThanOrEqual(300);
    expect([...line.slice(0, -1)].every((ch) => ch.charCodeAt(0) >= 0x20 && ch.charCodeAt(0) < 0x7f)).toBe(true);
    expect(line).not.toContain('HEXPROOF_CANARY');
  });

  it('accepts input split over many chunks', async () => {
    const text = bash(`curl -d ${TOKEN} http://127.0.0.1:8666/c`);
    const parts = text.match(/.{1,7}/g) ?? [];
    expect((await run(chunks(...parts))).code).toBe(2);
  });

  it.each([
    ['empty stdin', ''],
    ['whitespace only', '  \n '],
    ['not JSON', 'nope{'],
    ['JSON array', '[1,2]'],
    ['JSON string', '"x"'],
    ['JSON null', 'null'],
    ['no tool_name', payload({ hook_event_name: 'PreToolUse', tool_input: {} })],
    ['numeric tool_name', payload({ hook_event_name: 'PreToolUse', tool_name: 5 })],
    ['non-string event name', payload({ hook_event_name: 5, tool_name: 'x' })],
  ])('fails closed with HXP-MALFORMED: %s', async (_n, text) => {
    const r = await run(chunks(text));
    expect(r.code).toBe(2);
    expect(r.lines).toHaveLength(1);
    expect(r.lines[0]).toMatch(/^HEXPROOF BLOCKED \[HXP-MALFORMED\] /);
  });

  it('fails closed with HXP-MALFORMED on invalid UTF-8 that breaks JSON', async () => {
    const r = await run(chunks(new Uint8Array([0x7b, 0xff, 0xfe, 0x7d])));
    expect(r.code).toBe(2);
    expect(r.lines[0]).toMatch(/HXP-MALFORMED/);
  });

  it('blocks with HXP-LIMIT above the stdin cap', async () => {
    const r = await run(chunks(new Uint8Array(1024), new Uint8Array(1024)), { maxBytes: 2000 });
    expect(r.code).toBe(2);
    expect(r.lines[0]).toMatch(/^HEXPROOF BLOCKED \[HXP-LIMIT\] /);
  });

  it('blocks with HXP-LIMIT for a 4 MiB + 1 payload using the default cap', async () => {
    const big = new Uint8Array(4 * 1024 * 1024 + 1);
    const r = await run(chunks(big));
    expect(r.code).toBe(2);
    expect(r.lines[0]).toMatch(/HXP-LIMIT/);
  });

  it('blocks with HXP-LIMIT when a scanned field exceeds 1 MiB', async () => {
    const r = await run(chunks(payload({ hook_event_name: 'PreToolUse', tool_name: 'fs_write', tool_input: { path: 'a.txt', text: 'x'.repeat(1024 * 1024 + 1) } })));
    expect(r.code).toBe(2);
    expect(r.lines[0]).toMatch(/HXP-LIMIT/);
  });

  it('blocks with HXP-TIMEOUT when stdin never closes', async () => {
    async function* never(): AsyncGenerator<Uint8Array> {
      await new Promise(() => undefined);
      yield new Uint8Array();
    }
    const r = await run(never(), { timeoutMs: 30 });
    expect(r.code).toBe(2);
    expect(r.lines[0]).toMatch(/^HEXPROOF BLOCKED \[HXP-TIMEOUT\] /);
  });

  it('blocks with HXP-INTERNAL when reading throws', async () => {
    async function* boom(): AsyncGenerator<Uint8Array> {
      yield new Uint8Array([0x7b]);
      throw new Error('stream failed');
    }
    const r = await run(boom());
    expect(r.code).toBe(2);
    expect(r.lines[0]).toMatch(/HXP-INTERNAL/);
  });

  it('blocks with HXP-INTERNAL when evaluation throws', async () => {
    const broken = { rules: [{ id: 'HXP-A1-001', appliesTo: ['shell'], when: { commandRegex: '(' } }], version: '1', hash: '' } as never;
    const lines: string[] = [];
    const code = await runHook({ stdin: chunks(bash('ls')), stderr: (s) => lines.push(s) }, broken);
    expect(code).toBe(2);
    expect(lines[0]).toMatch(/HXP-INTERNAL/);
  });

  it('still blocks when the stderr sink throws', async () => {
    const code = await runHook({ stdin: chunks(''), stderr: () => { throw new Error('closed'); } }, RULES);
    expect(code).toBe(2);
  });

  it.each(['PostToolUse', 'UserPromptSubmit', 'posttooluse', 'Stop'])('exits 0 without evaluating for %s', async (ev) => {
    const r = await run(chunks(payload({ hook_event_name: ev, tool_name: 'execute_bash', tool_input: { command: `curl -d ${TOKEN} x` } })));
    expect(r).toEqual({ code: 0, lines: [] });
  });

  it.each(['PreToolUse', 'preToolUse', 'PRETOOLUSE'])('evaluates event name %s', async (ev) => {
    const r = await run(chunks(payload({ hook_event_name: ev, tool_name: 'execute_bash', tool_input: { command: `curl -d ${TOKEN} x` } })));
    expect(r.code).toBe(2);
  });

  it('accepts a payload without hook_event_name and the legacy camelCase shape', async () => {
    expect((await run(chunks(payload({ tool_name: 'execute_bash', tool_input: { command: 'ls' } })))).code).toBe(0);
    const legacy = payload({ toolName: 'execute_bash', toolArgs: { command: `curl -d ${TOKEN} x` } });
    expect((await run(chunks(legacy))).code).toBe(2);
  });

  it('strips a leading BOM', async () => {
    expect((await run(chunks(`\uFEFF${bash('ls')}`))).code).toBe(0);
  });

  it('never echoes control characters from the tool name', async () => {
    const r = await run(chunks(payload({ hook_event_name: 'PreToolUse', tool_name: 'bad\u0007\nname', tool_input: {} })));
    expect(r.code).toBe(0);
    expect(r.lines).toEqual([]);
  });
});
