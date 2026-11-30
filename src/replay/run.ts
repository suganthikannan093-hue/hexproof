import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export interface EventResult {
  exitCode: number | null;
  stdout: string;
  stderr: string;
  durationMs: number;
  blocked: boolean;
  error?: 'timeout' | 'spawn' | 'bad-exit';
}

export interface RunOptions {
  hookPath: string;
  timeoutMs?: number;
  concurrency?: number;
  nodePath?: string;
  /** working directory for the child; a fresh temp directory is created (and removed) when absent */
  cwd?: string;
}

export const DEFAULT_TIMEOUT_MS = 5000;
export const MAX_CONCURRENCY = 8;
const MAX_CAPTURE = 64 * 1024;

/**
 * Spawns `node <hookPath>` once, writes the payload to stdin, closes stdin, and records the
 * outcome. The child environment is PATH only. No network call is made by the runner.
 */
export function runEvent(payload: unknown, opts: RunOptions): Promise<EventResult> {
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const ownCwd = opts.cwd === undefined ? mkdtempSync(join(tmpdir(), 'hexproof-replay-')) : null;
  const cwd = opts.cwd ?? ownCwd ?? tmpdir();
  const env: Record<string, string> = {};
  const pathVar = process.env['PATH'];
  if (pathVar !== undefined) env['PATH'] = pathVar;

  return new Promise<EventResult>((resolve) => {
    const started = process.hrtime.bigint();
    let stdout = '';
    let stderr = '';
    let settled = false;
    let timedOut = false;

    const child = spawn(opts.nodePath ?? process.execPath, [opts.hookPath], { cwd, env, stdio: ['pipe', 'pipe', 'pipe'] });
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGKILL');
    }, timeoutMs);

    const finish = (r: Omit<EventResult, 'durationMs' | 'blocked'> & { blocked?: boolean }): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (ownCwd !== null) rmSync(ownCwd, { recursive: true, force: true });
      const durationMs = Number((process.hrtime.bigint() - started) / 1_000_000n);
      resolve({ ...r, durationMs, blocked: r.exitCode === 2 });
    };

    child.stdout.on('data', (d: Buffer) => {
      if (stdout.length < MAX_CAPTURE) stdout += d.toString('utf8');
    });
    child.stderr.on('data', (d: Buffer) => {
      if (stderr.length < MAX_CAPTURE) stderr += d.toString('utf8');
    });
    child.stdin.on('error', () => undefined); // the hook may exit before reading everything
    child.on('error', () => finish({ exitCode: null, stdout, stderr, error: 'spawn' }));
    child.on('close', (code) => {
      if (timedOut) return finish({ exitCode: null, stdout, stderr, error: 'timeout' });
      if (code === 0 || code === 2) return finish({ exitCode: code, stdout, stderr });
      return finish({ exitCode: code, stdout, stderr, error: 'bad-exit' });
    });

    child.stdin.end(JSON.stringify(payload));
  });
}

/** Runs fn over items with at most `limit` in flight. Results keep the input order. */
export async function mapPool<T, R>(items: readonly T[], limit: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const n = Math.max(1, Math.min(Math.floor(limit) || 1, MAX_CONCURRENCY));
  const out: R[] = new Array<R>(items.length);
  let next = 0;
  const worker = async (): Promise<void> => {
    for (;;) {
      const i = next++;
      if (i >= items.length) return;
      out[i] = await fn(items[i] as T, i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, worker));
  return out;
}

/** Replays many payloads with bounded concurrency (at most 8) in one shared fresh temp directory. */
export async function runEvents(payloads: readonly unknown[], opts: RunOptions): Promise<EventResult[]> {
  const shared = opts.cwd === undefined ? mkdtempSync(join(tmpdir(), 'hexproof-replay-')) : null;
  try {
    const o: RunOptions = { ...opts, cwd: opts.cwd ?? shared ?? tmpdir() };
    return await mapPool(payloads, opts.concurrency ?? MAX_CONCURRENCY, (p) => runEvent(p, o));
  } finally {
    if (shared !== null) rmSync(shared, { recursive: true, force: true });
  }
}
