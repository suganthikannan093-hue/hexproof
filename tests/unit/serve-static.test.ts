import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { parseDemoArgs, runDemo } from '../../src/serve/demo.js';
import type { DemoSteps } from '../../src/serve/demo.js';
import { pickPort, resolveSafe, startStaticServer } from '../../src/serve/static.js';

const base = mkdtempSync(join(tmpdir(), 'hexproof-serve-test-'));
const root = join(base, 'root');
mkdirSync(root);
writeFileSync(join(root, 'index.html'), '<p>hi</p>');
writeFileSync(join(root, 'a.json'), '{}');
writeFileSync(join(base, 'secret.txt'), 'outside');
symlinkSync(join(base, 'secret.txt'), join(root, 'link.txt'));
afterAll(() => rmSync(base, { recursive: true, force: true }));

describe('resolveSafe (11.5)', () => {
  it('serves files and the index', () => {
    expect(resolveSafe(root, '/a.json')?.endsWith('a.json')).toBe(true);
    expect(resolveSafe(root, '/')?.endsWith('index.html')).toBe(true);
    expect(resolveSafe(root, '/a.json?x=1')?.endsWith('a.json')).toBe(true);
  });
  it('rejects traversal, encoded dots and slashes, backslashes, NUL, relative, and symlink escape', () => {
    for (const p of ['/../secret.txt', '/%2e%2e/secret.txt', '/..%2fsecret.txt', '/a/../../secret.txt', '/%5c..%5csecret.txt', '/a\\..\\b', '/a\0b', 'a.json', '//..//secret.txt', '/link.txt', '/%E0%A4%A']) {
      expect(resolveSafe(root, p), p).toBeNull();
    }
  });
});

describe('pickPort', () => {
  it('returns the first free port or null', async () => {
    expect(await pickPort(4173, 4190, async (p) => p >= 4175)).toBe(4175);
    expect(await pickPort(4173, 4174, async () => false)).toBeNull();
  });
});

describe('startStaticServer (11.5)', () => {
  it('binds loopback, sends no-store and CSP, allows GET and HEAD only, 404s escapes', async () => {
    const s = await startStaticServer({ root, port: 0 });
    try {
      expect(s.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/$/);
      const ok = await fetch(`${s.url}a.json`);
      expect(ok.status).toBe(200);
      expect(ok.headers.get('cache-control')).toBe('no-store');
      expect(ok.headers.get('content-security-policy')).toContain("default-src 'self'");
      expect(ok.headers.get('x-content-type-options')).toBe('nosniff');
      expect(ok.headers.get('content-type')).toContain('application/json');
      expect((await fetch(`${s.url}a.json`, { method: 'HEAD' })).status).toBe(200);
      expect((await fetch(`${s.url}a.json`, { method: 'POST' })).status).toBe(405);
      expect((await fetch(`${s.url}link.txt`)).status).toBe(404);
      expect((await fetch(`${s.url}nope`)).status).toBe(404);
      const raw = await new Promise<string>((done) => {
        import('node:net').then(({ connect }) => {
          const c = connect(s.port, '127.0.0.1', () => c.write('GET /../secret.txt HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n'));
          let data = '';
          c.on('data', (d) => (data += String(d)));
          c.on('close', () => done(data));
        });
      });
      expect(raw.startsWith('HTTP/1.1 404')).toBe(true);
    } finally {
      await s.close();
    }
  });
});

describe('demo orchestration (12.x)', () => {
  function steps(log: string[], over: Partial<Record<string, number>> = {}): DemoSteps {
    const step = (name: string) => async (): Promise<number> => {
      log.push(name);
      return over[name] ?? 0;
    };
    return {
      buildHook: step('hook'), replay: step('replay'), forgeDemo: step('forge'), plantedGap: step('pbt'), buildDashboard: step('dashboard'),
      dashboardRoot: root,
      waitForStop: async () => void log.push('wait'),
      startServer: async (_r, port) => {
        log.push(`serve:${port}`);
        return { url: `http://127.0.0.1:${port}/`, port, close: async () => void log.push('close') };
      },
    };
  }
  const io = () => {
    const out: string[] = [];
    const err: string[] = [];
    return { out, err, io: { out: (s: string) => void out.push(s), err: (s: string) => void err.push(s) } };
  };

  it('runs the steps in order, serves, prints the URL, and closes on stop', async () => {
    const log: string[] = [];
    const c = io();
    const code = await runDemo(['--port', '4999'], steps(log), c.io);
    expect(code).toBe(0);
    expect(log).toEqual(['hook', 'replay', 'forge', 'pbt', 'dashboard', 'serve:4999', 'wait', 'close']);
    expect(c.out.join('')).toContain('Dashboard: http://127.0.0.1:4999/');
  });
  it('--no-serve builds and stops', async () => {
    const log: string[] = [];
    expect(await runDemo(['--no-serve'], steps(log), io().io)).toBe(0);
    expect(log).toEqual(['hook', 'replay', 'forge', 'pbt', 'dashboard']);
  });
  it('a replay failure (exit 1) still builds and serves, then exits non-zero', async () => {
    const log: string[] = [];
    const code = await runDemo(['--port', '4998'], steps(log, { replay: 1 }), io().io);
    expect(code).toBe(1);
    expect(log).toContain('serve:4998');
    expect(await runDemo(['--no-serve'], steps([], { replay: 1 }), io().io)).toBe(1);
  });
  it('a failed hook build stops everything; a replay that cannot run stops before serving', async () => {
    const log: string[] = [];
    expect(await runDemo([], steps(log, { hook: 1 }), io().io)).toBe(3);
    expect(log).toEqual(['hook']);
    const log2: string[] = [];
    expect(await runDemo([], steps(log2, { replay: 4 }), io().io)).toBe(4);
    expect(log2).toEqual(['hook', 'replay']);
  });
  it('parses arguments', () => {
    expect(parseDemoArgs(['--no-serve', '--port', '5000'])).toEqual({ noServe: true, port: 5000 });
    expect(typeof parseDemoArgs(['--port', 'x'])).toBe('string');
    expect(typeof parseDemoArgs(['--bogus'])).toBe('string');
  });
});
