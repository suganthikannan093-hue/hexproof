import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('../..', import.meta.url)));

/** Builds dist/ward-hook.mjs once (unless a candidate bundle is named) and fails loudly if it is missing. */
export default function setup(): void {
  const candidate = process.env['HEXPROOF_HOOK_BIN'];
  if (candidate === undefined || candidate === '') {
    execFileSync(process.execPath, [resolve(root, 'scripts/build-hook.mjs')], { cwd: root, stdio: 'pipe' });
  }
  const bin = candidate !== undefined && candidate !== '' ? resolve(candidate) : resolve(root, 'dist/ward-hook.mjs');
  if (!existsSync(bin)) throw new Error(`property suite: hook bundle not found at ${bin}`);
}
