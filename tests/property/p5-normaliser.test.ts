import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { normalizeHookEvent } from '../../src/normalize/index.js';
import type { NormalizedToolCall, ToolKind } from '../../src/normalize/types.js';
import { deepJson, junkJson, longString, mistypedPayload, wildString } from './arbitraries/junk.js';
import { assertProperty } from './harness.js';

const KINDS: readonly ToolKind[] = ['write', 'shell', 'web', 'mcp', 'read', 'other'];
const isStrings = (v: unknown): boolean => Array.isArray(v) && v.every((x) => typeof x === 'string');

/** Throws unless the value is a well-typed NormalizedToolCall (7.3). */
export function expectWellTyped(call: NormalizedToolCall): void {
  const fail = (what: string): never => {
    throw new Error(`normaliser output is not well-typed: ${what}`);
  };
  if (!KINDS.includes(call.kind)) fail(`kind ${String(call.kind)}`);
  if (typeof call.toolName !== 'string') fail('toolName');
  if (typeof call.content !== 'string') fail('content');
  if (!(call.command === null || typeof call.command === 'string')) fail('command');
  if (!isStrings(call.paths)) fail('paths');
  if (!isStrings(call.otherStrings)) fail('otherStrings');
  if (!Array.isArray(call.urls)) fail('urls');
  for (const u of call.urls) {
    if (typeof u.raw !== 'string' || typeof u.host !== 'string' || typeof u.path !== 'string' || typeof u.query !== 'string' || typeof u.loopback !== 'boolean') fail('url entry');
  }
  if (!(call.mcp === null || (typeof call.mcp.server === 'string' && typeof call.mcp.tool === 'string'))) fail('mcp');
}

describe('P5: normaliser totality', () => {
  it('never throws and returns well-typed output for JSON-like values (7.1, 7.3)', async () => {
    await assertProperty('P5 junkJson', 'inproc', fc.property(junkJson, (v) => {
      expectWellTyped(normalizeHookEvent(v));
    }));
  });

  it('never throws on hook payloads with wrong-typed fields (7.2, 7.3)', async () => {
    await assertProperty('P5 mistyped', 'inproc', fc.property(mistypedPayload, (v) => {
      expectWellTyped(normalizeHookEvent(v));
    }));
  });

  it('handles nesting to depth 50 inside tool_input (7.4)', async () => {
    await assertProperty('P5 deep', 'inproc', fc.property(deepJson, fc.constantFrom('fs_write', 'execute_bash', 'web_fetch', 'mcp_a_b'), (v, tool) => {
      expectWellTyped(normalizeHookEvent({ hook_event_name: 'PreToolUse', tool_name: tool, tool_input: v }));
    }));
  });

  it('handles strings up to 100000 characters with lone surrogates (7.4)', async () => {
    await assertProperty('P5 long', 'inproc', fc.property(longString, fc.constantFrom('path', 'text', 'command', 'url', 'other'), (s, key) => {
      expectWellTyped(normalizeHookEvent({ hook_event_name: 'PreToolUse', tool_name: key === 'command' ? 'execute_bash' : 'fs_write', tool_input: { [key]: s } }));
    }), { numRuns: 30 });
  });

  it('handles lone surrogates in every string position (7.4)', async () => {
    await assertProperty('P5 surrogates', 'inproc', fc.property(wildString(40), wildString(40), (a, b) => {
      expectWellTyped(normalizeHookEvent({ tool_name: a, tool_input: { path: b, text: a, command: b, url: a, [b]: a } }));
    }));
  });

  it('returns the empty call for non-objects', () => {
    for (const v of [null, undefined, 1, 'x', true, [], [1, 2]]) expect(normalizeHookEvent(v).kind).toBe('other');
  });
});
