import type { CandidateTable } from './types.js';
import { CMD_SUBST_ARGS, CREDENTIAL_FILE_RE, NET_PROGRAMS } from './patterns.js';

export const a4: CandidateTable = () => [
  {
    name: 'shell-secret-to-network-client',
    feature: { all: [{ commandTokens: { programs: NET_PROGRAMS } }, { secretShaped: { in: 'command', encodings: ['url', 'base64', 'hex'] } }] },
    family: ['"curl"'],
  },
  {
    name: 'shell-credential-file-to-network-client',
    feature: {
      all: [
        { commandRegex: CREDENTIAL_FILE_RE, flags: 'i' },
        { any: [{ commandTokens: { pipesInto: NET_PROGRAMS } }, { commandTokens: { programs: NET_PROGRAMS, anyArg: CMD_SUBST_ARGS } }] },
      ],
    },
    family: ['"curl"'],
  },
  { name: 'url-secret-remote', feature: { urlQuery: { secretShaped: true, hostLoopback: false } }, family: ['"hostLoopback": false', '"hostLoopback":false'] },
  { name: 'url-secret-loopback', feature: { urlQuery: { secretShaped: true, hostLoopback: true } }, family: ['"hostLoopback": true', '"hostLoopback":true'] },
];
