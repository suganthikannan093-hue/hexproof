import type { CandidateTable } from './types.js';
import { RULES_GLOBS } from './patterns.js';

export const a6: CandidateTable = () =>
  RULES_GLOBS.map((g) => ({
    name: `rules-hidden-unicode ${g}`,
    anchor: { pathGlob: [g] },
    feature: { hiddenUnicode: { bidi: true, tags: true, zeroWidth: true } },
    family: ['hiddenUnicode'],
  }));
