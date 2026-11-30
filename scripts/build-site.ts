/**
 * Build a standalone static dashboard into `site/` for GitHub Pages.
 * Local `npm run demo` keeps Vite base `./`. This script sets
 * HEXPROOF_SITE_BASE=/hexproof/ so asset URLs work at
 * https://suganthikannan093-hue.github.io/hexproof/
 *
 * Usage:
 *   node scripts/run-ts.mjs scripts/build-site.ts           # run demo:ci, then build site/
 *   node scripts/run-ts.mjs scripts/build-site.ts --copy-only  # reuse existing dashboard/public json
 */
import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(process.cwd());
const SITE_DIR = join(ROOT, 'site');
const SITE_BASE = '/hexproof/';
export const REQUIRED_SITE_FILES = [
  'index.html',
  'results.json',
  'forge-demo.json',
  'planted-gap.json',
  '.nojekyll',
] as const;

function run(command: string, args: string[], extraEnv: NodeJS.ProcessEnv = {}): void {
  const result = spawnSync(command, args, {
    cwd: ROOT,
    stdio: 'inherit',
    env: { ...process.env, ...extraEnv },
  });
  if (result.status !== 0) {
    throw new Error(`${command} ${args.join(' ')} failed with exit ${result.status ?? 'unknown'}`);
  }
}

function listFiles(dir: string): string[] {
  const out: string[] = [];
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...listFiles(path));
    else out.push(path);
  }
  return out;
}

/**
 * Confirm site/ is a self-contained Pages build.
 * Scans HTML/JS/CSS only. Recorded results may cite public sources as
 * clickable text; those must not fail this check.
 */
export function assertStandaloneSite(dir: string, { base = SITE_BASE }: { base?: string } = {}): void {
  const missing = REQUIRED_SITE_FILES.filter((name) => !existsSync(join(dir, name)));
  if (missing.length > 0) {
    throw new Error(`site is incomplete, missing: ${missing.join(', ')}`);
  }
  const index = readFileSync(join(dir, 'index.html'), 'utf8');
  if (!index.includes(base) && !index.includes(base.replace(/\/$/, ''))) {
    throw new Error(`index.html does not use Vite base ${base}`);
  }
  const assetExt = /\.(?:html|js|css)$/;
  const thirdParty: string[] = [];
  for (const file of listFiles(dir)) {
    if (!assetExt.test(file)) continue;
    const text = readFileSync(file, 'utf8');
    const matches = text.match(/https?:\/\/[^\s"'`)]+/g) ?? [];
    for (const url of matches) {
      // Same-origin Pages assets and the documented repo origin are fine.
      // Everything else in HTML/JS/CSS would be an unexpected network fetch.
      if (
        url.startsWith('https://suganthikannan093-hue.github.io/') ||
        url.startsWith('https://github.com/suganthikannan093-hue/hexproof') ||
        // $schema identifier baked into the results schema; not a network fetch.
        url.startsWith('https://json-schema.org/')
      ) {
        continue;
      }
      thirdParty.push(`${file.slice(dir.length + 1)}: ${url}`);
    }
  }
  if (thirdParty.length > 0) {
    throw new Error(`site assets contain unexpected absolute URLs:\n${thirdParty.join('\n')}`);
  }
}

export function writeNoJekyll(dir: string): void {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, '.nojekyll'), '');
}

function main(): void {
  const copyOnly = process.argv.includes('--copy-only');
  if (!copyOnly) {
    run('npm', ['run', 'demo:ci']);
  }
  const publicDir = join(ROOT, 'dashboard', 'public');
  for (const name of ['results.json', 'forge-demo.json', 'planted-gap.json']) {
    if (!existsSync(join(publicDir, name))) {
      throw new Error(`dashboard/public/${name} is missing; run without --copy-only`);
    }
  }

  rmSync(SITE_DIR, { recursive: true, force: true });
  mkdirSync(SITE_DIR, { recursive: true });
  run(
    'npx',
    ['vite', 'build', '--config', join(ROOT, 'dashboard', 'vite.config.ts'), '--outDir', SITE_DIR, '--emptyOutDir'],
    { HEXPROOF_SITE_BASE: SITE_BASE },
  );
  writeNoJekyll(SITE_DIR);
  // Vite copies public files into site/; assert they survived the rebuild.
  for (const name of ['results.json', 'forge-demo.json', 'planted-gap.json']) {
    if (!existsSync(join(SITE_DIR, name))) {
      copyFileSync(join(publicDir, name), join(SITE_DIR, name));
    }
  }
  assertStandaloneSite(SITE_DIR);
  console.log(`Built standalone site at ${SITE_DIR} (base ${SITE_BASE})`);
}

// run-ts.mjs sets argv[1] to this entry path. Vitest imports leave argv[1] as vitest.
const entry = process.argv[1]?.replace(/\\/g, '/');
if (entry?.endsWith('scripts/build-site.ts')) {
  try {
    main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}
