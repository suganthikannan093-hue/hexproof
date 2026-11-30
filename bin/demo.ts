import { spawn } from 'node:child_process';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { findRepoRoot } from '../src/replay/cli.js';
import { runDemo } from '../src/serve/demo.js';

const root = findRepoRoot(process.cwd());
const runNode = (args: string[]): Promise<number> =>
  new Promise((done) => {
    const child = spawn(process.execPath, args, { cwd: root, stdio: 'inherit' });
    child.on('error', () => done(1));
    child.on('close', (code) => done(code ?? 1));
  });
const runTs = (entry: string, args: string[] = []): Promise<number> => runNode([join(root, 'scripts', 'run-ts.mjs'), entry, ...args]);

process.exitCode = await runDemo(
  process.argv.slice(2),
  {
    buildHook: () => runNode([join(root, 'scripts', 'build-hook.mjs')]),
    replay: () => runTs('bin/replay.ts'),
    forgeDemo: () => {
      rmSync(join(root, 'dashboard', 'public', 'forge-demo.json'), { force: true });
      return runTs('bin/forge-demo.ts', ['--fast']);
    },
    plantedGap: () => {
      rmSync(join(root, 'dashboard', 'public', 'planted-gap.json'), { force: true });
      return runTs('bin/pbt-planted-gap.ts', ['--out', join(root, 'dashboard', 'public', 'planted-gap.json')]);
    },
    buildDashboard: async () => (await runNode([join(root, 'scripts', 'build-results-schema.mjs')])) || runNode([join(root, 'node_modules', 'vite', 'bin', 'vite.js'), 'build', '--config', join(root, 'dashboard', 'vite.config.ts')]),
    dashboardRoot: join(root, 'dashboard', 'dist'),
    waitForStop: () =>
      new Promise<void>((done) => {
        process.once('SIGINT', () => done());
        process.once('SIGTERM', () => done());
      }),
  },
  { out: (s) => void process.stdout.write(s), err: (s) => void process.stderr.write(s) },
);
