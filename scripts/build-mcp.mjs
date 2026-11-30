#!/usr/bin/env node
// Bundles bin/hexproof-mcp.ts (SDK, rules, corpus snapshot) into one self-contained file.
//
//   node scripts/build-mcp.mjs [--out <path>]      default: dist/hexproof-mcp.mjs
import { spawnSync } from 'node:child_process';
import { mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
let out = resolve(root, 'dist/hexproof-mcp.mjs');
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--out' && args[i + 1]) {
    const v = args[++i];
    out = isAbsolute(v) ? v : resolve(process.cwd(), v);
  } else {
    console.error(`build-mcp: unknown argument: ${args[i]}`);
    process.exit(2);
  }
}

const embed = spawnSync(process.execPath, [resolve(root, 'scripts/embed-mcp-data.mjs')], { cwd: root, stdio: ['ignore', 'pipe', 'inherit'] });
if (embed.status !== 0) process.exit(embed.status ?? 1);

// The SDK pulls in Ajv, which compiles schemas with new Function. The server never validates
// outputs or elicitation with it (zod validates tool inputs, and createServer passes a validator
// that refuses to run), so the bundle replaces Ajv with an inert stub and contains no dynamic code.
const stubAjv = {
  name: 'stub-ajv',
  setup(b) {
    b.onResolve({ filter: /^ajv(-formats)?(\/.*)?$/ }, (a) => ({ path: a.path, namespace: 'stub-ajv' }));
    b.onLoad({ filter: /.*/, namespace: 'stub-ajv' }, () => ({
      contents: 'class Ajv { constructor() { throw new Error("ajv is not available in this bundle"); } }\nexport default Ajv;\nexport { Ajv };\n',
      loader: 'js',
    }));
  },
};

const res = await build({
  plugins: [stubAjv],
  entryPoints: [resolve(root, 'bin/hexproof-mcp.ts')],
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
  target: 'node20',
  legalComments: 'none',
  logLevel: 'silent',
  absWorkingDir: root,
  // Some bundled CommonJS dependencies call require() on Node built-ins.
  banner: { js: "import { createRequire as __hxpCreateRequire } from 'node:module'; const require = __hxpCreateRequire(import.meta.url);" },
});
const file = res.outputFiles[0];
if (!file) throw new Error('esbuild produced no output');
mkdirSync(dirname(out), { recursive: true });
const tmp = `${out}.${process.pid}.tmp`;
writeFileSync(tmp, file.contents);
renameSync(tmp, out);
console.log(`built ${out} (${file.contents.byteLength} bytes)`);
