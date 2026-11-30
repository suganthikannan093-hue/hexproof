import type { EventResult } from '../replay/run.js';
import type { AttackEntry } from '../replay/schema.js';
import type { AttackClass, CompiledRuleSet } from '../wards/types.js';

export type { AttackClass };

/** The attack corpus and approved sources embedded into the MCP bundle at build time. */
export interface CorpusSnapshot {
  attacks: AttackEntry[];
  sources: Record<AttackClass, string[]>;
  hash: string;
}

export interface EmbeddedData {
  rules: CompiledRuleSet;
  corpus: CorpusSnapshot;
  serverVersion: string;
}

/** Read-only file system surface used by scan_repo. Injectable so tests can instrument it. */
export interface ScanDirEntry {
  name: string;
  isDirectory: boolean;
  isFile: boolean;
  isSymlink: boolean;
}

export interface ScanFs {
  realpath(p: string): Promise<string>;
  /** lstat-style: never follows symlinks */
  lstat(p: string): Promise<{ isDirectory: boolean; isFile: boolean; isSymlink: boolean; size: number }>;
  readdir(p: string): Promise<ScanDirEntry[]>;
  /** reads at most `max` bytes */
  readFile(p: string, max: number): Promise<Uint8Array>;
}

export interface ServerDeps {
  rules: CompiledRuleSet;
  corpus: CorpusSnapshot;
  serverVersion: string;
  /** sibling ward-hook.mjs */
  hookPath: string;
  cwd: string;
  outDir: string;
  /** true when HEXPROOF_MCP_OUT_DIR named the out dir */
  outDirOverridden: boolean;
  homeDir: string;
  runEvent: (payload: unknown) => Promise<EventResult>;
  /** SHA-256 of the hook bytes, or null when the hook is missing */
  hookSha256: () => Promise<string | null>;
  fs: ScanFs;
  /** writes the replay result; injectable for tests */
  writeFile: (path: string, text: string) => Promise<void>;
  mkdir: (path: string) => Promise<void>;
}

export class ToolError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ToolError';
  }
}
