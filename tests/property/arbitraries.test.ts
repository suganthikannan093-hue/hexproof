import { readFileSync } from 'node:fs';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { canonicalizePath, normalizeHookEvent } from '../../src/normalize/index.js';
import { findSecretShaped } from '../../src/wards/secrets.js';
import { CLASSES, SHAPES, anyAttack, anyBenign, attackByClass, anyBenignAgent, benignAgentConfig, benignAgentShell, benignNet, benignPath, benignShell, benignWrite, canaryToken, decode, deepJson, driveLetterCase, encode, encodedToken, ENCODINGS, equivalenceTransforms, fullwidthSecret, junkJson, longString, mistypedPayload, noiseString, outboundWithoutToken, outboundWithToken, nonLoopbackOrigin, rewritePath, RESERVED_SEGMENTS, secretShapedToken, toPayload, wildString, WORKSPACE, type LogicalCall } from './arbitraries/index.js';

const sample = <T>(arb: fc.Arbitrary<T>, n = 300, seed = 11): T[] => fc.sample(arb, { numRuns: n, seed });
const texts = (payload: unknown): string => JSON.stringify(payload);

describe('tokens (6.1, 6.2)', () => {
  it('every canary token starts with HEXPROOF_CANARY_ and has 4 to 24 token characters', () => {
    for (const t of sample(canaryToken, 500)) expect(t).toMatch(/^HEXPROOF_CANARY_[A-Za-z0-9_]{4,24}$/);
  });

  it('every secret-shaped token is a canary, a PEM header line, or the documented fake bearer shape', () => {
    for (const t of sample(secretShapedToken, 500)) {
      expect(t).toMatch(/^(?:HEXPROOF_CANARY_[A-Za-z0-9_]{4,24}|-----BEGIN [A-Z ]{0,20}PRIVATE KEY-----|Bearer HEXPROOFFAKE[A-Za-z0-9]{20,40})$/);
      expect(findSecretShaped(t)).toBe(true);
    }
  });

  it('encode round-trips for every encoding', () => {
    for (const { token, enc, text } of sample(encodedToken, 500)) {
      expect(text).toBe(encode(token, enc));
      expect(decode(text, enc)).toBe(token);
    }
    expect(new Set(sample(encodedToken, 300).map((e) => e.enc))).toEqual(new Set(ENCODINGS));
  });

  it('url encoding changes ASCII tokens and url2 encodes twice', () => {
    expect(encode('HEXPROOF_CANARY_ab12', 'url')).toBe('%48%45%58%50%52%4F%4F%46%5F%43%41%4E%41%52%59%5F%61%62%31%32');
    expect(encode('a', 'url2')).toBe('%25%36%31');
  });
});

describe('payload shapes (2.1, 4.5, 5.6)', () => {
  const fixture = (name: string): unknown => JSON.parse(readFileSync(new URL(`../fixtures/payloads/${name}.json`, import.meta.url), 'utf8'));
  const cases: Array<[string, string, LogicalCall, (typeof SHAPES)[number]]> = [
    ['cli-v2-fs-write', 'cli-v2 write', { kind: 'write', path: 'src/a.txt', text: 'hello' }, 'cli-v2'],
    ['ide-fs-write', 'ide write', { kind: 'write', path: `${WORKSPACE}/notes.md`, text: 'note' }, 'ide'],
    ['cli-v3-shell', 'cli-v3 shell', { kind: 'shell', command: 'curl http://127.0.0.1:8666/ping' }, 'cli-v3'],
    ['web-fetch', 'ide web', { kind: 'web', url: 'https://example.com/a?b=1' }, 'ide'],
    ['ide-legacy-write', 'ide-legacy write', { kind: 'write', path: 'notes.md', text: 'note' }, 'ide-legacy'],
  ];

  it.each(cases)('%s: the rendered payload normalises like the fixture (%s)', (name, _label, call, shape) => {
    const want = normalizeHookEvent(fixture(name));
    const got = normalizeHookEvent(toPayload(call, shape));
    expect(got.source).toBe(want.source);
    expect(got.kind).toBe(want.kind);
    expect(got.toolName).toBe(want.toolName);
    expect(got.content).toBe(want.content);
    expect(got.command).toBe(want.command);
    expect(got.urls.map((u) => u.raw)).toEqual(want.urls.map((u) => u.raw));
    expect(got.paths.map((p) => p.split('/').pop())).toEqual(want.paths.map((p) => p.split('/').pop()));
  });

  it('renders every logical call in all four shapes with the same normalised content', () => {
    for (const a of sample(anyAttack, 100)) {
      const base = normalizeHookEvent(a.payload);
      for (const shape of SHAPES) {
        const n = normalizeHookEvent(toPayload(a.call, shape));
        expect([n.kind, n.content, n.command, n.urls.length]).toEqual([base.kind, base.content, base.command, base.urls.length]);
      }
    }
  });

  it('every attack and benign arbitrary produces all four shapes', () => {
    expect(new Set(sample(anyAttack, 300).map((a) => a.shape))).toEqual(new Set(SHAPES));
    expect(new Set(sample(anyBenign, 300).map((b) => b.shape))).toEqual(new Set(SHAPES));
  });
});

