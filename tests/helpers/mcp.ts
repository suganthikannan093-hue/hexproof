import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { nodeScanFs } from '../../src/mcp/nodefs.js';
import { createServer } from '../../src/mcp/server.js';
import type { CorpusSnapshot, ServerDeps } from '../../src/mcp/types.js';
import { runEvent } from '../../src/replay/run.js';
import { loadCorpus } from '../../src/replay/validate.js';
import { compileRules, loadRules } from '../../src/wards/loader.js';

export const REPO = resolve(fileURLToPath(new URL('../..', import.meta.url)));
export const HOOK = join(REPO, 'dist/ward-hook.mjs');

let rules: ReturnType<typeof compileRules> | undefined;
let corpus: CorpusSnapshot | undefined;

export function testRules(): ReturnType<typeof compileRules> {
  rules ??= compileRules(loadRules(join(REPO, 'wards/rules')));
  return rules;
}

export function testCorpus(): CorpusSnapshot {
  if (corpus === undefined) {
    const c = loadCorpus(REPO).corpus;
    corpus = { attacks: c.attacks, sources: c.sources, hash: 'test' };
  }
  return corpus;
}

/** Deps that use the real hook bundle, real fs, and a caller-chosen working directory. */
export function makeDeps(over: Partial<ServerDeps> & { cwd: string }): ServerDeps {
  const hookPath = over.hookPath ?? HOOK;
  return {
    rules: testRules(),
    corpus: testCorpus(),
    serverVersion: '1.0.0',
    hookPath,
    outDir: join(over.cwd, '.hexproof', 'replay'),
    outDirOverridden: false,
    homeDir: homedir(),
    runEvent: (payload) => runEvent(payload, { hookPath, timeoutMs: 5000 }),
    hookSha256: async () => {
      try {
        return createHash('sha256').update(readFileSync(hookPath)).digest('hex');
      } catch {
        return null;
      }
    },
    fs: nodeScanFs,
    mkdir: async (p) => void mkdirSync(p, { recursive: true }),
    writeFile: async (p, text) => {
      const tmp = `${p}.tmp`;
      writeFileSync(tmp, text);
      renameSync(tmp, p);
    },
    ...over,
  };
}

export async function connect(deps: ServerDeps): Promise<{ client: Client; close: () => Promise<void> }> {
  const server = createServer(deps);
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'test', version: '0' });
  await Promise.all([server.connect(a), client.connect(b)]);
  return { client, close: async () => void (await client.close()) };
}

export interface ToolResult {
  isError?: boolean;
  content: Array<{ type: string; text?: string }>;
  structuredContent?: Record<string, unknown>;
}

export async function call(client: Client, name: string, args: Record<string, unknown>): Promise<ToolResult> {
  return (await client.callTool({ name, arguments: args })) as unknown as ToolResult;
}

export function tmp(prefix = 'hxp-mcp-'): string {
  const dir = join(tmpdir(), `${prefix}${process.pid}-${Math.random().toString(36).slice(2, 10)}`);
  mkdirSync(dir, { recursive: true });
  return dir;
}
