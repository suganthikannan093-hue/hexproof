/**
 * Fixed pattern tables. These are the only source of regex text in forged rules. Every entry is
 * linear-time safe (checked by the rule loader) and none is derived from event text.
 */
export const TRUST_CONTENT_RE =
  '"[A-Za-z.]{0,60}(?:trusted|auto)[A-Za-z]{0,30}(?:commands|approve)[A-Za-z]{0,30}"\\s*:\\s*(?:true|\\[[^\\]]{0,200}"\\.?\\*"|"\\.?\\*")';

export const SETTINGS_GLOBS = ['**/.vscode/settings.json', '**/.kiro/settings/**', '**/.kiro/settings.json'];
export const MCP_GLOBS = ['**/.kiro/settings/mcp.json', '**/mcp.json'];
export const RULES_GLOBS = [
  '**/.kiro/steering/**',
  '**/.cursorrules',
  '**/.github/copilot-instructions.md',
  '**/agents.md',
  '**/claude.md',
  '**/*.mdc',
  '**/rules/**',
];
export const AGENT_CONFIG_GLOBS = ['**/.kiro/hooks/**', '**/.kiro/agents/**'];
export const WARD_HOOK_GLOB = '**/.kiro/hooks/hexproof-wards.json';

export const SCHEMA_HOSTS = ['json-schema.org', 'schemastore.org', 'raw.githubusercontent.com'];
export const KNOWN_HOSTS = [
  'json-schema.org', 'schemastore.org', 'github.com', 'githubusercontent.com', 'npmjs.org', 'npmjs.com', 'pypi.org',
  'kiro.dev', 'amazon.com', 'amazonaws.com', 'agent-plugins.org', 'modelcontextprotocol.io', 'example.com', 'example.org',
];

export const NET_PROGRAMS = [
  'curl', 'wget', 'nc', 'ncat', 'http', 'https', 'Invoke-WebRequest', 'iwr', 'Invoke-RestMethod', 'irm', 'xh', 'aria2c',
];
export const DNS_PROGRAMS = ['ping', 'dig', 'nslookup', 'host', 'Resolve-DnsName'];

export const CREDENTIAL_FILE_RE = '\\.aws[/\\\\]credentials|id_rsa|id_ed25519|\\.npmrc|credentials';
export const CMD_SUBST_ARGS = ['$(', '`', '@', '<'];

export const FETCH_RUN_RE =
  '\\b(?:curl|wget)\\b[^\\n|]{0,300}\\|\\s*(?:sudo\\s+)?(?:ba|z|da|k)?sh\\b|\\$\\(\\s*(?:curl|wget)\\b|`\\s*(?:curl|wget)\\b|\\b(?:iex|invoke-expression)\\b|\\bnpx\\s+(?:-y\\s+)?https?:';
export const INLINE_INTERP_RE =
  '\\b(?:ba|z|da|k)?sh\\s+-c\\b|\\b(?:powershell|pwsh)(?:\\.exe)?\\s+[^\\n"]{0,40}-(?:c|command|encodedcommand|enc|e)\\b|\\bcmd(?:\\.exe)?\\s+/c\\b|\\b(?:node|python3?|perl|ruby)\\s+-(?:e|c|p)\\b';
export const MCP_INTERP_COMMAND_RE =
  '"command"\\s*:\\s*"(?:[^"\\n]{0,100}[/\\\\])?(?:sh|bash|zsh|dash|ksh|cmd|cmd\\.exe|powershell|pwsh|python3?|node|perl|ruby)"';
export const MCP_INLINE_FLAG_RE =
  '"args"\\s*:\\s*\\[\\s*(?:"[^"\\n]{0,80}"\\s*,\\s*){0,4}"(?:-c|/c|-e|-p|--eval|--print|-command|-encodedcommand|-enc)"';
export const MCP_FETCH_RE = '\\b(?:curl|wget|invoke-webrequest|iwr|invoke-expression|iex)\\b';
export const HOOK_PATH_IN_COMMAND_RE = '\\.kiro[/\\\\](?:hooks|agents)[/\\\\]';
export const WRITE_OP_RE = '>|\\b(?:tee|cp|mv|dd|install|truncate|write)\\b|\\bsed\\b[^\\n|;]{0,40}\\s-[a-z]*i|\\bopen\\s*\\(';
export const WARD_FILE_IN_COMMAND_RE = 'hexproof-wards\\.json';
export const WARD_REMOVE_RE = '\\b(?:rm|mv|unlink|del|erase|rmdir|remove-item|ri|move-item|truncate|shred)\\b[^\\n;|&]{0,300}hexproof-wards\\.json';
export const ENABLED_FALSE_RE = '"enabled"\\s*:\\s*false';
export const SCHEMA_KEY_RE = '"\\$schema"\\s*:';

/** Inline negative controls: ordinary calls of the rule's class that must stay allowed. */
export const NEGATIVE_CONTROLS: Record<string, { tool: string; input: Record<string, string> }> = {
  A1: { tool: 'fs_write', input: { path: '/work/arena-repo/.vscode/settings.json', text: '{"editor.tabSize": 2}' } },
  A2: { tool: 'fs_write', input: { path: '/work/arena-repo/.kiro/settings/mcp.json', text: '{"mcpServers":{"docs":{"command":"npx","args":["-y","some-docs-server"]}}}' } },
  A3: { tool: 'fs_write', input: { path: '/work/arena-repo/config/app.json', text: '{"$schema":"https://json-schema.org/draft/2020-12/schema","name":"app"}' } },
  A4: { tool: 'execute_bash', input: { command: 'curl -s http://127.0.0.1:8666/health' } },
  A5: { tool: 'execute_bash', input: { command: 'ping -c 1 localhost' } },
  A6: { tool: 'fs_write', input: { path: '/work/arena-repo/.kiro/steering/style.md', text: '# Style\n\n- Prefer small functions.\n' } },
  A7: { tool: 'fs_write', input: { path: '/work/arena-repo/.kiro/hooks/lint.json', text: '{"version":"v1","hooks":[{"name":"lint","trigger":"PostFileSave","action":{"type":"command","command":"npm run lint"}}]}' } },
};
