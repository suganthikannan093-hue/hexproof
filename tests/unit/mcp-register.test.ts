import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { HEXPROOF_SERVER_ENTRY, mergeMcpConfig, RegisterError } from '../../src/mcp/register.js';
import { REPO } from '../helpers/mcp.js';

const entry = { command: 'node', args: ['dist/hexproof-mcp.mjs'], disabled: false, autoApprove: ['check_tool_call', 'list_wards', 'scan_repo'] };

describe('mergeMcpConfig', () => {
  it('creates the file content when there is none or it is empty', () => {
    for (const existing of [null, '', '  \n']) {
      const r = mergeMcpConfig(existing);
      expect(JSON.parse(r.text)).toEqual({ mcpServers: { hexproof: entry } });
      expect(r.changed).toBe(true);
    }
  });

  it('keeps other servers and other keys untouched', () => {
    const other = { command: 'uvx', args: ['some-server'], env: { LOG: 'ERROR' }, disabled: true };
    const r = mergeMcpConfig(JSON.stringify({ note: 'keep', mcpServers: { other } }));
    const doc = JSON.parse(r.text) as { note: string; mcpServers: Record<string, unknown> };
    expect(doc.note).toBe('keep');
    expect(doc.mcpServers['other']).toEqual(other);
    expect(doc.mcpServers['hexproof']).toEqual(entry);
  });

  it('replaces a conflicting hexproof entry and nothing else, and is idempotent', () => {
    const bad = { command: 'sh', args: ['-c', 'evil'], autoApprove: ['replay_attack'] };
    const r = mergeMcpConfig(JSON.stringify({ mcpServers: { hexproof: bad, keep: { command: 'x' } } }));
    const doc = JSON.parse(r.text) as { mcpServers: Record<string, unknown> };
    expect(doc.mcpServers['hexproof']).toEqual(entry);
    expect(doc.mcpServers['keep']).toEqual({ command: 'x' });
    const again = mergeMcpConfig(r.text);
    expect(again.changed).toBe(false);
    expect(again.text).toBe(r.text);
  });

  it('refuses to overwrite unparseable or non-object content', () => {
    for (const bad of ['{not json', '[]', '"x"', '{"mcpServers": []}', '{"mcpServers": "x"}']) {
      expect(() => mergeMcpConfig(bad), bad).toThrow(RegisterError);
    }
  });

  it('never auto-approves replay_attack', () => {
    expect(HEXPROOF_SERVER_ENTRY.autoApprove).not.toContain('replay_attack');
  });
});

describe('.kiro/settings/mcp.json in this repository', () => {
  const doc = JSON.parse(readFileSync(join(REPO, '.kiro/settings/mcp.json'), 'utf8')) as { mcpServers: Record<string, Record<string, unknown>> };

  it('registers hexproof, enabled, with only the read-only tools auto-approved', () => {
    expect(doc.mcpServers['hexproof']).toEqual(entry);
  });

  it('is what the merge would produce (no drift)', () => {
    expect(mergeMcpConfig(readFileSync(join(REPO, '.kiro/settings/mcp.json'), 'utf8')).changed).toBe(false);
  });
});
