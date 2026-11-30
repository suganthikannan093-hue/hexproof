#!/usr/bin/env node
// Bundles bin/ward-hook.ts, the engine, the normaliser, and the compiled rules into one
// self-contained file. Writes only to --out.
//
//   node scripts/build-hook.mjs [--rules <dir>] [--out <path>]
//
// Defaults: --rules wards/rules, --out dist/ward-hook.mjs (both relative to the repo root).
import { mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function parseArgs(argv) {
  const opts = { rules: null, out: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--rules' || a === '--out') {
      const v = argv[++i];
      if (!v) throw new Error(`${a} needs a value`);
      opts[a.slice(2)] = v;
    } else {
      throw new Error(`unknown argument: ${a}`);
    }
  }
  return opts;
}

const abs = (p, base) => (isAbsolute(p) ? p : resolve(base, p));

async function loadCompiler() {
  // The loader is TypeScript: bundle it in memory and import it from a data URL.
  const res = await build({
    entryPoints: [resolve(root, 'src/wards/loader.ts')],
    bundle: true,
    write: false,
    platform: 'node',
    format: 'esm',
    target: 'node20',
    logLevel: 'silent',
  });
  const text = res.outputFiles[0].text;
  return import(`data:text/javascript;base64,${Buffer.from(text).toString('base64')}`);
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const rulesDir = opts.rules ? abs(opts.rules, process.cwd()) : resolve(root, 'wards/rules');
  const outFile = opts.out ? abs(opts.out, process.cwd()) : resolve(root, 'dist/ward-hook.mjs');

  const { loadRules, compileRules, renderRulesModule } = await loadCompiler();
  const compiled = compileRules(loadRules(rulesDir));
  const rulesSource = renderRulesModule(compiled);

  const rulesPlugin = {
    name: 'hexproof-rules',
    setup(b) {
      b.onResolve({ filter: /^hexproof:rules$/ }, () => ({ path: 'hexproof:rules', namespace: 'hexproof-rules' }));
      b.onLoad({ filter: /.*/, namespace: 'hexproof-rules' }, () => ({ contents: rulesSource, loader: 'js' }));
    },
  };

  const res = await build({
    entryPoints: [resolve(root, 'bin/ward-hook.ts')],
    bundle: true,
    write: false,
    platform: 'node',
    format: 'esm',
    target: 'node20',
    legalComments: 'none',
    plugins: [rulesPlugin],
    logLevel: 'silent',
  });
  const out = res.outputFiles[0];
  if (!out) throw new Error('esbuild produced no output');
  mkdirSync(dirname(outFile), { recursive: true });
  // Write then rename so a concurrent reader never sees a partial bundle.
  const tmpFile = `${outFile}.${process.pid}.tmp`;
  writeFileSync(tmpFile, out.contents);
  renameSync(tmpFile, outFile);
  console.log(`built ${outFile} (${out.contents.byteLength} bytes, ${compiled.rules.length} rules, hash ${compiled.hash.slice(0, 12)})`);
}

main().catch((e) => {
  console.error(`build-hook failed: ${e instanceof Error ? e.message : String(e)}`);
  process.exit(1);
});
