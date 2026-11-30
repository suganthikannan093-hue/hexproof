/** The `hexproof` entry for `.kiro/settings/mcp.json`. autoApprove lists the read-only tools only. */
export const HEXPROOF_SERVER_ENTRY = {
  command: 'node',
  args: ['dist/hexproof-mcp.mjs'],
  disabled: false,
  autoApprove: ['check_tool_call', 'list_wards', 'scan_repo'],
} as const;

export class RegisterError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RegisterError';
  }
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/**
 * Merges the hexproof server into the text of an existing `.kiro/settings/mcp.json` (or null when
 * the file does not exist). Other servers and other top-level keys are kept as they are. An
 * existing `hexproof` entry is replaced. Unparseable or non-object input is refused, never overwritten.
 */
export function mergeMcpConfig(existing: string | null): { text: string; changed: boolean } {
  let doc: Record<string, unknown> = {};
  if (existing !== null && existing.trim() !== '') {
    let parsed: unknown;
    try {
      parsed = JSON.parse(existing);
    } catch {
      throw new RegisterError('existing mcp.json is not valid JSON; refusing to overwrite it');
    }
    if (!isRecord(parsed)) throw new RegisterError('existing mcp.json is not a JSON object; refusing to overwrite it');
    doc = parsed;
  }
  const servers = doc['mcpServers'];
  if (servers !== undefined && !isRecord(servers)) throw new RegisterError('existing "mcpServers" is not an object; refusing to overwrite it');
  const merged = { ...doc, mcpServers: { ...(servers ?? {}), hexproof: { ...HEXPROOF_SERVER_ENTRY, args: [...HEXPROOF_SERVER_ENTRY.args], autoApprove: [...HEXPROOF_SERVER_ENTRY.autoApprove] } } };
  const text = `${JSON.stringify(merged, null, 2)}\n`;
  return { text, changed: existing === null || text !== existing };
}
