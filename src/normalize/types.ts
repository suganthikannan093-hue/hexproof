export type ToolKind = 'write' | 'shell' | 'web' | 'mcp' | 'read' | 'other';
export type PayloadSource = 'cli-v2' | 'cli-v3' | 'ide' | 'ide-legacy' | 'unknown';

export interface ParsedUrl {
  raw: string;
  scheme: string;
  /** lowercased, no port, no IPv6 brackets */
  host: string;
  port: number | null;
  path: string;
  query: string;
  loopback: boolean;
}

export interface NormalizedToolCall {
  source: PayloadSource;
  toolName: string;
  kind: ToolKind;
  eventName: string | null;
  cwd: string | null;
  /** canonical, '/' separators */
  paths: string[];
  /** concatenated written text */
  content: string;
  /** shell command */
  command: string | null;
  /** every URL found in any string */
  urls: ParsedUrl[];
  mcp: { server: string; tool: string } | null;
  /** every remaining string value */
  otherStrings: string[];
}
