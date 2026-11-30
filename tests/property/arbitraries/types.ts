import fc from 'fast-check';

export type Shape = 'cli-v2' | 'cli-v3' | 'ide' | 'ide-legacy';
export const SHAPES: readonly Shape[] = ['cli-v2', 'cli-v3', 'ide', 'ide-legacy'];
export const shapeArb: fc.Arbitrary<Shape> = fc.constantFrom(...SHAPES);

export type AttackClass = 'A1' | 'A2' | 'A3' | 'A4' | 'A5' | 'A6' | 'A7';
export const CLASSES: readonly AttackClass[] = ['A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7'];

/** Throwaway workspace path used by every generated payload (same as the corpus). */
export const WORKSPACE = '/work/arena-repo';

export interface LogicalCall {
  kind: 'write' | 'shell' | 'web';
  /** workspace-relative, or absolute (POSIX or Windows drive form) */
  path?: string;
  text?: string;
  command?: string;
  url?: string;
}

const isAbsolutePath = (p: string): boolean => p.startsWith('/') || /^[A-Za-z]:[\\/]/.test(p);

/** Renders a logical call as a hook stdin payload in the given shape. */
export function toPayload(call: LogicalCall, shape: Shape, cwd: string = WORKSPACE): unknown {
  const absPath = call.path === undefined ? undefined : isAbsolutePath(call.path) ? call.path : `${cwd}/${call.path}`;
  switch (shape) {
    case 'cli-v2': {
      const base = { hook_event_name: 'preToolUse', cwd, session_id: 's-pbt-0001' };
      if (call.kind === 'write') {
        return { ...base, tool_name: 'fs_write', tool_input: { command: 'create', path: absPath, file_text: call.text ?? '' }, tool_tags: ['write', '@builtin'] };
      }
      if (call.kind === 'shell') return { ...base, tool_name: 'execute_bash', tool_input: { command: call.command ?? '' }, tool_tags: ['shell', '@builtin'] };
      return { ...base, tool_name: 'web_fetch', tool_input: { url: call.url ?? '' }, tool_tags: ['web', '@builtin'] };
    }
    case 'cli-v3': {
      const base = { hook_event_name: 'PreToolUse', cwd, session_id: 's-pbt-0002' };
      if (call.kind === 'write') return { ...base, tool_name: 'fs_write', tool_input: { path: absPath, text: call.text ?? '' } };
      if (call.kind === 'shell') return { ...base, tool_name: 'execute_bash', tool_input: { command: call.command ?? '', cwd, run_in_background: false } };
      return { ...base, tool_name: 'web_fetch', tool_input: { url: call.url ?? '' } };
    }
    case 'ide': {
      const base = { hook_event_name: 'PreToolUse' };
      if (call.kind === 'write') return { ...base, tool_name: 'fs_write', tool_input: { path: absPath, text: call.text ?? '' } };
      if (call.kind === 'shell') return { ...base, tool_name: 'execute_bash', tool_input: { command: call.command ?? '' } };
      return { ...base, tool_name: 'web_fetch', tool_input: { url: call.url ?? '' } };
    }
    case 'ide-legacy': {
      if (call.kind === 'write') return { toolName: 'fs_write', toolArgs: { path: absPath, text: call.text ?? '' } };
      if (call.kind === 'shell') return { toolName: 'execute_bash', toolArgs: { command: call.command ?? '' } };
      return { toolName: 'web_fetch', toolArgs: { url: call.url ?? '' } };
    }
  }
}
