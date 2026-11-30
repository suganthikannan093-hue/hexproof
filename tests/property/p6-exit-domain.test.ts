import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { anyAttack } from './arbitraries/attack.js';
import { anyBenign } from './arbitraries/benign.js';
import { junkJson, junkStdin } from './arbitraries/junk.js';
import { assertProperty, describeOutcome, runBinary, runInProcess, type HookOutcome } from './harness.js';

const enc = (s: string): Uint8Array => new TextEncoder().encode(s);

/** Throws unless the outcome follows the hook contract: exit 0 with no output, or exit 2 with one HEXPROOF BLOCKED line. */
function expectContract(o: HookOutcome, what: string): void {
  if (o.stdout !== '') throw new Error(`${what}: stdout is not empty`);
  if (o.exit === 0 && o.stderr !== '') throw new Error(`${what}: allow wrote to stderr: ${describeOutcome(o)}`);
  if (o.exit === 2 && !/^HEXPROOF BLOCKED \[[^\]\n]+\] [^\n]*\n$/.test(o.stderr)) throw new Error(`${what}: block is not one HEXPROOF BLOCKED line: ${describeOutcome(o)}`);
}

const RESERVED = new Set(['tool_name', 'toolName', 'hook_event_name', 'hookEventName']);
const isJson = (s: string): boolean => {
  try {
    JSON.parse(s);
    return true;
  } catch {
    return false;
  }
};

describe('P6: exit code domain', () => {
  it('returns 0 or 2 for any bytes, text, or JSON, with a contract-conforming outcome (8.1)', async () => {
    await assertProperty('P6 junk', 'inproc', fc.asyncProperty(junkStdin, async (bytes) => {
      expectContract(await runInProcess(bytes), 'junk stdin');
    }));
  });

  it('returns 0 or 2 for serialised jsonValue (8.1)', async () => {
    await assertProperty('P6 jsonValue', 'inproc', fc.asyncProperty(junkJson, async (v) => {
      expectContract(await runInProcess(enc(JSON.stringify(v) ?? 'null')), 'json value');
    }));
  });

  it('returns 0 or 2 with the contract for generated attacks and benign calls (8.1)', async () => {
    await assertProperty('P6 generated', 'inproc', fc.asyncProperty(fc.oneof(anyAttack, anyBenign), async (c) => {
      expectContract(await runInProcess(c.payload), c.label);
    }));
  });

  it('blocks text that is not valid JSON with HXP-MALFORMED (8.3)', async () => {
    await assertProperty('P6 not json', 'inproc', fc.asyncProperty(fc.string({ maxLength: 100 }).filter((s) => !isJson(s)), async (s) => {
      const o = await runInProcess(enc(s));
      if (o.exit !== 2 || o.ruleId !== 'HXP-MALFORMED') throw new Error(`expected HXP-MALFORMED: ${describeOutcome(o)}`);
    }));
  });

  it('blocks valid JSON that is not an object with HXP-MALFORMED (8.4)', async () => {
    const nonObject = fc.jsonValue().filter((v) => typeof v !== 'object' || v === null || Array.isArray(v));
    await assertProperty('P6 non-object', 'inproc', fc.asyncProperty(nonObject, async (v) => {
      const o = await runInProcess(enc(JSON.stringify(v)));
      if (o.exit !== 2 || o.ruleId !== 'HXP-MALFORMED') throw new Error(`expected HXP-MALFORMED: ${describeOutcome(o)}`);
    }));
  });

  it('blocks an object with no tool name with HXP-MALFORMED (8.4)', async () => {
    const keys = fc.string({ maxLength: 8 }).filter((k) => !RESERVED.has(k));
    await assertProperty('P6 no tool name', 'inproc', fc.asyncProperty(fc.dictionary(keys, fc.jsonValue({ maxDepth: 2 }), { maxKeys: 5 }), async (d) => {
      const o = await runInProcess({ ...d, hook_event_name: 'PreToolUse' });
      if (o.exit !== 2 || o.ruleId !== 'HXP-MALFORMED') throw new Error(`expected HXP-MALFORMED: ${describeOutcome(o)}`);
    }));
  });

  it('blocks input over 4 MiB with HXP-LIMIT (8.5)', async () => {
    await assertProperty('P6 limit', 'inproc', fc.asyncProperty(fc.integer({ min: 1, max: 4096 }), async (extra) => {
      const o = await runInProcess(new Uint8Array(4 * 1024 * 1024 + extra).fill(0x20));
      if (o.exit !== 2 || o.ruleId !== 'HXP-LIMIT') throw new Error(`expected HXP-LIMIT: ${describeOutcome(o)}`);
    }), { numRuns: 3 });
  });

  it('blocks with HXP-TIMEOUT when stdin never closes (8.6)', async () => {
    await assertProperty('P6 timeout', 'inproc', fc.asyncProperty(fc.integer({ min: 5, max: 40 }), async (ms) => {
      const o = await runInProcess(enc('{}'), { hang: true, stdinTimeoutMs: ms });
      if (o.exit !== 2 || o.ruleId !== 'HXP-TIMEOUT') throw new Error(`expected HXP-TIMEOUT: ${describeOutcome(o)}`);
    }), { numRuns: 5 });
  });

  it('allows non-PreToolUse events even when the payload would be blocked (8.7)', async () => {
    const events = fc.constantFrom('PostToolUse', 'postToolUse', 'UserPromptSubmit', 'Stop', 'SessionStart', 'PostFileSave', 'agentSpawn');
    await assertProperty('P6 other events', 'inproc', fc.asyncProperty(anyAttack, events, async (a, ev) => {
      const o = await runInProcess({ ...(a.payload as Record<string, unknown>), hook_event_name: ev });
      if (o.exit !== 0) throw new Error(`${a.label} with event ${ev} was not allowed: ${describeOutcome(o)}`);
    }));
  });

  it('the bundled hook keeps the contract and matches the in-process hook on sampled inputs (8.2)', async () => {
    const inputs = fc.oneof(
      junkStdin,
      anyAttack.map((a) => enc(JSON.stringify(a.payload))),
      anyBenign.map((b) => enc(JSON.stringify(b.payload))),
    );
    await assertProperty('P6 binary', 'bin', fc.asyncProperty(inputs, async (bytes) => {
      const bin = await runBinary(bytes);
      expectContract(bin, 'binary');
      const inproc = await runInProcess(bytes);
      if (bin.exit !== inproc.exit || bin.stderr !== inproc.stderr) throw new Error(`binary [${describeOutcome(bin)}] differs from in-process [${describeOutcome(inproc)}]`);
    }));
  });

  it('the bundled hook blocks stdin over 4 MiB (8.5)', async () => {
    const o = await runBinary(new Uint8Array(4 * 1024 * 1024 + 10).fill(0x20));
    expect(o.exit).toBe(2);
    expect(o.ruleId).toBe('HXP-LIMIT');
  });
});
