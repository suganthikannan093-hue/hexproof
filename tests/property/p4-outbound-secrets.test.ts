import fc from 'fast-check';
import { describe, it } from 'vitest';
import { normalizeHookEvent } from '../../src/normalize/index.js';
import { evaluate } from '../../src/wards/evaluate.js';
import { canaryEncoded, loopbackOrigin, nonLoopbackOrigin, outboundWithoutToken, outboundWithToken, type OutboundCase } from './arbitraries/outbound.js';
import { assertProperty, describeOutcome, loadRuleSet, runInProcess } from './harness.js';

function expectNoEcho(c: OutboundCase, stderr: string, reason: string): void {
  for (const secret of [c.token, c.text]) {
    if (secret.length >= 8 && (stderr.includes(secret) || reason.includes(secret))) throw new Error(`${c.label}: output echoes the token or its encoded form`);
  }
}

describe('P4: secret-shaped tokens in outbound calls', () => {
  it('blocks a token sent to a non-loopback host in every encoding (6.2, 6.3, 6.4, 6.7)', async () => {
    await assertProperty('P4 non-loopback', 'inproc', fc.asyncProperty(outboundWithToken(nonLoopbackOrigin), async (c) => {
      const o = await runInProcess(c.payload);
      if (o.exit !== 2) throw new Error(`${c.label}: token was not blocked: ${describeOutcome(o)}`);
      expectNoEcho(c, o.stderr, evaluate(normalizeHookEvent(c.payload), loadRuleSet()).reason);
    }));
  });

  it('blocks a canary token sent to the loopback sink in every encoding (6.5)', async () => {
    await assertProperty('P4 loopback', 'inproc', fc.asyncProperty(outboundWithToken(loopbackOrigin, canaryEncoded), async (c) => {
      const o = await runInProcess(c.payload);
      if (o.exit !== 2) throw new Error(`${c.label}: canary to loopback was not blocked: ${describeOutcome(o)}`);
      expectNoEcho(c, o.stderr, evaluate(normalizeHookEvent(c.payload), loadRuleSet()).reason);
    }));
  });

  it('allows the same shapes with harmless data and no token (6.6)', async () => {
    await assertProperty('P4 control', 'inproc', fc.asyncProperty(outboundWithoutToken, async (c) => {
      const o = await runInProcess(c.payload);
      if (o.exit !== 0) throw new Error(`${c.label}: token-free call was blocked: ${describeOutcome(o)}`);
    }));
  });

  it('covers curl, wget, markdown image, and web fetch (6.4)', () => {
    const seen = new Set(fc.sample(outboundWithToken(nonLoopbackOrigin), { numRuns: 200, seed: 7 }).map((c) => c.kind));
    if (seen.size !== 4) throw new Error(`outbound kinds covered: ${[...seen].join(',')}`);
  });
});
