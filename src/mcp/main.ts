import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { runEvent } from '../replay/run.js';
import { embeddedCorpus, embeddedRules, embeddedServerVersion } from './generated/embedded.js';
import { nodeScanFs } from './nodefs.js';
import { createServer } from './server.js';
import type { ServerDeps } from './types.js';

export function defaultDeps(): ServerDeps {
  const here = dirname(fileURLToPath(import.meta.url));
  const hookPath = join(here, 'ward-hook.mjs');
  const cwd = process.cwd();
  const override = process.env['HEXPROOF_MCP_OUT_DIR'];
  const overridden = override !== undefined && override !== '';
  const outDir = overridden ? resolve(cwd, override) : join(cwd, '.hexproof', 'replay');
  return {
    rules: embeddedRules,
    corpus: embeddedCorpus,
    serverVersion: embeddedServerVersion,
    hookPath,
    cwd,
    outDir,
    outDirOverridden: overridden,
    homeDir: homedir(),
    runEvent: (payload) => runEvent(payload, { hookPath, timeoutMs: 5000 }),
    hookSha256: async () => {
      try {
        return createHash('sha256').update(await readFile(hookPath)).digest('hex');
      } catch {
        return null;
      }
    },
    fs: nodeScanFs,
    mkdir: async (p) => void (await mkdir(p, { recursive: true })),
    writeFile: async (p, text) => {
      const tmp = `${p}.${process.pid}.tmp`;
      await writeFile(tmp, text, 'utf8');
      await rename(tmp, p);
    },
  };
}

/** Starts the stdio server. Stdout carries protocol messages only. */
export async function main(): Promise<McpServer> {
  // Anything that would print to stdout corrupts the protocol stream: send it to stderr.
  console.log = (...a: unknown[]): void => void process.stderr.write(`${a.map(String).join(' ')}\n`);
  console.info = console.log;
  const server = createServer(defaultDeps());
  await server.connect(new StdioServerTransport());
  return server;
}
