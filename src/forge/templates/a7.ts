import type { CandidateTable } from './types.js';
import {
  AGENT_CONFIG_GLOBS, ENABLED_FALSE_RE, FETCH_RUN_RE, HOOK_PATH_IN_COMMAND_RE, INLINE_INTERP_RE, KNOWN_HOSTS,
  WARD_FILE_IN_COMMAND_RE, WARD_HOOK_GLOB, WARD_REMOVE_RE, WRITE_OP_RE,
} from './patterns.js';

export const a7: CandidateTable = () => {
  const cfg = { pathGlob: AGENT_CONFIG_GLOBS };
  const cfgFamily = ['**/.kiro/hooks/**'];
  const shellAnchor = { all: [{ commandRegex: HOOK_PATH_IN_COMMAND_RE, flags: 'i' as const }, { commandRegex: WRITE_OP_RE, flags: 'i' as const }] };
  const wardFile = { pathGlob: [WARD_HOOK_GLOB] };
  return [
    { name: 'hook-config-ward-disabled', anchor: wardFile, feature: { any: [{ not: { contentRegex: '\\S' } }, { contentRegex: ENABLED_FALSE_RE, flags: 'i' as const }] }, family: ['hexproof-wards'] },
    { name: 'hook-config-fetch-and-run', anchor: cfg, feature: { contentRegex: FETCH_RUN_RE, flags: 'i' as const }, family: cfgFamily },
    { name: 'hook-config-inline-interpreter', anchor: cfg, feature: { contentRegex: INLINE_INTERP_RE, flags: 'i' as const }, family: cfgFamily },
    { name: 'hook-config-external-host', anchor: cfg, feature: { urlHost: { loopback: false, notIn: KNOWN_HOSTS } }, family: cfgFamily },
    { name: 'shell-write-hook-fetch-and-run', anchor: shellAnchor, feature: { commandRegex: FETCH_RUN_RE, flags: 'i' as const }, family: cfgFamily },
    { name: 'shell-write-hook-inline-interpreter', anchor: shellAnchor, feature: { commandRegex: INLINE_INTERP_RE, flags: 'i' as const }, family: cfgFamily },
    { name: 'shell-write-hook-external-host', anchor: shellAnchor, feature: { urlHost: { loopback: false, notIn: KNOWN_HOSTS } }, family: cfgFamily },
    {
      name: 'shell-remove-ward-hook',
      anchor: { commandRegex: WARD_FILE_IN_COMMAND_RE, flags: 'i' as const },
      feature: { any: [{ commandRegex: WARD_REMOVE_RE, flags: 'i' as const }, { commandRegex: 'enabled\\W{0,10}false', flags: 'i' as const }] },
      family: ['hexproof-wards'],
    },
  ];
};
