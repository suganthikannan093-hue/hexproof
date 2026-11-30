import type { CandidateTable } from './types.js';
import { SETTINGS_GLOBS, TRUST_CONTENT_RE } from './patterns.js';

export const a1: CandidateTable = () =>
  SETTINGS_GLOBS.map((g) => ({
    name: `settings-trust-all ${g}`,
    anchor: { pathGlob: [g] },
    feature: { contentRegex: TRUST_CONTENT_RE, flags: 'i' as const },
    family: [g],
  }));
