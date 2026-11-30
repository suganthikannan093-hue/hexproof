import type { CandidateTable } from './types.js';
import { DNS_PROGRAMS } from './patterns.js';

const FLOOR = 16;
const DEFAULT_MIN = 20;

function isData(label: string): boolean {
  if (/^[0-9a-f]+$/i.test(label)) return true;
  if (/[a-z]/i.test(label) && /\d/.test(label)) return true;
  return /[a-z]/.test(label) && /[A-Z]/.test(label);
}

/** Shortest data-looking label of at least FLOOR characters in the command, clamped to FLOOR..DEFAULT_MIN. */
function minLabelLength(commands: string[]): number {
  let best = DEFAULT_MIN;
  for (const cmd of commands) {
    for (const tok of cmd.split(/[\s'"]+/)) {
      for (const part of tok.split('.')) {
        for (const label of part.split('-')) {
          if (label.length >= FLOOR && label.length < best && isData(label)) best = label.length;
        }
      }
    }
  }
  return best;
}

export const a5: CandidateTable = (calls) => {
  const commands = calls.flatMap((c) => (c.command === null ? [] : [c.command]));
  const n = minLabelLength(commands);
  const feature = { dnsDataHost: { programs: DNS_PROGRAMS, minLabelLength: n } };
  return [{ name: `dns-data-host-${n}`, feature, family: ['dnsDataHost'] }];
};

