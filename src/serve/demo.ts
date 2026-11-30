import { pickPort, startStaticServer } from './static.js';
import type { RunningServer } from './static.js';

export const DEMO_EXIT = { ok: 0, failed: 1, usage: 2, buildFailed: 3 } as const;

export interface DemoArgs {
  noServe: boolean;
  port: number | null;
}

export function parseDemoArgs(argv: string[]): DemoArgs | string {
  const args: DemoArgs = { noServe: false, port: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i] as string;
    if (a === '--no-serve') args.noServe = true;
    else if (a === '--port') {
      const n = Number(argv[++i]);
      if (!Number.isInteger(n) || n < 0 || n > 65535) return '--port needs an integer from 0 to 65535';
      args.port = n;
    } else return `unknown argument: ${a}`;
  }
  return args;
}

/** One step returns a process-style exit code: 0 ok, anything else is a failure. */
export interface DemoSteps {
  buildHook(): Promise<number>;
  /** replays the corpus and prints the summary table; 0 or 1 still lets the dashboard be built and served */
  replay(): Promise<number>;
  forgeDemo(): Promise<number>;
  plantedGap(): Promise<number>;
  buildDashboard(): Promise<number>;
  dashboardRoot: string;
  /** resolves when the user stops the server (SIGINT) */
  waitForStop(): Promise<void>;
  startServer?: (root: string, port: number) => Promise<RunningServer>;
}

export interface DemoIO {
  out: (s: string) => void;
  err: (s: string) => void;
}

/** Order: build hook, replay, forge demo, planted gap, build dashboard, serve. Failures still serve so they are visible. */
export async function runDemo(argv: string[], steps: DemoSteps, io: DemoIO): Promise<number> {
  const args = parseDemoArgs(argv);
  if (typeof args === 'string') {
    io.err(`demo: ${args}\nusage: demo [--no-serve] [--port <n>]\n`);
    return DEMO_EXIT.usage;
  }
  let worst: number = DEMO_EXIT.ok;
  const note = (code: number): void => {
    if (code !== 0 && worst === 0) worst = code;
  };

  io.out('== 1/5 build the ward hook ==\n');
  if ((await steps.buildHook()) !== 0) {
    io.err('demo: building the hook failed\n');
    return DEMO_EXIT.buildFailed;
  }
  io.out('\n== 2/5 replay the attack corpus through the real hook ==\n');
  const replay = await steps.replay();
  if (replay > 1) {
    io.err(`demo: the replay could not run (exit ${replay})\n`);
    return replay;
  }
  note(replay);
  io.out('\n== 3/5 offline forge demo: held-out attack to ward ==\n');
  const forge = await steps.forgeDemo();
  if (forge !== 0) io.err('demo: the forge demo failed; the story view will be empty\n');
  note(forge === 0 ? 0 : DEMO_EXIT.failed);
  io.out('\n== 4/5 planted-gap property demo ==\n');
  const pbt = await steps.plantedGap();
  if (pbt !== 0) io.err('demo: the planted-gap demo failed\n');
  note(pbt === 0 ? 0 : DEMO_EXIT.failed);
  io.out('\n== 5/5 build the dashboard ==\n');
  if ((await steps.buildDashboard()) !== 0) {
    io.err('demo: building the dashboard failed\n');
    return DEMO_EXIT.buildFailed;
  }
  if (args.noServe) {
    io.out(worst === 0 ? '\ndemo ok (not serving: --no-serve)\n' : '\ndemo finished with failures (not serving: --no-serve)\n');
    return worst;
  }
  const start = steps.startServer ?? ((root, port) => startStaticServer({ root, port }));
  const port = args.port ?? (await pickPort(4173, 4190));
  if (port === null) {
    io.err('demo: no free port from 4173 to 4190; pass --port <n>\n');
    return DEMO_EXIT.failed;
  }
  let server: RunningServer;
  try {
    server = await start(steps.dashboardRoot, port);
  } catch (e) {
    io.err(`demo: could not start the server on 127.0.0.1:${port}: ${(e as Error).message}\n`);
    return DEMO_EXIT.failed;
  }
  io.out(`\nDashboard: ${server.url}\n`);
  io.out(`Story autoplay (for recording): ${server.url}?autoplay=1\n`);
  io.out('Press Ctrl+C to stop.\n');
  await steps.waitForStop();
  await server.close();
  io.out('\nserver stopped\n');
  return worst;
}
