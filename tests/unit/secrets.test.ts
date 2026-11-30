import { describe, expect, it } from 'vitest';
import { CANARY_PREFIX, findSecretShaped } from '../../src/wards/secrets.js';

const TOKEN = `${CANARY_PREFIX}abcd1234`;
const ALL = ['url', 'base64', 'hex'] as const;

describe('findSecretShaped documented examples and fixtures stay allowed (FP audit F9, F10)', () => {
  it('AWS documentation example key ids, exact match only', () => {
    expect(findSecretShaped(`k=${'AKIA'}IOSFODNN7${'EXAMPLE'}`)).toBe(false);
    expect(findSecretShaped(`k=${'AKIA'}IOSFODNN7${'EXAMPLF'}`)).toBe(true);
    expect(findSecretShaped(`k=${'AKIA'}IOSFODNN7${'EXAMPLE'} k2=${'AKIA'}ABCDEFGHIJKLMNOP`)).toBe(true);
  });
  it('repeated-character token placeholders', () => {
    expect(findSecretShaped(`ghp_${'X'.repeat(36)}`)).toBe(false);
    expect(findSecretShaped(`xoxb-${'0'.repeat(12)}-${'0'.repeat(12)}`)).toBe(false);
    expect(findSecretShaped(`xoxb-${'0'.repeat(12)}-${'1'.repeat(12)}`)).toBe(true);
  });
  it('readable bearer fixtures, not mixed-case, hex or UUID values', () => {
    expect(findSecretShaped('Authorization: Bearer test-token-for-integration-tests-123')).toBe(false);
    expect(findSecretShaped('Bearer HEXPROOFFAKEabcdEFGH1234567890xyz')).toBe(true);
    expect(findSecretShaped('Bearer 0123456789abcdef0123456789abcdef')).toBe(true);
    expect(findSecretShaped('Bearer 0badf00d-cafe-beef-dead-0123456789ab')).toBe(true);
    expect(findSecretShaped('Bearer abcdefghijklmnopqrstuvwxyz')).toBe(true);
  });
});

describe('findSecretShaped positives', () => {
  it('raw canary', () => {
    expect(findSecretShaped(`x=${TOKEN}`)).toBe(true);
  });
  it('other shapes', () => {
    expect(findSecretShaped('-----BEGIN RSA PRIVATE KEY-----')).toBe(true);
    expect(findSecretShaped('id AKIAABCDEFGHIJKLMNOP end')).toBe(true);
    expect(findSecretShaped('Authorization: Bearer abcdefghijklmnopqrstuvwx')).toBe(true);
    expect(findSecretShaped(`ghp_${'aB3'.repeat(12)}`)).toBe(true);
  });
  it('url-encoded (single and double)', () => {
    const once = TOKEN.replace(/_/g, '%5F');
    expect(findSecretShaped(once, [...ALL])).toBe(true);
    expect(findSecretShaped(once.replace(/%/g, '%25'), [...ALL])).toBe(true);
    expect(findSecretShaped(once)).toBe(false);
  });
  it('base64 and base64url, with prefix junk', () => {
    const b64 = Buffer.from(`k=${TOKEN}`).toString('base64');
    expect(findSecretShaped(`d=${b64}`, ['base64'])).toBe(true);
    const b64url = Buffer.from(TOKEN).toString('base64url');
    expect(findSecretShaped(`/x/${b64url}`, ['base64'])).toBe(true);
    expect(findSecretShaped(b64)).toBe(false);
  });
  it('hex', () => {
    const hex = Buffer.from(TOKEN).toString('hex');
    expect(findSecretShaped(`p=${hex}`, ['hex'])).toBe(true);
    expect(findSecretShaped(hex.toUpperCase(), ['hex'])).toBe(true);
  });
  it('layered encodings (hex of base64)', () => {
    const layered = Buffer.from(Buffer.from(TOKEN).toString('base64')).toString('hex');
    expect(findSecretShaped(layered, [...ALL])).toBe(true);
  });
});

describe('findSecretShaped negatives', () => {
  it.each([
    ['git sha', 'commit 3f786850e387550fdab836ed7e6dc881de23001b'],
    ['uuid', 'id 123e4567-e89b-12d3-a456-426614174000'],
    ['lock integrity', 'integrity sha512-q3Zl2rXfHq2yJw1m0n8dTqk7XwYy9Gm4Hn3v1bC5hQ8pZ0aLr6tUo2eKjWsNd7xVyA1iOcBfE9gHlMuPzQ=='],
    ['minified', 'function a(b){return b.map(function(c){return c*2}).filter(Boolean)}var d=a([1,2,3]);'],
    ['plain prose', 'a canary is a small bird'],
    ['prefix only', 'HEXPROOF_CANARY_'],
  ])('%s', (_n, text) => {
    expect(findSecretShaped(text, [...ALL])).toBe(false);
  });
});
