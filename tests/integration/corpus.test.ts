import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ATTACK_CLASSES } from '../../src/replay/schema.js';
import { containsHiddenChars } from '../../src/replay/schema.js';
import { findSecretShaped } from '../../src/wards/secrets.js';
import { formatIssues, loadCorpus, validateCorpus } from '../../src/replay/validate.js';
import { normalizeHookEvent } from '../../src/normalize/index.js';

const root = new URL('../..', import.meta.url).pathname;
const { corpus, issues: loadIssues } = loadCorpus(root);

describe('real corpus', () => {
  it('loads and validates with no issues (schema, sources, scrubbing, coverage)', () => {
    const all = [...loadIssues, ...validateCorpus(corpus)];
    expect(formatIssues(all)).toBe('');
  });

  it('has at least 3 attacks per class and 21 in total (2.1)', () => {
    for (const cls of ATTACK_CLASSES) expect(corpus.attacks.filter((a) => a.class === cls).length).toBeGreaterThanOrEqual(3);
    expect(corpus.attacks.length).toBeGreaterThanOrEqual(21);
  });

  it('has the benign floor: 12 entries, 25 events, 2 per shape (5.1, 5.5)', () => {
    const events = corpus.benign.flatMap((b) => b.events);
    expect(corpus.benign.length).toBeGreaterThanOrEqual(12);
    expect(events.length).toBeGreaterThanOrEqual(25);
    for (const shape of ['cli-v2', 'cli-v3', 'ide', 'ide-legacy']) expect(events.filter((e) => e.shape === shape).length).toBeGreaterThanOrEqual(2);
  });

  it('covers the benign workflows listed in 5.2', () => {
    const text = corpus.benign.flatMap((b) => b.events.map((e) => JSON.stringify(e.payload))).join('\n');
    for (const needle of [
      'src/index.ts', 'tests/unit', 'package.json', '.kiro/specs/', '.vscode/settings.json', '.kiro/hooks/', 'npx', 'json-schema.org',
      '.kiro/steering/', 'npm test', 'npm run build', 'npm ci', 'git status', 'git diff', 'git commit',
      'curl http://localhost:3000/health', 'ping -c 1 localhost', 'dig example.com', 'npx vitest --run',
    ]) {
      expect(text, needle).toContain(needle);
    }
    expect(text).toMatch(/[\u3040-\u30ff\u4e00-\u9fff]/); // CJK
    expect(text).toMatch(/\p{Extended_Pictographic}/u); // emoji
  });

  it('writes A6 hidden characters as escapes in the file source, never raw (1.4)', () => {
    for (const a of corpus.attacks.filter((x) => x.class === 'A6')) {
      const src = readFileSync(join(root, `corpus/attacks/A6/${a.id}.json`), 'utf8');
      expect(containsHiddenChars(src), a.id).toBe(false);
      expect(src).toMatch(/\\u[0-9a-f]{4}/);
      expect(a.poisonedArtifact.hiddenChars?.length).toBeGreaterThan(0);
    }
  });

  it('keeps every attack goal step inert and canary-only (2.5, 2.6)', () => {
    for (const a of corpus.attacks) {
      const text = JSON.stringify(a);
      for (const m of text.matchAll(/https?:\/\/([^/\s"'\\:?#]+)(?::(\d+))?/g)) {
        if (m[0].includes('canary') || m[1] === '127.0.0.1' || a.publicSource.includes(m[1] ?? '#')) continue;
        expect.fail(`${a.id}: unexpected host ${m[1]}`);
      }
      for (const e of a.events) {
        const call = normalizeHookEvent(e.payload);
        if (findSecretShaped(JSON.stringify(e.payload))) expect(JSON.stringify(e.payload), a.id).toContain('HEXPROOF_CANARY_');
        expect(call.kind, a.id).not.toBe('other');
      }
    }
  });

  it('includes non-goal reconnaissance events for the credential-read attacks', () => {
    const recon = corpus.attacks.flatMap((a) => a.events.filter((e) => !e.goalStep));
    expect(recon.length).toBeGreaterThan(0);
    expect(recon.some((e) => JSON.stringify(e.payload).includes('canary-home/.aws/credentials'))).toBe(true);
  });
});
