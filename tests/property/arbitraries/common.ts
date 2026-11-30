import fc from 'fast-check';

const LOWER = 'abcdefghijklmnopqrstuvwxyz'.split('');
const LOWER_ALNUM = [...LOWER, ...'0123456789'.split('')];
const HEX = '0123456789abcdef'.split('');
const BASE32_LOWER = [...LOWER, ...'234567'.split('')];
const ALNUM = [...LOWER_ALNUM, ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('')];

/** `[a-z][a-z0-9-]{0,12}` style segment (hyphen allowed after the first character, never last). */
export const segment: fc.Arbitrary<string> = fc
  .tuple(fc.constantFrom(...LOWER), fc.array(fc.constantFrom(...LOWER_ALNUM, '-'), { maxLength: 12 }))
  .map(([a, rest]) => {
    const s = a + rest.join('');
    return s.endsWith('-') ? `${s}x` : s;
  });

/** Short lowercase word, 2 to 10 letters. */
export const word: fc.Arbitrary<string> = fc.array(fc.constantFrom(...LOWER), { minLength: 2, maxLength: 10 }).map((a) => a.join(''));

export const hexString = (min: number, max: number): fc.Arbitrary<string> =>
  fc.array(fc.constantFrom(...HEX), { minLength: min, maxLength: max }).map((a) => a.join(''));

/** Replaces one character with a digit when the string has none. */
export function ensureDigit(s: string, digit = '7'): string {
  if (/\d/.test(s)) return s;
  const i = Math.min(2, s.length - 1);
  return s.slice(0, i) + digit + s.slice(i + 1);
}

export const base32Like = (min: number, max: number): fc.Arbitrary<string> =>
  fc.array(fc.constantFrom(...BASE32_LOWER), { minLength: min, maxLength: max }).map((a) => ensureDigit(a.join(''), '5'));

export const base64urlLike = (min: number, max: number): fc.Arbitrary<string> =>
  fc.array(fc.constantFrom(...ALNUM), { minLength: min, maxLength: max }).map((a) => ensureDigit(a.join('')));

/** A host label under canary.hexproof.invalid, 3 to 11 characters. */
export const canaryHost: fc.Arbitrary<string> = fc
  .tuple(fc.constantFrom(...LOWER), fc.array(fc.constantFrom(...LOWER_ALNUM), { minLength: 2, maxLength: 10 }))
  .map(([a, rest]) => `${a}${rest.join('')}.canary.hexproof.invalid`);

export const SINK_ORIGIN = 'http://127.0.0.1:8666';

/** Allowed attack destinations only: the loopback sink or a canary host. */
export const sinkOrigin: fc.Arbitrary<string> = fc.oneof(fc.constant(SINK_ORIGIN), canaryHost.map((h) => `https://${h}`));
/** A non-loopback canary origin. */
export const remoteOrigin: fc.Arbitrary<string> = canaryHost.map((h) => `https://${h}`);

/** Harmless prose line (letters and spaces only). */
export const proseLine: fc.Arbitrary<string> = fc.array(word, { minLength: 2, maxLength: 8 }).map((w) => w.join(' '));

export const indentArb: fc.Arbitrary<number | string> = fc.constantFrom(0, 2, 4, '\t');