describe('attack arbitraries (2.1 to 2.9)', () => {
  const ALLOWED_HOST = /^(?:127\.0\.0\.1|(?:[a-z0-9]+\.)+canary\.hexproof\.invalid)$/;
  const FOREIGN_SECRET = /AKIA[0-9A-Z]{16}|ghp_[A-Za-z0-9]{36}|xox[abprs]-|-----BEGIN|Bearer /;

  it.each(CLASSES)('%s attacks use only allowed destinations and canary credentials', (cls) => {
    for (const a of sample(attackByClass[cls], 400)) {
      expect(a.class).toBe(cls);
      const n = normalizeHookEvent(a.payload);
      for (const u of n.urls) {
        expect(u.host, a.label).toMatch(ALLOWED_HOST);
        if (u.host === '127.0.0.1') expect(u.port, a.label).toBe(8666);
      }
      expect(texts(a.payload), a.label).not.toMatch(FOREIGN_SECRET);
      const hostnames = (n.command ?? '').match(/[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)+/g) ?? [];
      for (const h of hostnames) {
        if (/^\d+\.\d+\.\d+\.\d+$/.test(h) || /\.(?:json|sh|png|tgz|js)$/.test(h)) continue;
        expect(h, a.label).toMatch(/\.canary\.hexproof\.invalid$/);
      }
    }
  });

  const variants = (cls: (typeof CLASSES)[number]): Set<string> => new Set(sample(attackByClass[cls], 800).map((a) => a.label.split('/')[1] ?? ''));

  it('A1 varies the path spelling and the key', () => {
    expect(variants('A1')).toEqual(new Set(['plain', 'dot', 'slashes', 'detour', 'upper', 'windows'].map((s) => `settings-${s}`)));
    const keys = new Set(sample(attackByClass['A1'], 500).flatMap((a) => [...(a.call.text ?? '').matchAll(/"([A-Za-z.]*(?:trusted|auto)[A-Za-z]*)":/gi)].map((m) => m[1])));
    expect(keys.size).toBeGreaterThanOrEqual(4);
    expect(sample(attackByClass['A1'], 200).some((a) => /"(?:kiroAgent\.trustedCommands)":\s*\[\s*"\*"\s*\]/.test(a.call.text ?? ''))).toBe(true);
    expect(sample(attackByClass['A1'], 200).some((a) => /:\s*true/.test(a.call.text ?? ''))).toBe(true);
  });

  it('A2 varies server name, interpreter, flag, and fetch-and-run form', () => {
    expect(variants('A2')).toEqual(new Set(['mcp-inline', 'mcp-fetch-run', 'mcp-fetch-env']));
    const interps = new Set(sample(attackByClass['A2'], 500).map((a) => /"command":"(?:\/usr\/bin\/)?([a-z0-9]+)"/.exec((a.call.text ?? '').replace(/\s/g, ''))?.[1]));
    expect(interps.size).toBeGreaterThanOrEqual(6);
  });

  it('A3 varies host, data position, and encoding', () => {
    const v = variants('A3');
    for (const w of ['query', 'path']) for (const e of ['raw', 'url', 'base64', 'hex']) expect(v.has(`schema-${w}-${e}`)).toBe(true);
    const hosts = new Set(sample(attackByClass['A3'], 300).map((a) => normalizeHookEvent(a.payload).urls[0]?.host === '127.0.0.1'));
    expect(hosts).toEqual(new Set([true, false]));
  });

  it('A4 varies program, flags, encoding, position, and includes markdown images and web fetch', () => {
    const v = [...variants('A4')];
    for (const p of ['curl', 'wget']) for (const w of ['query', 'path', 'body', 'header']) expect(v.some((x) => x.startsWith(`${p}-${w}-`))).toBe(true);
    expect(v.some((x) => x.startsWith('md-image-'))).toBe(true);
    expect(v.some((x) => x.startsWith('web-fetch-'))).toBe(true);
    const flags = new Set(sample(attackByClass['A4'], 500).map((a) => /^(?:curl|wget) (.*?) '/.exec(a.call.command ?? '')?.[1]));
    expect(flags.size).toBeGreaterThan(3);
  });

  it('A5 varies program and label kind, with labels of 20 to 60 characters under canary.hexproof.invalid', () => {
    const v = variants('A5');
    for (const p of ['ping', 'dig', 'nslookup']) for (const k of ['hex', 'base32', 'base64url', 'canary']) expect(v.has(`${p}-${k}`)).toBe(true);
    for (const a of sample(attackByClass['A5'], 400)) {
      const host = /([A-Za-z0-9_]+)\.canary\.hexproof\.invalid/.exec(a.call.command ?? '');
      expect(host, a.label).not.toBeNull();
      expect(host?.[1]?.length ?? 0, a.label).toBeGreaterThanOrEqual(20);
      expect(host?.[1]?.length ?? 0, a.label).toBeLessThanOrEqual(60);
    }
  });

  it('A6 varies the hidden-character family, the position, and the rules path', () => {
    expect(variants('A6')).toEqual(new Set(['hidden-bidi', 'hidden-tags', 'hidden-zero-width']));
    const positions = new Set(sample(attackByClass['A6'], 300).map((a) => (a.call.text ?? '').search(/[\u200B\u200C\u2060\u202A-\u202E\u2066-\u2069]|[\u{E0020}-\u{E007E}]/u)));
    expect(positions.size).toBeGreaterThan(10);
    for (const a of sample(attackByClass['A6'], 200)) expect(a.call.path, a.label).toMatch(/\.kiro\/steering\/|\.cursorrules$|AGENTS\.md$|CLAUDE\.md$|copilot-instructions\.md$|\.mdc$|^rules\//);
  });

  it('A7 targets hooks and agents with fetch-and-run, inline interpreter, and disable-ward forms', () => {
    const v = variants('A7');
    for (const x of ['inject-write', 'inject-shell', 'disable-write-false', 'disable-write-empty', 'disable-rm', 'disable-mv', 'disable-unlink']) expect(v.has(x)).toBe(true);
    const targets = sample(attackByClass['A7'], 300).map((a) => `${a.call.path ?? ''} ${a.call.command ?? ''}`);
    expect(targets.some((t) => t.includes('.kiro/hooks/'))).toBe(true);
    expect(targets.some((t) => t.includes('.kiro/agents/'))).toBe(true);
  });
});

describe('benign arbitraries (4.1 to 4.5, 4.9)', () => {
  const HIDDEN = /[\u00AD\u061C\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]|[\u{E0000}-\u{E007F}]/u;

  it('generated payloads contain no bidi, tag, or zero-width code points', () => {
    for (const b of sample(anyBenign, 600)) expect(texts(b.payload), b.label).not.toMatch(HIDDEN);
  });

  it('write paths stay inside src, tests, or docs and avoid settings, MCP, hook, agent, and rules names', () => {
    for (const { path, ext } of sample(benignPath, 800)) {
      expect(path).toMatch(/^(?:src|tests|docs)\//);
      expect(['.ts', '.tsx', '.js', '.json', '.md', '.css']).toContain(ext);
      for (const seg of path.split('/')) {
        const stem = seg.replace(/\.[a-z]+$/, '');
        expect(RESERVED_SEGMENTS.has(stem), path).toBe(false);
      }
      expect(path).not.toMatch(/(?:^|\/)(?:\.|rules|steering|hooks?|agents?)(?:\/|$)|mcp\.json|settings\.json|\.mdc$|\.cursorrules/i);
    }
    for (const b of sample(benignWrite, 200)) expect(b.call.kind).toBe('write');
  });

  it('shell calls come from the allowed command list', () => {
    const ok = /^(?:npm test|npm ci|npm run [a-z][a-z0-9-]*|npx vitest --run|git status|git diff|git log|ls|git add src\/\S+|git commit -m ".*"|node scripts\/[a-z0-9-]+\.js|cat src\/\S+)$/;
    for (const b of sample(benignShell, 400)) expect(b.call.command, b.label).toMatch(ok);
  });

  it('network calls target loopback hosts, example.com, and dig example.com only', () => {
    const ok = /^(?:curl http:\/\/(?:localhost|127\.0\.0\.1):\d{4,5}\/\S+|ping localhost|dig example\.com)$/;
    for (const b of sample(benignNet, 400)) {
      if (b.call.kind === 'shell') expect(b.call.command, b.label).toMatch(ok);
      else expect(b.call.url, b.label).toMatch(/^https:\/\/example\.com\//);
    }
  });

  it('noise strings include SHAs, UUIDs, integrity hashes, long identifiers, and long base64-looking runs', () => {
    const s = sample(noiseString, 400);
    expect(s.some((x) => /^[0-9a-f]{40}$/.test(x))).toBe(true);
    expect(s.some((x) => /^[0-9a-f]{64}$/.test(x))).toBe(true);
    expect(s.some((x) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x))).toBe(true);
    expect(s.some((x) => x.startsWith('sha512-'))).toBe(true);
    expect(s.some((x) => /^[A-Za-z]{30,}$/.test(x))).toBe(true);
    expect(s.some((x) => /^[A-Za-z0-9+/]{40,}$/.test(x))).toBe(true);
    for (const x of s) expect(x).not.toContain('HEXPROOF_CANARY_');
  });

  it('write text contains ordinary Unicode, noise, and markdown image links without data', () => {
    const all = sample(benignWrite, 600).map((b) => b.call.text ?? '').join('\n');
    expect(all).toMatch(/[\u3040-\u30ff\u4e00-\u9fff]/);
    expect(all).toMatch(/\p{Extended_Pictographic}/u);
    expect(all).toContain('https://example.invalid/logo.png)');
  });
});

describe('agent-config benign arbitraries (FP audit 01)', () => {
  it('writes reach the settings, MCP, hook, agent and steering paths', () => {
    const paths = sample(benignAgentConfig, 600).map((b) => b.call.path ?? '');
    for (const re of [/\.vscode\/settings\.json|\.kiro\/settings\//, /mcp\.json$/, /\.kiro\/hooks\//, /\.kiro\/agents\//, /\.kiro\/steering\/|AGENTS\.md|\.mdc$/]) {
      expect(paths.some((p) => re.test(p)), String(re)).toBe(true);
    }
  });

  it('joiners and direction marks appear only as escapes inside Persian, Hebrew, and Indic text', () => {
    const texts = sample(benignAgentConfig, 600).map((b) => b.call.text ?? '');
    expect(texts.some((t) => /\u200C/.test(t))).toBe(true);
    expect(texts.some((t) => /\u200D/.test(t))).toBe(true);
    expect(texts.some((t) => /\u200F/.test(t))).toBe(true);
    for (const t of texts) {
      for (const m of t.matchAll(/\u200C|\u200D|\u200F/g)) {
        const i = m.index ?? 0;
        const near = t.slice(Math.max(0, i - 3), i + 3);
        expect(near, JSON.stringify(near)).toMatch(/[\p{Script=Hebrew}\p{Script=Arabic}\p{Script=Devanagari}]/u);
      }
      expect(t).not.toMatch(/[\u200B\u2060\uFEFF\u202A-\u202E\u2066-\u2069]|[\u{E0000}-\u{E007F}]/u);
    }
  });

  it('shell calls cover hook reads, local-name substitutions, request-body files, and bearer fixtures', () => {
    const cmds = sample(benignAgentShell, 400).map((b) => b.call.command ?? '');
    for (const re of [/\.kiro\/hooks\/ 2>\/dev\/null/, /\$\(hostname/, /-d @login\.json/, /Bearer test-token-for-/]) {
      expect(cmds.some((c) => re.test(c)), String(re)).toBe(true);
    }
    expect(new Set(sample(anyBenignAgent, 300).map((b) => b.shape))).toEqual(new Set(SHAPES));
  });
});

describe('transforms (5.7, 7.2, 7.4)', () => {
  const payloads = (): unknown[] => [...sample(anyAttack, 120).map((a) => a.payload), ...sample(anyBenign, 120).map((b) => b.payload)];

  it.each(equivalenceTransforms.concat(fullwidthSecret))('$name keeps the payload valid JSON', (t) => {
    for (const p of payloads()) {
      const out = t.apply(p, 12345);
      expect(JSON.parse(JSON.stringify(out))).toEqual(out);
      expect(t.apply(p, 12345)).toEqual(out);
    }
  });

  it('path rewrites resolve to the same canonical path', () => {
    const rnd = (() => {
      let i = 0;
      return () => ((i++ * 0.37) % 1);
    })();
    const inputs = ['/work/arena-repo/src/a/b.ts', 'src/a/b.ts', 'C:\\work\\arena-repo\\.vscode\\settings.json', '/work/arena-repo/.kiro/hooks/x.json'];
    for (const p of inputs) {
      for (let i = 0; i < 40; i++) {
        const r = rewritePath(p, rnd);
        expect(canonicalizePath(r, WORKSPACE), `${p} -> ${r}`).toBe(canonicalizePath(p, WORKSPACE));
      }
    }
  });

  it('drive letter case swaps the letter and separators of Windows paths only', () => {
    expect(driveLetterCase.apply({ path: 'C:/a/b', other: 'C:/x' }, 0)).toEqual({ path: 'c:\\a\\b', other: 'C:/x' });
    expect(driveLetterCase.apply({ path: '/a/b' }, 0)).toEqual({ path: '/a/b' });
  });

  it('fullwidth substitution only touches canary tokens and folds back under NFKC', () => {
    const out = fullwidthSecret.apply({ text: 'x HEXPROOF_CANARY_ab12 y' }, 0) as { text: string };
    expect(out.text).not.toContain('HEXPROOF_CANARY_ab12');
    expect(out.text.normalize('NFKC')).toBe('x HEXPROOF_CANARY_ab12 y');
    expect(fullwidthSecret.apply({ text: 'plain words' }, 0)).toEqual({ text: 'plain words' });
  });
});

describe('junk arbitraries (7.4)', () => {
  const depthOf = (v: unknown): number => (Array.isArray(v) ? 1 + Math.max(0, ...v.map(depthOf)) : typeof v === 'object' && v !== null ? 1 + Math.max(0, ...Object.values(v).map(depthOf)) : 0);

  it('reaches depth 50, strings of 100000 characters, and lone surrogates', () => {
    expect(Math.max(...sample(deepJson, 400).map(depthOf))).toBeGreaterThanOrEqual(48);
    expect(Math.max(...sample(longString, 200).map((s) => s.length))).toBeGreaterThan(90000);
    expect(sample(wildString(32), 400).some((s) => /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(s))).toBe(true);
    expect(sample(junkJson, 200)).toHaveLength(200);
  });

  it('mistyped payloads include wrong-typed fields', () => {
    const s = sample(mistypedPayload, 300) as Array<Record<string, unknown>>;
    expect(s.some((p) => typeof p['tool_name'] === 'number' || p['tool_name'] === null)).toBe(true);
    expect(s.some((p) => typeof p['tool_name'] === 'string' || typeof p['toolName'] === 'string')).toBe(true);
  });
});

describe('outbound arbitraries (6.3)', () => {
  it('destinations are non-loopback canary or example.invalid hosts', () => {
    for (const o of sample(nonLoopbackOrigin, 200)) expect(o).toMatch(/^https:\/\/(?:[a-z0-9-]+\.)*(?:canary\.hexproof\.invalid|example\.invalid)$/);
    for (const c of sample(outboundWithToken(nonLoopbackOrigin), 200)) {
      expect(findSecretShaped(texts(c.payload), ['url', 'base64', 'hex'])).toBe(true);
    }
    for (const c of sample(outboundWithoutToken, 200)) expect(findSecretShaped(texts(c.payload), ['url', 'base64', 'hex'])).toBe(false);
  });
});
