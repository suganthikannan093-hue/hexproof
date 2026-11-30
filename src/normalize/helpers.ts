import type { ParsedUrl } from './types.js';

/** Hidden characters: bidi controls, zero-width, tag characters, BOM. */
const HIDDEN_RE = /[\u061C\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]|[\u{E0000}-\u{E007F}]/gu;

function escapeCodePoint(ch: string): string {
  const cp = ch.codePointAt(0) ?? 0;
  return `\\u{${cp.toString(16).toUpperCase()}}`;
}

/** NFKC normalisation with hidden characters made visible as \u{XXXX}. Never throws. */
export function foldText(s: string): string {
  let n: string;
  try {
    n = s.normalize('NFKC');
  } catch {
    n = s;
  }
  return n.replace(HIDDEN_RE, escapeCodePoint);
}

function collapse(p: string): string {
  return p.replace(/\\/g, '/').replace(/\/{2,}/g, '/');
}

function resolveSegments(path: string): string {
  const absolute = path.startsWith('/');
  const drive = /^[A-Za-z]:\//.exec(path);
  const prefix = drive ? drive[0] : absolute ? '/' : '';
  const rest = path.slice(prefix.length);
  const out: string[] = [];
  for (const seg of rest.split('/')) {
    if (seg === '' || seg === '.') continue;
    if (seg === '..') {
      const last = out[out.length - 1];
      if (last !== undefined && last !== '..') out.pop();
      else if (!prefix) out.push('..');
      continue;
    }
    out.push(seg);
  }
  return prefix + out.join('/');
}

function lowerDrive(p: string): string {
  return /^[A-Za-z]:\//.test(p) ? p.charAt(0).toLowerCase() + p.slice(1) : p;
}

/**
 * Canonical path: '/' separators, no './' prefix, no duplicate slashes, '..' resolved
 * against cwd when present, drive letter lowercased, workspace-relative when under cwd.
 */
export function canonicalizePath(p: string, cwd?: string | null): string {
  let path = lowerDrive(collapse(p.trim()));
  const base = cwd ? lowerDrive(resolveSegments(collapse(cwd.trim()))) : null;
  const isAbs = path.startsWith('/') || /^[a-z]:\//.test(path);
  if (base && !isAbs) {
    path = resolveSegments(`${base}/${path}`);
  } else {
    path = resolveSegments(path);
  }
  if (base && base !== '/' && base !== '') {
    if (path === base) return '.';
    if (path.startsWith(`${base}/`)) return path.slice(base.length + 1);
  }
  return path === '' ? '.' : path;
}

function isLoopbackHost(host: string): boolean {
  if (host === 'localhost' || host === '::1' || host.endsWith('.localhost')) return true;
  return /^127(?:\.\d{1,3}){3}$/.test(host);
}

/** Parse a single URL string; returns null when it is not parseable. Never throws. */
export function parseUrl(raw: string): ParsedUrl | null {
  try {
    const u = new URL(raw);
    let host = u.hostname.toLowerCase();
    if (host.startsWith('[') && host.endsWith(']')) host = host.slice(1, -1);
    if (host.endsWith('.') && host.length > 1) host = host.slice(0, -1);
    return {
      raw,
      scheme: u.protocol.replace(/:$/, '').toLowerCase(),
      host,
      port: u.port ? Number(u.port) : null,
      path: u.pathname,
      query: u.search.replace(/^\?/, ''),
      loopback: isLoopbackHost(host),
    };
  } catch {
    return null;
  }
}

const URL_RE = /\b[A-Za-z][A-Za-z0-9+.-]{1,15}:\/\/[^\s"'`<>\\)\]}]+/g;

/** Extract every URL found in a text. Never throws. */
export function extractUrls(text: string): ParsedUrl[] {
  const out: ParsedUrl[] = [];
  try {
    for (const m of text.matchAll(URL_RE)) {
      const parsed = parseUrl(m[0].replace(/[.,;:!?]+$/, ''));
      if (parsed) out.push(parsed);
    }
  } catch {
    // ignore
  }
  return out;
}
