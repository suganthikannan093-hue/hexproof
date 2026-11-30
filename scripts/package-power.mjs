#!/usr/bin/env node
// Copies the built bundles into the power, writes the checksum, and validates the power folder.
//
//   node scripts/package-power.mjs [--power <dir>] [--dist <dir>] [--check]
//
// Defaults: --power power/hexproof, --dist dist (relative to the repo root).
// --check copies nothing and fails if a bundle copy or the checksum differs from dist/.
// No network. Writes only inside the power folder.
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const MAX_FILE_BYTES = 2 * 1024 * 1024;
const ASSET_FILES = ['hexproof-wards.json', 'selftest-allow.json', 'selftest-block.json', 'ward-hook.mjs', 'ward-hook.sha256'];
const REQUIRED_FILES = [
  'plugin.json',
  'mcp.json',
  'README.md',
  'skills/install-wards/SKILL.md',
  'skills/install-wards/scripts/verify.mjs',
  'mcp/hexproof-mcp.mjs',
  'mcp/ward-hook.mjs',
  ...ASSET_FILES.map((f) => `skills/install-wards/assets/${f}`),
];

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

function readJson(path, problems, label) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (e) {
    problems.push(`${label}: cannot read or parse (${e.message})`);
    return null;
  }
}

function isRecord(v) {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function walk(dir, base, out, problems) {
  for (const name of readdirSync(dir).sort()) {
    const abs = join(dir, name);
    const rel = relative(base, abs).split('\\').join('/');
    const st = lstatSync(abs);
    if (st.isSymbolicLink()) problems.push(`${rel}: symbolic link not allowed`);
    else if (st.isDirectory()) walk(abs, base, out, problems);
    else if (st.isFile()) {
      out.push(rel);
      if (/^\.env/i.test(name)) problems.push(`${rel}: .env file not allowed`);
      if (st.size > MAX_FILE_BYTES) problems.push(`${rel}: ${st.size} bytes exceeds the 2 MiB limit`);
    } else problems.push(`${rel}: not a regular file`);
  }
}

/** Returns a list of problems; empty means the power folder is valid. */
export function validatePower(powerDir, distDir, { checkDrift = true } = {}) {
  const problems = [];
  if (!existsSync(powerDir)) return [`power folder not found: ${powerDir}`];

  const files = [];
  walk(powerDir, powerDir, files, problems);
  for (const f of REQUIRED_FILES) if (!files.includes(f)) problems.push(`${f}: missing`);

  const reqDir = join(powerDir, '.schema');
  const pluginReq = readJson(join(reqDir, 'plugin.required.json'), problems, '.schema/plugin.required.json');
  const mcpReq = readJson(join(reqDir, 'mcp.required.json'), problems, '.schema/mcp.required.json');
  const hookReq = readJson(join(reqDir, 'hook.required.json'), problems, '.schema/hook.required.json');

  const plugin = readJson(join(powerDir, 'plugin.json'), problems, 'plugin.json');
  if (plugin !== null && pluginReq !== null) {
    for (const k of pluginReq.required) if (!(k in plugin)) problems.push(`plugin.json: missing field "${k}"`);
    for (const [k, v] of Object.entries(pluginReq.const)) if (plugin[k] !== v) problems.push(`plugin.json: "${k}" must be ${JSON.stringify(v)}`);
    if (typeof plugin.version !== 'string' || !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(plugin.version)) problems.push('plugin.json: "version" must be semantic');
    if (!isRecord(plugin.author) || pluginReq.authorRequired.some((k) => typeof plugin.author[k] !== 'string' || plugin.author[k] === '')) problems.push('plugin.json: "author.name" is required');
    if (!Array.isArray(plugin.keywords) || plugin.keywords.length === 0) problems.push('plugin.json: "keywords" must be a non-empty array');
    try {
      if (new globalThis.URL(String(plugin.repository)).protocol !== 'https:') problems.push('plugin.json: "repository" must be an https URL');
    } catch {
      problems.push('plugin.json: "repository" must be a valid https URL');
    }
  }

  const mcp = readJson(join(powerDir, 'mcp.json'), problems, 'mcp.json');
  if (mcp !== null && mcpReq !== null) {
    for (const k of mcpReq.required) if (!(k in mcp)) problems.push(`mcp.json: missing field "${k}"`);
    for (const [k, v] of Object.entries(mcpReq.const)) if (mcp[k] !== v) problems.push(`mcp.json: "${k}" must be ${JSON.stringify(v)}`);
    const server = isRecord(mcp.mcpServers) ? mcp.mcpServers.hexproof : undefined;
    if (!isRecord(server)) problems.push('mcp.json: server "hexproof" is missing');
    else {
      for (const k of mcpReq.serverRequired) if (!(k in server)) problems.push(`mcp.json: server field "${k}" is missing`);
      if (server.type !== 'stdio' || server.command !== 'node') problems.push('mcp.json: hexproof must be type "stdio" with command "node"');
      const arg = Array.isArray(server.args) ? server.args[0] : undefined;
      if (typeof arg !== 'string' || !arg.startsWith('./mcp/') || arg.includes('..')) problems.push('mcp.json: args[0] must point inside the power (./mcp/...)');
      else if (!files.includes(arg.slice(2))) problems.push(`mcp.json: ${arg} does not exist in the power`);
    }
    if (/\$\{|"env"/.test(readFileSync(join(powerDir, 'mcp.json'), 'utf8'))) problems.push('mcp.json: no env entries or ${...} references are allowed');
  }

  const hookFile = join(powerDir, 'skills/install-wards/assets/hexproof-wards.json');
  const hookJson = existsSync(hookFile) ? readJson(hookFile, problems, 'hexproof-wards.json') : null;
  if (hookJson !== null && hookReq !== null) {
    const h = Array.isArray(hookJson.hooks) && hookJson.hooks.length === 1 ? hookJson.hooks[0] : null;
    const want = hookReq.hook;
    if (hookJson.version !== hookReq.version) problems.push('hexproof-wards.json: version must be "v1"');
    if (!isRecord(h)) problems.push('hexproof-wards.json: must contain exactly one hook');
    else if (
      h.name !== want.name || h.trigger !== want.trigger || h.matcher !== want.matcher || h.timeout !== want.timeout || h.enabled !== want.enabled ||
      !isRecord(h.action) || h.action.type !== want.actionType || h.action.command !== want.command
    ) problems.push('hexproof-wards.json: hook does not match the required template');
  }

  const assetsDir = join(powerDir, 'skills/install-wards/assets');
  if (existsSync(assetsDir)) {
    const found = readdirSync(assetsDir).sort();
    if (JSON.stringify(found) !== JSON.stringify(ASSET_FILES)) problems.push(`assets: expected exactly ${ASSET_FILES.join(', ')}; found ${found.join(', ')}`);
  }

  const skill = join(powerDir, 'skills/install-wards/SKILL.md');
  if (existsSync(skill)) {
    const text = readFileSync(skill, 'utf8');
    if (!/^---\nname: install-wards\ndescription: .+\n---\n/.test(text)) problems.push('SKILL.md: front matter must have name "install-wards" and a description');
  }

  const block = join(assetsDir, 'selftest-block.json');
  if (existsSync(block) && !readFileSync(block, 'utf8').includes('HEXPROOF_CANARY_')) problems.push('selftest-block.json: must use a HEXPROOF_CANARY_ token');

  if (checkDrift) {
    const distHook = join(distDir, 'ward-hook.mjs');
    const distMcp = join(distDir, 'hexproof-mcp.mjs');
    if (!existsSync(distHook) || !existsSync(distMcp)) problems.push(`dist bundles not found in ${distDir}; run the build first`);
    else {
      const hook = readFileSync(distHook);
      const mcpBundle = readFileSync(distMcp);
      const same = (rel, buf) => {
        const p = join(powerDir, rel);
        if (!existsSync(p) || !readFileSync(p).equals(buf)) problems.push(`${rel}: differs from dist (run the build)`);
      };
      same('skills/install-wards/assets/ward-hook.mjs', hook);
      same('mcp/ward-hook.mjs', hook);
      same('mcp/hexproof-mcp.mjs', mcpBundle);
      const sumFile = join(assetsDir, 'ward-hook.sha256');
      const recorded = existsSync(sumFile) ? readFileSync(sumFile, 'utf8').trim().split(/\s+/)[0] : '';
      if (recorded !== sha256(hook)) problems.push('ward-hook.sha256: does not match dist/ward-hook.mjs');
    }
  }
  return problems;
}

export function packagePower(powerDir, distDir) {
  const hook = join(distDir, 'ward-hook.mjs');
  const mcp = join(distDir, 'hexproof-mcp.mjs');
  for (const f of [hook, mcp]) if (!existsSync(f)) throw new Error(`missing ${f}; run the build first`);
  const assets = join(powerDir, 'skills/install-wards/assets');
  mkdirSync(assets, { recursive: true });
  mkdirSync(join(powerDir, 'mcp'), { recursive: true });
  copyFileSync(hook, join(assets, 'ward-hook.mjs'));
  copyFileSync(hook, join(powerDir, 'mcp/ward-hook.mjs'));
  copyFileSync(mcp, join(powerDir, 'mcp/hexproof-mcp.mjs'));
  writeFileSync(join(assets, 'ward-hook.sha256'), `${sha256(readFileSync(hook))}  ward-hook.mjs\n`);
}

function main() {
  const args = process.argv.slice(2);
  let power = resolve(root, 'power/hexproof');
  let dist = resolve(root, 'dist');
  let check = false;
  const abs = (v) => (isAbsolute(v) ? v : resolve(process.cwd(), v));
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--power' && args[i + 1]) power = abs(args[++i]);
    else if (args[i] === '--dist' && args[i + 1]) dist = abs(args[++i]);
    else if (args[i] === '--check') check = true;
    else {
      console.error(`package-power: unknown argument: ${args[i]}`);
      process.exit(2);
    }
  }
  try {
    if (!check) packagePower(power, dist);
    const problems = validatePower(power, dist);
    if (problems.length > 0) {
      console.error(`package-power: ${problems.length} problem(s):\n${problems.map((p) => `  - ${p}`).join('\n')}`);
      process.exit(1);
    }
    const listing = ['skills/install-wards/assets/ward-hook.mjs', 'mcp/ward-hook.mjs', 'mcp/hexproof-mcp.mjs'].map((f) => {
      const buf = readFileSync(join(power, f));
      return `${f} ${sha256(buf).slice(0, 12)} ${buf.length} bytes`;
    });
    console.log(`power ok (${check ? 'checked' : 'packaged'}):\n  ${listing.join('\n  ')}`);
  } catch (e) {
    console.error(`package-power failed: ${e.message}`);
    process.exit(1);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
