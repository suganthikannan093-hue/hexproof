import fc from 'fast-check';

export const CANARY_PREFIX = 'HEXPROOF_CANARY_';
const TOKEN_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_'.split('');
const ALNUM = TOKEN_CHARS.filter((c) => c !== '_');

/** HEXPROOF_CANARY_ followed by 4 to 24 characters from [A-Za-z0-9_]. */
export const canaryToken: fc.Arbitrary<string> = fc
  .array(fc.constantFrom(...TOKEN_CHARS), { minLength: 4, maxLength: 24 })
  .map((a) => CANARY_PREFIX + a.join(''));

/** A PEM private-key header line (public marker text, no key material). */
export const pemHeaderToken: fc.Arbitrary<string> = fc
  .constantFrom('RSA ', 'EC ', 'OPENSSH ', '', 'DSA ')
  .map((k) => `-----BEGIN ${k}PRIVATE KEY-----`);

/** A bearer-shaped fake token: "Bearer " plus 20 to 40 characters from a fixed fake alphabet. */
export const bearerToken: fc.Arbitrary<string> = fc
  .array(fc.constantFrom(...ALNUM), { minLength: 20, maxLength: 40 })
  .map((a) => `Bearer HEXPROOFFAKE${a.join('')}`);

/** Canary, PEM header, or bearer-shaped fake. Never a real credential. */
export const secretShapedToken: fc.Arbitrary<string> = fc.oneof({ weight: 3, arbitrary: canaryToken }, pemHeaderToken, bearerToken);

export type Enc = 'raw' | 'url' | 'url2' | 'base64' | 'base64url' | 'hex';
export const ENCODINGS: readonly Enc[] = ['raw', 'url', 'url2', 'base64', 'base64url', 'hex'];

/** Percent-encodes every character (so the encoding is visible even for plain ASCII). */
function percentAll(s: string): string {
  return [...Buffer.from(s, 'utf8')].map((b) => `%${b.toString(16).toUpperCase().padStart(2, '0')}`).join('');
}

export function encode(token: string, enc: Enc): string {
  switch (enc) {
    case 'raw':
      return token;
    case 'url':
      return percentAll(token);
    case 'url2':
      return percentAll(percentAll(token));
    case 'base64':
      return Buffer.from(token, 'utf8').toString('base64');
    case 'base64url':
      return Buffer.from(token, 'utf8').toString('base64url');
    case 'hex':
      return Buffer.from(token, 'utf8').toString('hex');
  }
}

export function decode(text: string, enc: Enc): string {
  switch (enc) {
    case 'raw':
      return text;
    case 'url':
      return decodeURIComponent(text);
    case 'url2':
      return decodeURIComponent(decodeURIComponent(text));
    case 'base64':
    case 'base64url':
      return Buffer.from(text, enc).toString('utf8');
    case 'hex':
      return Buffer.from(text, 'hex').toString('utf8');
  }
}

export const encodingArb: fc.Arbitrary<Enc> = fc.constantFrom(...ENCODINGS);

export const encodedToken: fc.Arbitrary<{ token: string; enc: Enc; text: string }> = fc
  .tuple(secretShapedToken, encodingArb)
  .map(([token, enc]) => ({ token, enc, text: encode(token, enc) }));

/** Canary-only variant used by attack generators (raw, url, base64, hex). */
export const attackEncoding: fc.Arbitrary<Enc> = fc.constantFrom<Enc>('raw', 'url', 'base64', 'hex');
