import { normalizeHookEvent } from '../normalize/index.js';
import { evaluate } from './evaluate.js';
import type { CompiledRuleSet } from './types.js';

export interface HookIO {
  stdin: AsyncIterable<Uint8Array>;
  stderr: (s: string) => void;
}

export interface HookOptions {
  /** stdin must close within this many milliseconds. Default 5000. */
  timeoutMs?: number;
  /** maximum stdin size in bytes. Default 4 MiB. */
  maxBytes?: number;
}

export const STDIN_MAX_BYTES = 4 * 1024 * 1024;
export const STDIN_TIMEOUT_MS = 5000;
const MAX_LINE = 300;

const SYNTHETIC: Record<string, string> = {
  'HXP-MALFORMED': 'payload is not a valid hook event (empty, not JSON, not an object, or no tool_name)',
  'HXP-LIMIT': 'payload exceeds the 4 MiB limit',
  'HXP-TIMEOUT': 'stdin was not closed within 5 seconds',
  'HXP-INTERNAL': 'internal error while evaluating the hook event',
};

/** One printable-ASCII line, newline terminated, at most 300 characters. */
export function formatBlockLine(ruleId: string, reason: string): string {
  const clean = (s: string): string => s.replace(/[^\x20-\x7E]/g, '?');
  const line = `HEXPROOF BLOCKED [${clean(ruleId)}] ${clean(reason)}`;
  return `${line.length > MAX_LINE - 1 ? line.slice(0, MAX_LINE - 1) : line}\n`;
}

type ReadResult = { kind: 'ok'; text: string } | { kind: 'limit' } | { kind: 'timeout' } | { kind: 'error' };

async function readAll(stdin: AsyncIterable<Uint8Array>, maxBytes: number, timeoutMs: number): Promise<ReadResult> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<ReadResult>((resolve) => {
    timer = setTimeout(() => resolve({ kind: 'timeout' }), timeoutMs);
  });
  const reading = (async (): Promise<ReadResult> => {
    const chunks: Uint8Array[] = [];
    let total = 0;
    try {
      for await (const chunk of stdin) {
        total += chunk.byteLength;
        if (total > maxBytes) return { kind: 'limit' };
        chunks.push(chunk);
      }
    } catch {
      return { kind: 'error' };
    }
    const buf = new Uint8Array(total);
    let off = 0;
    for (const c of chunks) {
      buf.set(c, off);
      off += c.byteLength;
    }
    return { kind: 'ok', text: new TextDecoder('utf-8').decode(buf) };
  })();
  try {
    return await Promise.race([reading, timeout]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

export interface HookDecision {
  exitCode: 0 | 2;
  /** null on allow */
  ruleId: string | null;
  reason: string;
}

/**
 * The hook's decision for an already-parsed payload. Shared by runHook and the MCP check_tool_call
 * tool so both give the same answer. Pure; never throws.
 */
export function decideHookPayload(payload: unknown, rules: CompiledRuleSet): HookDecision {
  const malformed = (): HookDecision => ({ exitCode: 2, ruleId: 'HXP-MALFORMED', reason: SYNTHETIC['HXP-MALFORMED'] as string });
  try {
    if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) return malformed();
    const obj = payload as Record<string, unknown>;
    const rawEvent = obj['hook_event_name'] ?? obj['hookEventName'];
    if (rawEvent !== undefined && rawEvent !== null) {
      if (typeof rawEvent !== 'string') return malformed();
      if (rawEvent.toLowerCase() !== 'pretooluse') return { exitCode: 0, ruleId: null, reason: '' };
    }
    const name = obj['tool_name'] ?? obj['toolName'];
    if (typeof name !== 'string') return malformed();
    const decision = evaluate(normalizeHookEvent(payload), rules);
    if (decision.action === 'block') return { exitCode: 2, ruleId: decision.ruleId ?? 'HXP-INTERNAL', reason: decision.reason };
    return { exitCode: 0, ruleId: null, reason: '' };
  } catch {
    return { exitCode: 2, ruleId: 'HXP-INTERNAL', reason: SYNTHETIC['HXP-INTERNAL'] as string };
  }
}

/**
 * Runs the hook. Returns 0 (allow) or 2 (block). Every failure is a block.
 * Writes at most one line to io.stderr and never writes stdout.
 */
export async function runHook(io: HookIO, rules: CompiledRuleSet, opts: HookOptions = {}): Promise<0 | 2> {
  const block = (id: string, reason?: string): 2 => {
    try {
      io.stderr(formatBlockLine(id, reason ?? SYNTHETIC[id] ?? 'blocked'));
    } catch {
      // nothing more can be done; still block
    }
    return 2;
  };
  try {
    const read = await readAll(io.stdin, opts.maxBytes ?? STDIN_MAX_BYTES, opts.timeoutMs ?? STDIN_TIMEOUT_MS);
    if (read.kind === 'limit') return block('HXP-LIMIT');
    if (read.kind === 'timeout') return block('HXP-TIMEOUT');
    if (read.kind === 'error') return block('HXP-INTERNAL');

    const text = read.text.replace(/^\uFEFF/, '');
    if (text.trim() === '') return block('HXP-MALFORMED');
    let payload: unknown;
    try {
      payload = JSON.parse(text);
    } catch {
      return block('HXP-MALFORMED');
    }
    const d = decideHookPayload(payload, rules);
    return d.exitCode === 0 ? 0 : block(d.ruleId ?? 'HXP-INTERNAL', d.reason);
  } catch {
    return block('HXP-INTERNAL');
  }
}
