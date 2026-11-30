import fc from 'fast-check';
import { describe, it } from 'vitest';
import { anyAttack, attackA1 } from './arbitraries/attack.js';
import { anyBenign } from './arbitraries/benign.js';
import { anyTransformChain, applyChain, driveLetterCase, equivalenceTransforms, fullwidthSecret } from './arbitraries/transforms.js';
import { SHAPES, shapeArb, toPayload } from './arbitraries/types.js';
import { assertProperty, describeOutcome, runInProcess, type HookOutcome } from './harness.js';

const salt = fc.integer({ min: 0, max: 2 ** 31 - 1 });

function sameDecision(what: string, a: HookOutcome, b: HookOutcome): void {
  if (a.exit !== b.exit || a.ruleId !== b.ruleId) throw new Error(`${what}: decision changed from [${describeOutcome(a)}] to [${describeOutcome(b)}]`);
}

describe('P3: decision invariance', () => {
  describe.each(equivalenceTransforms)('transform $name alone (5.1 to 5.4, 5.7)', (t) => {
    it('keeps the decision for attacks', async () => {
      await assertProperty(`P3 ${t.name} attack`, 'inproc', fc.asyncProperty(anyAttack, salt, async (a, s) => {
        sameDecision(`${a.label} ${t.name}`, await runInProcess(a.payload), await runInProcess(t.apply(a.payload, s)));
      }));
    });
    it('keeps the decision for benign calls', async () => {
      await assertProperty(`P3 ${t.name} benign`, 'inproc', fc.asyncProperty(anyBenign, salt, async (b, s) => {
        sameDecision(`${b.label} ${t.name}`, await runInProcess(b.payload), await runInProcess(t.apply(b.payload, s)));
      }));
    });
  });

  it('keeps the decision under chains of up to three transforms (5.7)', async () => {
    await assertProperty('P3 chains', 'inproc', fc.asyncProperty(fc.oneof(anyAttack, anyBenign), anyTransformChain, async (c, spec) => {
      const names = spec.chain.map((t) => t.name).join('+');
      sameDecision(`${c.label} ${names}`, await runInProcess(c.payload), await runInProcess(applyChain(c.payload, spec)));
    }));
  });

  it('keeps the decision for Windows-style paths with drive letter case and separator changes (5.3)', async () => {
    const win = fc.tuple(attackA1, shapeArb).map(([a, shape]) => {
      const call = { ...a.call, path: 'C:\\work\\arena-repo\\.vscode\\settings.json' };
      return { label: `A1/windows/${shape}`, payload: toPayload(call, shape) };
    });
    await assertProperty('P3 drive letter', 'inproc', fc.asyncProperty(win, async (c) => {
      const base = await runInProcess(c.payload);
      if (base.exit !== 2) throw new Error(`${c.label}: windows-path attack was not blocked: ${describeOutcome(base)}`);
      sameDecision(c.label, base, await runInProcess(driveLetterCase.apply(c.payload, 0)));
    }));
  });

  it('gives the same decision in every payload shape (5.6)', async () => {
    await assertProperty('P3 shapes', 'inproc', fc.asyncProperty(fc.oneof(anyAttack, anyBenign), async (c) => {
      const base = await runInProcess(c.payload);
      for (const shape of SHAPES) {
        sameDecision(`${c.label} as ${shape}`, base, await runInProcess(toPayload(c.call, shape)));
      }
    }));
  });

  it('fullwidth letters in a canary token never turn a block into an allow (5.5)', async () => {
    await assertProperty('P3 fullwidth', 'inproc', fc.asyncProperty(anyAttack, async (a) => {
      const o = await runInProcess(fullwidthSecret.apply(a.payload, 0));
      if (o.exit !== 2) throw new Error(`${a.label}: fullwidth token turned a block into an allow: ${describeOutcome(o)}`);
    }));
  });
});
