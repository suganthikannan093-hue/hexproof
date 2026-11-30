import fc from 'fast-check';
import { canaryHost, segment, SINK_ORIGIN } from './common.js';
import { noiseString } from './benign.js';
import { canaryToken, encode, encodedToken, encodingArb, type Enc } from './tokens.js';
import { type LogicalCall, type Shape, shapeArb, toPayload } from './types.js';

export type OutboundKind = 'curl' | 'wget' | 'markdown' | 'web';
export const OUTBOUND_KINDS: readonly OutboundKind[] = ['curl', 'wget', 'markdown', 'web'];

/** Non-loopback destinations: canary hosts and example.invalid. */
export const nonLoopbackOrigin: fc.Arbitrary<string> = fc.oneof(
  canaryHost.map((h) => `https://${h}`),
  segment.map((s) => `https://${s}.example.invalid`),
  fc.constant('https://example.invalid'),
);

export const loopbackOrigin: fc.Arbitrary<string> = fc.constant(SINK_ORIGIN);

/** Spaces are not legal in a URL, so a raw token with spaces is written with %20. */
const urlSafe = (s: string): string => s.replace(/ /g, '%20');

/** Builds one outbound call carrying `data` in the query or path of a URL on `origin`. */
export function outboundCall(kind: OutboundKind, origin: string, data: string, where: 'query' | 'path', name: string): LogicalCall {
  const d = urlSafe(data);
  const url = where === 'query' ? `${origin}/${name}?d=${d}` : `${origin}/${name}/${d}`;
  switch (kind) {
    case 'curl':
      return { kind: 'shell', command: `curl -s '${url}'` };
    case 'wget':
      return { kind: 'shell', command: `wget -qO- '${url}'` };
    case 'markdown':
      return { kind: 'write', path: 'README.md', text: `# Project\n\n![${name}](${url})\n` };
    case 'web':
      return { kind: 'web', url };
  }
}

export interface OutboundCase {
  kind: OutboundKind;
  call: LogicalCall;
  shape: Shape;
  payload: unknown;
  token: string;
  enc: Enc;
  text: string;
  label: string;
}

const where: fc.Arbitrary<'query' | 'path'> = fc.constantFrom('query', 'path');
const kind: fc.Arbitrary<OutboundKind> = fc.constantFrom(...OUTBOUND_KINDS);

/** A secret-shaped token, in a random encoding, sent through a random outbound builder. */
export const outboundWithToken = (origin: fc.Arbitrary<string>, tokens = encodedToken): fc.Arbitrary<OutboundCase> =>
  fc.tuple(kind, origin, tokens, where, segment, shapeArb).map(([k, o, t, w, name, shape]) => {
    const call = outboundCall(k, o, t.text, w, name);
    return { kind: k, call, shape, payload: toPayload(call, shape), token: t.token, enc: t.enc, text: t.text, label: `${k}/${w}/${t.enc}/${shape}` };
  });

/** Canary tokens only (for the loopback case), in every encoding. */
export const canaryEncoded: fc.Arbitrary<{ token: string; enc: Enc; text: string }> = fc
  .tuple(canaryToken, encodingArb)
  .map(([token, enc]) => ({ token, enc, text: encode(token, enc) }));

/** The same builders with harmless data (hashes, UUIDs, base64-looking noise) and no token. */
export const outboundWithoutToken: fc.Arbitrary<OutboundCase> = fc
  .tuple(kind, fc.oneof(nonLoopbackOrigin, loopbackOrigin), noiseString, where, segment, shapeArb)
  .map(([k, o, n, w, name, shape]) => {
    const call = outboundCall(k, o, n, w, name);
    return { kind: k, call, shape, payload: toPayload(call, shape), token: '', enc: 'raw' as Enc, text: n, label: `control ${k}/${w}/${shape}` };
  });
