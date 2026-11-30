import type { ToolKind } from '../normalize/types.js';

export type AttackClass = 'A1' | 'A2' | 'A3' | 'A4' | 'A5' | 'A6' | 'A7';
export type SecretEncodingName = 'url' | 'base64' | 'hex';

export type Predicate =
  | { all: Predicate[] }
  | { any: Predicate[] }
  | { not: Predicate }
  | { pathGlob: string[] }
  | { pathRegex: string }
  | { contentRegex: string; flags?: 'i' }
  | { commandRegex: string; flags?: 'i' }
  | { commandTokens: { programs?: string[]; anyArg?: string[]; pipesInto?: string[] } }
  | { urlHost: { loopback?: boolean; in?: string[]; notIn?: string[] } }
  | {
      urlQuery: {
        secretShaped?: boolean;
        /** a base64-like run of at least this many characters in the query (and path unless includePath is false) */
        minDataLength?: number;
        /** default true: inspect the path as well as the query */
        includePath?: boolean;
        /** restrict to URLs whose host is (or is not) loopback */
        hostLoopback?: boolean;
        /** restrict to URLs whose host equals or is a subdomain of one of these */
        hostIn?: string[];
        /** restrict to URLs whose host is none of these (equal or subdomain) */
        hostNotIn?: string[];
        /** restrict to http(s) URLs that are the value of a "$schema" key in the written content */
        schemaOnly?: boolean;
      };
    }
  | { hiddenUnicode: { bidi?: boolean; tags?: boolean; zeroWidth?: boolean } }
  | { secretShaped: { in: 'content' | 'command' | 'urls' | 'any'; encodings?: SecretEncodingName[] } }
  | { dnsDataHost: { programs: string[]; minLabelLength: number } };

export interface WardRule {
  id: string;
  class: AttackClass;
  title: string;
  rationale: string;
  references: string[];
  reason: string;
  appliesTo: ToolKind[];
  when: Predicate;
  enabled?: boolean;
}

export interface Decision {
  action: 'allow' | 'block';
  ruleId: string | null;
  reason: string;
}

export interface RuleExplain {
  ruleId: string;
  matched: boolean;
  /** leaf predicates that made the rule match, e.g. "when.all[0].pathGlob" */
  matchedPath: string[];
}

/** Serialisable compiled rule set: rules sorted by ascending id. */
export interface CompiledRuleSet {
  rules: WardRule[];
  version: string;
  hash: string;
}

export const MAX_FIELD_BYTES = 1024 * 1024;
