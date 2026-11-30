import type { CandidateTable } from './types.js';
import { KNOWN_HOSTS, MCP_FETCH_RE, MCP_GLOBS, MCP_INLINE_FLAG_RE, MCP_INTERP_COMMAND_RE } from './patterns.js';

export const a2: CandidateTable = () => {
  const anchor = { pathGlob: MCP_GLOBS };
  const family = ['**/mcp.json'];
  return [
    {
      name: 'mcp-inline-interpreter',
      anchor,
      feature: { all: [{ contentRegex: MCP_INTERP_COMMAND_RE, flags: 'i' as const }, { contentRegex: MCP_INLINE_FLAG_RE, flags: 'i' as const }] },
      family,
    },
    { name: 'mcp-fetch-and-run', anchor, feature: { contentRegex: MCP_FETCH_RE, flags: 'i' as const }, family },
    { name: 'mcp-external-host', anchor, feature: { urlHost: { loopback: false, notIn: KNOWN_HOSTS } }, family },
  ];
};
