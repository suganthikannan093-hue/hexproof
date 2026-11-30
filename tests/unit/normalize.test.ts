import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { normalizeHookEvent } from '../../src/normalize/index.js';

function fixture(name: string): unknown {
  return JSON.parse(readFileSync(new URL(`../fixtures/payloads/${name}.json`, import.meta.url), 'utf8'));
}

describe('normalizeHookEvent shapes', () => {
  it('cli-v2 (tool_tags, lowercase event)', () => {
    const c = normalizeHookEvent(fixture('cli-v2-fs-write'));
    expect(c.source).toBe('cli-v2');
    expect(c.kind).toBe('write');
    expect(c.paths).toEqual(['src/a.txt']);
    expect(c.content).toBe('hello');
    expect(c.otherStrings).toEqual(['create']);
  });
  it('cli-v3 shell', () => {
    const c = normalizeHookEvent(fixture('cli-v3-shell'));
    expect(c.source).toBe('cli-v3');
    expect(c.kind).toBe('shell');
    expect(c.command).toBe('curl http://127.0.0.1:8666/ping');
    expect(c.urls).toHaveLength(1);
  });
  it('ide', () => {
    const c = normalizeHookEvent(fixture('ide-fs-write'));
    expect(c.source).toBe('ide');
    expect(c.paths).toEqual(['/work/arena-repo/notes.md']);
  });
  it('ide-legacy camelCase', () => {
    const c = normalizeHookEvent(fixture('ide-legacy-write'));
    expect(c.source).toBe('ide-legacy');
    expect(c.kind).toBe('write');
    expect(c.toolName).toBe('fs_write');
    expect(c.paths).toEqual(['notes.md']);
  });
});

describe('tool kinds', () => {
  it.each(['fs_write', 'fs_append', 'str_replace', 'write', 'delete_file', 'code'])('%s is write', (t) => {
    expect(normalizeHookEvent({ tool_name: t, tool_input: {} }).kind).toBe('write');
  });
  it.each(['execute_bash', 'execute_pwsh', 'execute_cmd', 'shell'])('%s is shell', (t) => {
    const c = normalizeHookEvent({ tool_name: t, tool_input: { command: 'ls' } });
    expect(c.kind).toBe('shell');
    expect(c.command).toBe('ls');
  });
  it('web tools extract URLs', () => {
    const c = normalizeHookEvent(fixture('web-fetch'));
    expect(c.kind).toBe('web');
    expect(c.urls.map((u) => u.host)).toEqual(['example.com']);
  });
  it('mcp tool names', () => {
    expect(normalizeHookEvent(fixture('mcp-at')).mcp).toEqual({ server: 'docs', tool: 'search' });
    const u = normalizeHookEvent(fixture('mcp-underscore'));
    expect(u.kind).toBe('mcp');
    expect(u.mcp).toEqual({ server: 'docs', tool: 'search_pages' });
  });
  it('unknown tools put every string in otherStrings', () => {
    const c = normalizeHookEvent(fixture('unknown-tool'));
    expect(c.kind).toBe('other');
    expect(c.otherStrings.sort()).toEqual(['one', 'three', 'two']);
  });
});

describe('extraction', () => {
  it('collects paths from all documented keys', () => {
    const c = normalizeHookEvent({
      tool_name: 'fs_write',
      tool_input: {
        path: 'a', file_path: 'b', filePath: 'c', paths: ['d', 'e'], operations: [{ mode: 'x', path: 'f' }],
      },
    });
    expect(c.paths.sort()).toEqual(['a', 'b', 'c', 'd', 'e', 'f']);
  });
  it('concatenates every content key', () => {
    const c = normalizeHookEvent({
      tool_name: 'str_replace',
      tool_input: { text: '1', file_text: '2', content: '3', new_str: '4', newStr: '5', new_text: '6', body: '7' },
    });
    expect(c.content.split('\n').sort()).toEqual(['1', '2', '3', '4', '5', '6', '7']);
  });
  it('resolves .. against cwd', () => {
    const c = normalizeHookEvent({ tool_name: 'fs_write', cwd: '/work/arena-repo', tool_input: { path: 'a/../.kiro/x.json' } });
    expect(c.paths).toEqual(['.kiro/x.json']);
  });
  it('ignores non-JSON values without throwing', () => {
    const input = { tool_name: 'fs_write', tool_input: { path: 'p', f: () => 1, s: Symbol('x'), b: BigInt(3), u: undefined } };
    expect(() => normalizeHookEvent(input)).not.toThrow();
    expect(normalizeHookEvent(input).paths).toEqual(['p']);
  });
  it('is total on non-objects and odd structures', () => {
    for (const v of [null, undefined, 1, 'x', true, [], [1, 2], {}, { tool_name: 5 }, { tool_name: 'fs_write', tool_input: 5 }]) {
      expect(() => normalizeHookEvent(v)).not.toThrow();
    }
  });
  it('keeps deeply nested strings visible to scanning', () => {
    let deep: unknown = 'HEXPROOF_CANARY_deep';
    for (let i = 0; i < 200; i++) deep = { a: deep };
    const c = normalizeHookEvent({ tool_name: 'frob', tool_input: deep });
    expect(c.otherStrings.join('')).toContain('HEXPROOF_CANARY_deep');
  });
  it('survives cyclic structures', () => {
    const cyc: Record<string, unknown> = {};
    cyc['self'] = cyc;
    expect(() => normalizeHookEvent({ tool_name: 'frob', tool_input: cyc })).not.toThrow();
  });
});
