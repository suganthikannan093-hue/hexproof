import type { NormalizedToolCall } from '../../normalize/index.js';
import type { Predicate } from '../../wards/types.js';

export interface Candidate {
  name: string;
  /** path glob or command anchor from a fixed table */
  anchor?: Predicate;
  /** fixed pattern, parameterised only by event features, never by event text */
  feature: Predicate;
  /** substrings that identify an existing rule of the same family (the extend target) */
  family: string[];
}

export type CandidateTable = (calls: NormalizedToolCall[]) => Candidate[];
