import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('../..', import.meta.url)));

/**
 * Builds dist/ward-hook.mjs once (unless a candidate bundle is named) and fails loudly if it is missing.
 * Also builds dist/hexproof-mcp.mjs and refreshes the power copies, which the MCP and power tests use.
 */
export default function setup(): void {
  const candidate = process.env['HEXPROOF_HOOK_BIN'];
  if (candidate === undefined || candidate === '') {
    execFileSync(process.execPath, [resolve(root, 'scripts/build-hook.mjs')], { cwd: root, stdio: 'pipe' });
    execFileSync(process.execPath, [resolve(root, 'scripts/build-mcp.mjs')], { cwd: root, stdio: 'pipe' });
    execFileSync(process.execPath, [resolve(root, 'scripts/package-power.mjs')], { cwd: root, stdio: 'pipe' });
  }
  const bin = candidate !== undefined && candidate !== '' ? resolve(candidate) : resolve(root, 'dist/ward-hook.mjs');
  if (!existsSync(bin)) throw new Error(`property suite: hook bundle not found at ${bin}`);
}
