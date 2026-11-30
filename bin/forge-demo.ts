import { findRepoRoot } from '../src/replay/cli.js';
import { runForgeDemo } from '../src/forge/demo.js';

const argv = process.argv.slice(2);
const flag = (name: string): string | undefined => {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
};
const tty = process.stdout.isTTY === true;
const color = tty && process.env['NO_COLOR'] === undefined;

const out = await runForgeDemo(
  { toolRoot: findRepoRoot(process.cwd()), ...(flag('--out') === undefined ? {} : { outPath: flag('--out') as string }) },
  { out: (s) => void process.stdout.write(s), color, clock: () => new Date(), pauseMs: tty && !argv.includes('--fast') ? 700 : 0 },
);
process.exitCode = out.exitCode;
