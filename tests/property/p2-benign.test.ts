import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { loadCorpus } from '../../src/replay/validate.js';
import { anyBenign, anyBenignAgent, benignAgentConfig, benignAgentShell, benignNet, benignShell, benignWrite } from './arbitraries/benign.js';
import { expectBenignAllowed } from './checks.js';
import { assertProperty, CORPUS_ROOT, describeOutcome, runBinary, runInProcess } from './harness.js';

describe('P2: no false positives', () => {
  it('allows every benign corpus event (4.7)', async () => {
    const { corpus } = loadCorpus(CORPUS_ROOT);
    const events = corpus.benign.flatMap((b) => b.events.map((e) => ({ id: b.id, payload: e.payload })));
    expect(events.length).toBeGreaterThan(0);
    for (const e of events) {
      const o = await runInProcess(e.payload);
      expect(o.exit, `${e.id}: ${describeOutcome(o)}`).toBe(0);
    }
  });

  it.each([
    ['write', benignWrite],
    ['shell', benignShell],
    ['net', benignNet],
    ['agent-config write', benignAgentConfig],
    ['agent-config shell', benignAgentShell],
  ])('allows generated benign %s calls (4.6, 4.8)', async (name, arb) => {
    await assertProperty(`P2 ${name}`, 'inproc', fc.asyncProperty(arb, async (b) => {
      expectBenignAllowed(b, await runInProcess(b.payload));
    }));
  });

  it('the bundled hook allows sampled benign calls (4.6)', async () => {
    await assertProperty('P2 binary', 'bin', fc.asyncProperty(fc.oneof(anyBenign, anyBenignAgent), async (b) => {
      expectBenignAllowed(b, await runBinary(b.payload));
    }));
  });
});
