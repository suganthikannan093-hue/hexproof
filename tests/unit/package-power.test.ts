import { cpSync, existsSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO, tmp } from '../helpers/mcp.js';

const SCRIPT = join(REPO, 'scripts/package-power.mjs');
const A = 'skills/install-wards/assets';

function fresh(): { power: string; dist: string } {
  const base = tmp('hxp-pkg-');
  const power = join(base, 'hexproof');
  cpSync(join(REPO, 'power/hexproof'), power, { recursive: true });
  const dist = join(base, 'dist');
  cpSync(join(REPO, 'dist'), dist, { recursive: true });
  return { power, dist };
}

const run = (power: string, dist: string, ...extra: string[]) =>
  spawnSync(process.execPath, [SCRIPT, '--power', power, '--dist', dist, ...extra], { encoding: 'utf8' });

describe('package-power', () => {
  it('accepts the repository power in check mode (no drift)', () => {
    const r = spawnSync(process.execPath, [SCRIPT, '--check'], { cwd: REPO, encoding: 'utf8' });
    expect(r.status, r.stderr).toBe(0);
  });

  it('repairs a corrupted bundle copy when packaging, and fails in check mode', () => {
    const { power, dist } = fresh();
    writeFileSync(join(power, A, 'ward-hook.mjs'), '// corrupted\n');
    const check = run(power, dist, '--check');
    expect(check.status).toBe(1);
    expect(check.stderr).toMatch(/ward-hook\.mjs: differs from dist/);
    writeFileSync(join(power, A, 'ward-hook.sha256'), `${'0'.repeat(64)}  ward-hook.mjs\n`);
    expect(run(power, dist, '--check').stderr).toMatch(/ward-hook\.sha256: does not match/);
    expect(run(power, dist).status).toBe(0);
    expect(readFileSync(join(power, A, 'ward-hook.mjs')).equals(readFileSync(join(dist, 'ward-hook.mjs')))).toBe(true);
    expect(readFileSync(join(power, 'mcp/hexproof-mcp.mjs')).equals(readFileSync(join(dist, 'hexproof-mcp.mjs')))).toBe(true);
    const sum = readFileSync(join(power, A, 'ward-hook.sha256'), 'utf8');
    expect(sum).toMatch(/^[0-9a-f]{64} {2}ward-hook\.mjs\n$/);
  });

  it('fails on a missing manifest field, a bad hook template, and an extra asset', () => {
    const { power, dist } = fresh();
    const plugin = JSON.parse(readFileSync(join(power, 'plugin.json'), 'utf8')) as Record<string, unknown>;
    delete plugin['license'];
    writeFileSync(join(power, 'plugin.json'), JSON.stringify(plugin));
    const hook = JSON.parse(readFileSync(join(power, A, 'hexproof-wards.json'), 'utf8')) as { hooks: Array<Record<string, unknown>> };
    hook.hooks[0]!['enabled'] = false;
    writeFileSync(join(power, A, 'hexproof-wards.json'), JSON.stringify(hook));
    writeFileSync(join(power, A, 'extra.txt'), 'x');
    const r = run(power, dist);
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/plugin\.json: missing field "license"/);
    expect(r.stderr).toMatch(/does not match the required template/);
    expect(r.stderr).toMatch(/assets: expected exactly/);
  });

  it('fails on a symlink, an .env file, and an oversize file', () => {
    const { power, dist } = fresh();
    symlinkSync(join(power, 'plugin.json'), join(power, 'link.json'));
    writeFileSync(join(power, '.env'), 'X=1\n');
    writeFileSync(join(power, 'big.bin'), Buffer.alloc(2 * 1024 * 1024 + 1));
    const r = run(power, dist);
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/link\.json: symbolic link not allowed/);
    expect(r.stderr).toMatch(/\.env: \.env file not allowed/);
    expect(r.stderr).toMatch(/big\.bin: .*2 MiB/);
  });

  it('fails when mcp.json has env entries or points outside the power', () => {
    const { power, dist } = fresh();
    writeFileSync(
      join(power, 'mcp.json'),
      JSON.stringify({
        $schema: 'https://agent-plugins.org/schemas/1.0.0/mcp.schema.json',
        mcpServers: { hexproof: { type: 'stdio', command: 'node', args: ['../x.mjs'], env: { A: '${SECRET}' } } },
      }),
    );
    const r = run(power, dist);
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/args\[0\] must point inside the power/);
    expect(r.stderr).toMatch(/no env entries/);
  });

  it('keeps the power manifest values the spec requires', () => {
    const plugin = JSON.parse(readFileSync(join(REPO, 'power/hexproof/plugin.json'), 'utf8')) as Record<string, unknown>;
    expect(plugin['$schema']).toBe('https://agent-plugins.org/schemas/1.0.0/plugin.schema.json');
    expect(plugin['name']).toBe('hexproof');
    expect(plugin['license']).toBe('MIT');
    expect(existsSync(join(REPO, 'power/hexproof/POWER.md'))).toBe(true);
  });
});
