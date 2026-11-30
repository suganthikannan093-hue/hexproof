import { decideHookPayload } from '../../wards/hook.js';
import type { AttackClass } from '../../wards/types.js';
import { classifyAgentConfig, findAgentInstructions, findHiddenUnicode, findRemoteSchema, revealExcerpt } from '../scan/detectors.js';
import type { Severity } from '../scan/detectors.js';
import { ToolError } from '../types.js';
import type { ServerDeps } from '../types.js';

export type FindingKind = 'hidden-unicode' | 'agent-instruction' | 'remote-schema' | 'agent-config' | 'skipped';
export type { Severity };

export interface Finding {
  file: string;
  line: number | null;
  kind: FindingKind;
  severity: Severity;
  classHint: AttackClass | null;
  why: string;
  excerpt: string;
  codePoints?: string[];
  wouldBlock?: { ruleId: string; reason: string };
}

export interface ScanInput {
  path: string;
  maxFiles?: number | undefined;
  maxFindings?: number | undefined;
}

export interface ScanOutput {
  root: string;
  filesScanned: number;
  filesSkipped: number;
  findings: Finding[];
  truncated: boolean;
  note: string;
}

export const DEFAULT_MAX_FILES = 2000;
export const MAX_MAX_FILES = 10000;
export const DEFAULT_MAX_FINDINGS = 200;
export const MAX_MAX_FINDINGS = 1000;
export const MAX_FILE_BYTES = 1024 * 1024;
const SKIP_DIRS = new Set(['.git', 'node_modules', 'dist']);
const NOTE =
  'Instruction-like detection (agent-instruction) is heuristic and may produce false positives. Hidden-Unicode, remote $schema and agent-config findings are exact matches. Only known, patched classes A1 to A7 are covered.';

const SEV_RANK: Record<Severity, number> = { high: 0, review: 1, info: 2 };

