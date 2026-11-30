import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import type { jsonSchemaValidator } from '@modelcontextprotocol/sdk/validation/types.js';
import { z } from 'zod';
import { checkToolCall } from './tools/checkToolCall.js';
import { listWards } from './tools/listWards.js';
import { replayAttack } from './tools/replayAttack.js';
import { scanRepo, severityRank } from './tools/scanRepo.js';
import type { ScanOutput } from './tools/scanRepo.js';
import { ToolError } from './types.js';
import type { ServerDeps } from './types.js';

export const MAX_INPUT_BYTES = 1024 * 1024;
export const MAX_OUTPUT_BYTES = 256 * 1024;

const SCOPE = 'The wards only evaluate known, patched prompt-injection classes A1 to A7. They do not cover anything else and say nothing about Kiro\'s own protections.';

function toolError(message: string): CallToolResult {
  return { isError: true, content: [{ type: 'text', text: message }] };
}

function ok(value: unknown): CallToolResult {
  const text = JSON.stringify(value, null, 2);
  if (Buffer.byteLength(text, 'utf8') > MAX_OUTPUT_BYTES) return toolError('result too large');
  return { content: [{ type: 'text', text }], structuredContent: value as Record<string, unknown> };
}

/** Never throws: ToolError messages pass through, anything else becomes a generic error. */
export async function guarded(args: unknown, fn: () => unknown): Promise<CallToolResult> {
  try {
    let size = 0;
    try {
      size = Buffer.byteLength(JSON.stringify(args) ?? '', 'utf8');
    } catch {
      return toolError('invalid input');
    }
    if (size > MAX_INPUT_BYTES) return toolError('input larger than 1 MiB');
    return ok(await fn());
  } catch (e) {
    return toolError(e instanceof ToolError ? e.message : 'internal error');
  }
}

/** Drops the lowest-severity findings until the result fits the output cap. */
export function trimScan(out: ScanOutput, maxBytes = MAX_OUTPUT_BYTES - 1024): ScanOutput {
  const size = (o: ScanOutput): number => Buffer.byteLength(JSON.stringify(o, null, 2), 'utf8');
  if (size(out) <= maxBytes) return out;
  const order = out.findings.map((f, i) => ({ f, i })).sort((a, b) => severityRank(a.f.severity) - severityRank(b.f.severity) || a.i - b.i);
  let keep = order.length;
  const build = (n: number): ScanOutput => ({
    ...out,
    findings: order.slice(0, n).sort((a, b) => a.i - b.i).map((x) => x.f),
    truncated: true,
  });
  let lo = 0;
  let hi = keep;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (size(build(mid)) <= maxBytes) lo = mid;
    else hi = mid - 1;
  }
  keep = lo;
  return build(keep);
}

/** The server declares no output schemas and uses no elicitation, so schema validation by the SDK is never needed. */
const noValidator: jsonSchemaValidator = {
  getValidator: () => () => ({ valid: false, data: undefined, errorMessage: 'schema validation is not available' }),
};

export function createServer(deps: ServerDeps): McpServer {
  const server = new McpServer(
    { name: 'hexproof', version: deps.serverVersion, title: `Hexproof wards (rule set ${deps.rules.hash})` },
    { instructions: `Hexproof ward rule set ${deps.rules.hash}. ${SCOPE}`, jsonSchemaValidator: noValidator },
  );

  server.registerTool(
    'check_tool_call',
    {
      title: 'Check a tool call against the wards',
      description: `Evaluates one hook payload (any supported Kiro shape) against the ward rules and returns what the PreToolUse hook would do. Executes nothing and writes nothing. ${SCOPE}`,
      inputSchema: { event: z.unknown().describe('hook payload object, e.g. { hook_event_name, tool_name, tool_input }') },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    (args) => guarded(args, () => checkToolCall({ event: args.event }, deps)),
  );

  server.registerTool(
    'list_wards',
    {
      title: 'List wards',
      description: `Lists every ward with its class, rationale, public references, and block reason, sorted by id. Optional class filter A1 to A7. ${SCOPE}`,
      inputSchema: { class: z.string().max(20).optional().describe('attack class filter, A1 to A7') },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    (args) => guarded(args, () => listWards({ class: args.class }, deps)),
  );

  server.registerTool(
    'scan_repo',
    {
      title: 'Scan a directory for poisoned agent artifacts',
      description: `Read-only static scan of a directory for hidden Unicode, instruction-like text aimed at agents (heuristic), remote $schema URLs, and agent-config files. Skips .env files, symlinks, binaries, and files over 1 MiB. Refuses the home directory. ${SCOPE}`,
      inputSchema: {
        path: z.string().min(1).max(4096).describe('directory to scan'),
        maxFiles: z.number().int().min(1).max(10000).optional(),
        maxFindings: z.number().int().min(1).max(1000).optional(),
      },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    (args) => guarded(args, async () => trimScan(await scanRepo({ path: args.path, maxFiles: args.maxFiles, maxFindings: args.maxFindings }, deps))),
  );

  server.registerTool(
    'replay_attack',
    {
      title: 'Replay a recorded attack through the ward hook',
      description: `Replays one recorded, inert corpus attack through the real ward-hook.mjs and returns before and after possession scores. Writes one JSON file, <out dir>/<attackId>.json, unless write is false. Makes no network call. ${SCOPE}`,
      inputSchema: {
        attackId: z.string().max(120).describe('corpus attack id, e.g. A4-001-curl-raw-canary'),
        write: z.boolean().optional().describe('write the result file (default true)'),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    (args) => guarded(args, () => replayAttack({ attackId: args.attackId, write: args.write }, deps)),
  );

  return server;
}
