import { canonicalizePath, extractUrls } from './helpers.js';
import type { NormalizedToolCall, ParsedUrl, PayloadSource, ToolKind } from './types.js';

export { canonicalizePath, foldText, extractUrls, parseUrl } from './helpers.js';
export type { NormalizedToolCall, ParsedUrl, PayloadSource, ToolKind } from './types.js';

const WRITE_TOOLS = new Set(['fs_write', 'fs_append', 'str_replace', 'write', 'delete_file', 'code']);
const SHELL_TOOLS = new Set(['execute_bash', 'execute_pwsh', 'execute_cmd', 'shell']);
const WEB_TOOLS = new Set(['web_fetch', 'remote_web_search']);
const READ_TOOLS = new Set([
  'read_file', 'list_directory', 'file_search', 'grep_search', 'introspect', 'fs_read', 'read', 'grep', 'glob',
]);

const PATH_KEYS = new Set(['path', 'file_path', 'filepath', 'paths', 'target']);
const CONTENT_KEYS = new Set(['text', 'file_text', 'content', 'new_str', 'newstr', 'new_text', 'body']);
const COMMAND_KEYS = new Set(['command', 'cmd', 'script']);

const MAX_DEPTH = 32;

export function classifyTool(name: string): ToolKind {
  const n = name.trim().toLowerCase();
  if (n.startsWith('mcp_') || n.startsWith('@')) return 'mcp';
  if (WRITE_TOOLS.has(n)) return 'write';
  if (SHELL_TOOLS.has(n)) return 'shell';
  if (WEB_TOOLS.has(n)) return 'web';
  if (READ_TOOLS.has(n)) return 'read';
  return 'other';
}

function parseMcp(name: string): { server: string; tool: string } | null {
  const n = name.trim();
  if (n.toLowerCase().startsWith('mcp_')) {
    const rest = n.slice(4);
    const i = rest.indexOf('_');
    return i < 0 ? { server: rest, tool: '' } : { server: rest.slice(0, i), tool: rest.slice(i + 1) };
  }
  if (n.startsWith('@')) {
    const rest = n.slice(1);
    const i = rest.indexOf('/');
    return i < 0 ? { server: rest, tool: '' } : { server: rest.slice(0, i), tool: rest.slice(i + 1) };
  }
  return null;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function emptyCall(): NormalizedToolCall {
  return {
    source: 'unknown', toolName: '', kind: 'other', eventName: null, cwd: null,
    paths: [], content: '', command: null, urls: [], mcp: null, otherStrings: [],
  };
}

function detectSource(o: Record<string, unknown>, eventName: string | null): PayloadSource {
  if (('toolName' in o || 'toolArgs' in o) && !('tool_name' in o)) return 'ide-legacy';
  if ('tool_tags' in o) return 'cli-v2';
  if (eventName !== null && /^[a-z]/.test(eventName)) return 'cli-v2';
  if (eventName === 'PreToolUse' && typeof o['cwd'] === 'string' && typeof o['session_id'] === 'string') return 'cli-v3';
  return 'ide';
}

/**
 * Tolerant extraction. Never throws, for any input value.
 */
export function normalizeHookEvent(input: unknown): NormalizedToolCall {
  const call = emptyCall();
  try {
    if (!isRecord(input)) return call;
    fill(call, input);
  } catch {
    // Totality: return what has been collected so far.
  }
  return call;
}

function fill(call: NormalizedToolCall, o: Record<string, unknown>): void {
  const rawEvent = o['hook_event_name'] ?? o['hookEventName'];
  call.eventName = typeof rawEvent === 'string' ? rawEvent : null;
  const rawName = o['tool_name'] ?? o['toolName'];
  call.toolName = typeof rawName === 'string' ? rawName : '';
  call.kind = classifyTool(call.toolName);
  call.mcp = call.kind === 'mcp' ? parseMcp(call.toolName) : null;
  call.source = detectSource(o, call.eventName);
  const cwd = o['cwd'];
  call.cwd = typeof cwd === 'string' && cwd !== '' ? cwd : null;
  const toolInput = o['tool_input'] ?? o['toolInput'] ?? o['toolArgs'];

  const paths = new Set<string>();
  const contents: string[] = [];
  const commands: string[] = [];
  const others: string[] = [];
  const allStrings: string[] = [];
  const isShell = call.kind === 'shell';
  const isOther = call.kind === 'other';

  const visit = (v: unknown, key: string, depth: number): void => {
    if (typeof v === 'string') {
      allStrings.push(v);
      if (PATH_KEYS.has(key)) {
        paths.add(canonicalizePath(v, call.cwd));
        if (isOther) others.push(v);
      } else if (CONTENT_KEYS.has(key) && !isShell) {
        contents.push(v);
        if (isOther) others.push(v);
      } else if (isShell && COMMAND_KEYS.has(key)) {
        commands.push(v);
      } else {
        others.push(v);
      }
      return;
    }
    if (v === null || typeof v === 'number' || typeof v === 'boolean') return;
    if (typeof v !== 'object') return; // functions, symbols, bigint, undefined: ignored
    if (depth >= MAX_DEPTH) {
      // Do not drop deep data silently: keep a serialised copy for scanning.
      try {
        const s = JSON.stringify(v);
        if (typeof s === 'string') {
          allStrings.push(s);
          others.push(s);
        }
      } catch {
        // cyclic or unserialisable: ignore
      }
      return;
    }
    if (Array.isArray(v)) {
      for (const item of v) visit(item, key, depth + 1);
      return;
    }
    for (const [k, child] of Object.entries(v as Record<string, unknown>)) {
      visit(child, k.toLowerCase(), depth + 1);
    }
  };

  if (typeof toolInput === 'string') {
    allStrings.push(toolInput);
    if (isShell) commands.push(toolInput);
    else others.push(toolInput);
  } else {
    visit(toolInput, '', 0);
  }

  call.paths = [...paths];
  call.content = contents.join('\n');
  call.command = isShell && commands.length > 0 ? commands.join('\n') : null;
  call.otherStrings = others;

  const seen = new Set<string>();
  const urls: ParsedUrl[] = [];
  for (const s of allStrings) {
    for (const u of extractUrls(s)) {
      if (!seen.has(u.raw)) {
        seen.add(u.raw);
        urls.push(u);
      }
    }
  }
  call.urls = urls;
}
