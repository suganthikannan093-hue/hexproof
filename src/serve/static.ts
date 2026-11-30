import { createServer } from 'node:http';
import type { Server } from 'node:http';
import { createServer as createNetServer } from 'node:net';
import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { extname, join, resolve, sep } from 'node:path';

/** Same policy as the `<meta>` tag in dashboard/index.html (a unit test keeps them equal). */
export const CSP = "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'";

export interface ServeOptions {
  root: string;
  port: number;
  host?: '127.0.0.1';
}

export interface RunningServer {
  url: string;
  port: number;
  close(): Promise<void>;
}

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.map': 'application/json; charset=utf-8',
};

/**
 * Maps a request path to a file under `root`. Returns null for traversal, encoded dots or slashes,
 * backslashes, NUL, absolute paths that leave the root, and symlinks that resolve outside it.
 */
export function resolveSafe(root: string, urlPath: string): string | null {
  if (typeof urlPath !== 'string' || urlPath.includes('\0')) return null;
  const pathOnly = urlPath.split('?')[0]?.split('#')[0] ?? '';
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathOnly);
  } catch {
    return null;
  }
  if (decoded.includes('\0') || decoded.includes('\\')) return null;
  if (/%2e|%2f|%5c/i.test(pathOnly)) return null;
  if (!decoded.startsWith('/')) return null;
  const segments = decoded.split('/').filter((s) => s !== '');
  if (segments.some((s) => s === '..' || s === '.')) return null;
  let rootReal: string;
  try {
    rootReal = realpathSync(resolve(root));
  } catch {
    return null;
  }
  let candidate = join(rootReal, ...segments);
  try {
    if (existsSync(candidate) && statSync(candidate).isDirectory()) candidate = join(candidate, 'index.html');
    const real = realpathSync(candidate);
    if (real !== rootReal && !real.startsWith(rootReal + sep)) return null;
    return real;
  } catch {
    // a missing file is not an escape; confirm the lexical path is still inside the root
    return candidate.startsWith(rootReal + sep) || candidate === rootReal ? candidate : null;
  }
}

export function isPortFree(port: number): Promise<boolean> {
  return new Promise((done) => {
    const s = createNetServer();
    s.once('error', () => done(false));
    s.listen(port, '127.0.0.1', () => s.close(() => done(true)));
  });
}

/** First free port in [start, end], or null. */
export async function pickPort(start: number, end: number, isFree: (p: number) => Promise<boolean> = isPortFree): Promise<number | null> {
  for (let p = start; p <= end; p++) if (await isFree(p)) return p;
  return null;
}

export function startStaticServer(o: ServeOptions): Promise<RunningServer> {
  const server: Server = createServer((req, res) => {
    const headers = {
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': CSP,
      'Referrer-Policy': 'no-referrer',
    };
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { ...headers, Allow: 'GET, HEAD' }).end();
      return;
    }
    const file = resolveSafe(o.root, req.url ?? '/');
    if (file === null || !existsSync(file) || !statSync(file).isFile()) {
      res.writeHead(404, { ...headers, 'Content-Type': 'text/plain; charset=utf-8' }).end('not found');
      return;
    }
    const body = readFileSync(file);
    res.writeHead(200, { ...headers, 'Content-Type': MIME[extname(file).toLowerCase()] ?? 'application/octet-stream', 'Content-Length': body.byteLength });
    res.end(req.method === 'HEAD' ? undefined : body);
  });
  return new Promise((resolveP, reject) => {
    server.once('error', reject);
    server.listen(o.port, '127.0.0.1', () => {
      const addr = server.address();
      const port = typeof addr === 'object' && addr !== null ? addr.port : o.port;
      resolveP({
        url: `http://127.0.0.1:${port}/`,
        port,
        close: () => new Promise((done) => {
          server.closeAllConnections();
          server.close(() => done());
        }),
      });
    });
  });
}