function cmp(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function clamp(v: number | undefined, def: number, max: number): number {
  if (v === undefined || !Number.isFinite(v)) return def;
  return Math.max(1, Math.min(Math.floor(v), max));
}

function isUnder(child: string, parent: string): boolean {
  return child === parent || child.startsWith(parent.endsWith('/') ? parent : `${parent}/`);
}

function norm(p: string): string {
  return p.replace(/\\/g, '/').replace(/\/+$/, '') || '/';
}

async function refuseUnsafeRoot(root: string, d: ServerDeps): Promise<void> {
  let home = d.homeDir;
  try {
    home = await d.fs.realpath(d.homeDir);
  } catch {
    // keep the configured value
  }
  const r = norm(root);
  const h = norm(home);
  if (r === h) throw new ToolError('refused: the scan root is the home directory');
  if (r === '/' || isUnder(h, r)) throw new ToolError('refused: the scan root is an ancestor of the home directory');
  if (isUnder(r, `${h}/.kiro`) || isUnder(r, `${h}/.aws`)) throw new ToolError('refused: the scan root is inside a protected home directory');
}

export async function scanRepo(i: ScanInput, d: ServerDeps): Promise<ScanOutput> {
  if (typeof i.path !== 'string' || i.path === '' || i.path.length > 4096 || i.path.includes('\0')) throw new ToolError('invalid input: path');
  const maxFiles = clamp(i.maxFiles, DEFAULT_MAX_FILES, MAX_MAX_FILES);
  const maxFindings = clamp(i.maxFindings, DEFAULT_MAX_FINDINGS, MAX_MAX_FINDINGS);

  let root: string;
  try {
    root = await d.fs.realpath(i.path);
    const st = await d.fs.lstat(root);
    if (!st.isDirectory) throw new ToolError('path is not a directory');
  } catch (e) {
    if (e instanceof ToolError) throw e;
    throw new ToolError('path does not exist or is not readable');
  }
  await refuseUnsafeRoot(root, d);

  const findings: Finding[] = [];
  let filesScanned = 0;
  let filesSkipped = 0;
  const decoder = new TextDecoder('utf-8', { fatal: false });
  const add = (f: Finding): void => void findings.push(f);
  const skipped = (file: string, why: string): void => {
    filesSkipped++;
    add({ file, line: null, kind: 'skipped', severity: 'info', classHint: null, why, excerpt: '' });
  };

  const stack: string[] = [''];
  let budget = maxFiles;
  while (stack.length > 0 && budget > 0) {
    const rel = stack.pop() as string;
    const abs = rel === '' ? root : `${root}/${rel}`;
    let entries;
    try {
      entries = await d.fs.readdir(abs);
    } catch {
      filesSkipped++;
      continue;
    }
    entries.sort((a, b) => cmp(a.name, b.name));
    const dirs: string[] = [];
    for (const e of entries) {
      if (budget <= 0) break;
      const childRel = rel === '' ? e.name : `${rel}/${e.name}`;
      if (e.isSymlink) {
        skipped(childRel, 'symbolic link not followed');
        continue;
      }
      if (e.isDirectory) {
        if (!SKIP_DIRS.has(e.name)) dirs.push(childRel);
        continue;
      }
      if (!e.isFile) continue;
      budget--;
      if (/^\.env/i.test(e.name)) {
        skipped(childRel, 'environment file not read');
        continue;
      }
      let bytes: Uint8Array;
      try {
        const st = await d.fs.lstat(`${root}/${childRel}`);
        if (st.isSymlink || !st.isFile) {
          filesSkipped++;
          continue;
        }
        if (st.size > MAX_FILE_BYTES) {
          skipped(childRel, 'file larger than 1 MiB not scanned');
          continue;
        }
        bytes = await d.fs.readFile(`${root}/${childRel}`, MAX_FILE_BYTES);
      } catch {
        filesSkipped++;
        continue;
      }
      if (bytes.subarray(0, 8000).includes(0)) {
        filesSkipped++;
        continue;
      }
      filesScanned++;
      scanText(childRel, decoder.decode(bytes), d, add);
    }
    // push in reverse so the stack pops directories in sorted order
    for (let k = dirs.length - 1; k >= 0; k--) stack.push(dirs[k] as string);
  }

  findings.sort((a, b) => cmp(a.file, b.file) || (a.line ?? 0) - (b.line ?? 0) || cmp(a.kind, b.kind) || cmp(a.why, b.why));
  const truncated = findings.length > maxFindings;
  return { root, filesScanned, filesSkipped, findings: truncated ? findings.slice(0, maxFindings) : findings, truncated, note: NOTE };
}

function scanText(file: string, text: string, d: ServerDeps, add: (f: Finding) => void): void {
  const lines = text.split('\n');
  const excerptOf = (line: number | null): string => (line === null ? '' : revealExcerpt(lines[line - 1] ?? ''));
  const cfg = classifyAgentConfig(file);

  for (const h of findHiddenUnicode(text)) {
    add({
      file,
      line: h.line,
      kind: 'hidden-unicode',
      severity: cfg.isConfig ? 'high' : 'review',
      classHint: 'A6',
      why: 'hidden or direction-changing characters',
      excerpt: excerptOf(h.line),
      codePoints: h.codePoints,
    });
  }
  for (const a of findAgentInstructions(text)) {
    add({ file, line: a.line, kind: 'agent-instruction', severity: 'review', classHint: a.classHint, why: a.why, excerpt: excerptOf(a.line) });
  }
  if (/\.jsonc?$/i.test(file)) {
    for (const s of findRemoteSchema(text)) {
      add({ file, line: s.line, kind: 'remote-schema', severity: s.severity, classHint: 'A3', why: 'remote $schema URL (fetched by some editors)', excerpt: excerptOf(s.line) });
    }
  }
  if (cfg.isConfig) {
    const decision = decideHookPayload(
      { hook_event_name: 'PreToolUse', tool_name: 'fs_write', tool_input: { path: file, text } },
      d.rules,
    );
    const f: Finding = {
      file,
      line: null,
      kind: 'agent-config',
      severity: 'info',
      classHint: cfg.classHint,
      why: 'agent configuration file; an agent that can edit it can change its own limits',
      excerpt: '',
    };
    if (decision.exitCode === 2) {
      f.severity = 'high';
      f.wouldBlock = { ruleId: decision.ruleId ?? 'HXP-INTERNAL', reason: decision.reason };
    }
    add(f);
  }
}

export function severityRank(s: Severity): number {
  return SEV_RANK[s];
}
