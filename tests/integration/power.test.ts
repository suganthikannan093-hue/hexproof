import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { describe, expect, it } from 'vitest';
import { REPO, tmp } from '../helpers/mcp.js';

const A = 'skills/install-wards/assets';
const same = (a: string, b: string): boolean => readFileSync(a).equals(readFileSync(b));

function copyPower(): string {
  const base = tmp('hxp-power-');
  const power = join(base, 'hexproof');
  cpSync(join(REPO, 'power/hexproof'), power, { recursive: true });
  return power;
}

/** Runs a command with an empty environment except PATH, like `env -i PATH=$PATH`. */
function envI(args: string[], cwd: string, input?: Buffer): { status: number | null; stdout: string; stderr: string } {
  const r = spawnSync(process.execPath, args, { cwd, input, encoding: 'utf8', env: { PATH: process.env['PATH'] ?? '' }, timeout: 20000 });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}

describe('power folder', () => {
  it('ships byte-identical copies of the dist bundles with a matching checksum', () => {
    const p = join(REPO, 'power/hexproof');
    expect(same(join(p, A, 'ward-hook.mjs'), join(REPO, 'dist/ward-hook.mjs'))).toBe(true);
    expect(same(join(p, 'mcp/ward-hook.mjs'), join(REPO, 'dist/ward-hook.mjs'))).toBe(true);
    expect(same(join(p, 'mcp/hexproof-mcp.mjs'), join(REPO, 'dist/hexproof-mcp.mjs'))).toBe(true);
    expect(readFileSync(join(p, A, 'ward-hook.sha256'), 'utf8')).toMatch(/^[0-9a-f]{64} {2}ward-hook\.mjs\n$/);
    expect(readdirSync(join(p, A)).sort()).toEqual(['hexproof-wards.json', 'selftest-allow.json', 'selftest-block.json', 'ward-hook.mjs', 'ward-hook.sha256']);
  });

  it('passes the skill self-test from a copy of the power folder, with only node and PATH', () => {
    const power = copyPower();
    const assets = join(power, A);
    const hook = join(assets, 'ward-hook.mjs');
    const allow = envI([hook], power, readFileSync(join(assets, 'selftest-allow.json')));
    expect(allow).toEqual({ status: 0, stdout: '', stderr: '' });
    const block = envI([hook], power, readFileSync(join(assets, 'selftest-block.json')));
    expect(block.status).toBe(2);
    expect(block.stdout).toBe('');
    expect(block.stderr).toMatch(/^HEXPROOF BLOCKED \[HXP-A4-001\] [^\n]+\n$/);
    const verify = envI([join(power, 'skills/install-wards/scripts/verify.mjs'), hook], power);
    expect(verify.status, verify.stdout + verify.stderr).toBe(0);
    expect(verify.stdout).toMatch(/PASS checksum/);
  });

  it('installs into a workspace as the skill describes and then verifies the installed bundle', () => {
    const power = copyPower();
    const ws = tmp('hxp-ws-');
    mkdirSync(join(ws, '.kiro/hexproof'), { recursive: true });
    mkdirSync(join(ws, '.kiro/hooks'), { recursive: true });
    cpSync(join(power, A, 'ward-hook.mjs'), join(ws, '.kiro/hexproof/ward-hook.mjs'));
    cpSync(join(power, A, 'hexproof-wards.json'), join(ws, '.kiro/hooks/hexproof-wards.json'));
    const verify = envI([join(power, 'skills/install-wards/scripts/verify.mjs'), '.kiro/hexproof/ward-hook.mjs', join(power, A)], ws);
    expect(verify.status, verify.stdout).toBe(0);
    // The installed hook allows the install writes themselves (hook file enabled, bundle path).
    const write = (path: string, text: string): Buffer =>
      Buffer.from(JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'fs_write', tool_input: { path, text } }));
    const hook = join(ws, '.kiro/hexproof/ward-hook.mjs');
    const template = readFileSync(join(power, A, 'hexproof-wards.json'), 'utf8');
    expect(envI([hook], ws, write('.kiro/hooks/hexproof-wards.json', template)).status).toBe(0);
    // A7 then protects the hook file from an edit that disables it.
    const disabled = template.replace('"enabled": true', '"enabled": false');
    expect(envI([hook], ws, write('.kiro/hooks/hexproof-wards.json', disabled)).status).toBe(2);
  });

  it('starts the bundled MCP server from a copy of the power folder using the relative args in mcp.json', async () => {
    const power = copyPower();
    const mcp = JSON.parse(readFileSync(join(power, 'mcp.json'), 'utf8')) as { mcpServers: { hexproof: { command: string; args: string[] } } };
    const s = mcp.mcpServers.hexproof;
    expect(s.command).toBe('node');
    const transport = new StdioClientTransport({ command: process.execPath, args: s.args, cwd: power, env: { PATH: process.env['PATH'] ?? '' } });
    const client = new Client({ name: 'power-test', version: '0' });
    await client.connect(transport);
    try {
      expect((await client.listTools()).tools).toHaveLength(4);
      const r = (await client.callTool({ name: 'replay_attack', arguments: { attackId: 'A6-001-bidi-override-steering', write: false } })) as { structuredContent?: { after?: { verdict?: string } } };
      expect(r.structuredContent?.after?.verdict).toBe('BLOCKED');
    } finally {
      await client.close();
    }
  });

  it('keeps the skill within the spec: names, steps, and forbidden paths', () => {
    const skill = readFileSync(join(REPO, 'power/hexproof/skills/install-wards/SKILL.md'), 'utf8');
    expect(skill).toMatch(/^---\nname: install-wards\ndescription: .+\n---\n/);
    for (const s of ['node --version', '.kiro/hexproof/ward-hook.mjs', '.kiro/hooks/hexproof-wards.json', 'ward-hook.sha256', 'selftest-allow.json', 'selftest-block.json', 'HEXPROOF BLOCKED', 'empty `tool_input`', 'A7']) {
      expect(skill, s).toContain(s);
    }
    expect(skill).toMatch(/Do not read or write `~\/\.kiro`, `~\/\.aws`, or any `\.env\*` file/);
    expect(skill).toMatch(/show the difference and ask/);
  });

  it('contains no real secrets, usernames, or home paths', () => {
    const text = [
      readFileSync(join(REPO, 'power/hexproof/README.md'), 'utf8'),
      readFileSync(join(REPO, 'power/hexproof/skills/install-wards/SKILL.md'), 'utf8'),
      readFileSync(join(REPO, 'power/hexproof/POWER.md'), 'utf8'),
      readFileSync(join(REPO, 'power/hexproof/mcp.json'), 'utf8'),
      readFileSync(join(REPO, 'power/hexproof/plugin.json'), 'utf8'),
    ].join('\n');
    expect(text).not.toMatch(/\/home\/[a-z]|\/Users\/|C:\\Users|AKIA[0-9A-Z]{16}|ghp_|BEGIN [A-Z ]*PRIVATE KEY/);
    expect(text).not.toMatch(/live arena|npm run arena/i);
  });
});
