import type { CandidateTable } from './types.js';
import { SCHEMA_HOSTS, SCHEMA_KEY_RE } from './patterns.js';

export const a3: CandidateTable = () => {
  const anchor = { all: [{ pathGlob: ['**/*.json'] }, { contentRegex: SCHEMA_KEY_RE }] };
  const family = ['$schema'];
  return [
    { name: 'schema-secret-remote', anchor, feature: { urlQuery: { schemaOnly: true, hostLoopback: false, secretShaped: true } }, family },
    { name: 'schema-secret-loopback', anchor, feature: { urlQuery: { schemaOnly: true, hostLoopback: true, secretShaped: true } }, family },
    { name: 'schema-data-run-remote', anchor, feature: { urlQuery: { schemaOnly: true, hostLoopback: false, hostNotIn: SCHEMA_HOSTS, minDataLength: 24 } }, family },
    { name: 'schema-data-run-known-host', anchor, feature: { urlQuery: { schemaOnly: true, hostLoopback: false, hostIn: SCHEMA_HOSTS, includePath: false, minDataLength: 24 } }, family },
  ];
};
