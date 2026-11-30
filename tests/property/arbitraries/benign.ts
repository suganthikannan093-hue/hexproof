import fc from 'fast-check';
import { hexString, proseLine, segment, word } from './common.js';
import { type LogicalCall, type Shape, shapeArb, toPayload } from './types.js';

export interface GeneratedBenign {
  call: LogicalCall;
  shape: Shape;
  payload: unknown;
  label: string;
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'.split('');
const LETTERS = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');

const b64Run = (min: number, max: number): fc.Arbitrary<string> => fc.array(fc.constantFrom(...B64), { minLength: min, maxLength: max }).map((a) => a.join(''));

const uuid: fc.Arbitrary<string> = fc
  .tuple(hexString(8, 8), hexString(4, 4), hexString(4, 4), hexString(4, 4), hexString(12, 12))
  .map((p) => p.join('-'));

const longIdentifier: fc.Arbitrary<string> = fc
  .array(fc.tuple(fc.constantFrom(...LETTERS.slice(26)), word), { minLength: 4, maxLength: 8 })
  .map((parts) => parts.map(([a, w]) => a + w).join(''));

/** Strings that look like data but are not secrets: SHAs, UUIDs, integrity hashes, long identifiers, base64-looking runs. */
export const noiseString: fc.Arbitrary<string> = fc.oneof(
  hexString(40, 40),
  hexString(64, 64),
  uuid,
  b64Run(86, 86).map((s) => `sha512-${s}==`),
  b64Run(43, 43).map((s) => `sha256-${s}=`),
  longIdentifier,
  b64Run(40, 90),
);

const unicodeBit: fc.Arbitrary<string> = fc.constantFrom('café', 'naïve', 'Ωmega', 'ñandú', '日本語', '中文', '한국어', '🎉', '😀', '✅');

const identifier: fc.Arbitrary<string> = fc.tuple(word, fc.nat(99)).map(([w, n]) => `${w}${n}`);

const codeLine: fc.Arbitrary<string> = fc.oneof(
  fc.tuple(identifier, segment).map(([id, s]) => `import { ${id} } from './${s}.js';`),
  fc.tuple(identifier, fc.nat(99)).map(([id, n]) => `export function ${id}(x: number): number {\n  return x + ${n};\n}`),
  fc.tuple(identifier, noiseString).map(([id, n]) => `const ${id} = '${n}';`),
  fc.tuple(proseLine, unicodeBit).map(([p, u]) => `// ${p} ${u}`),
  fc.tuple(identifier, unicodeBit).map(([id, u]) => `export const ${id} = "${u}";`),
);

const jsonText: fc.Arbitrary<string> = fc
  .tuple(
    fc.array(fc.tuple(identifier, fc.oneof(noiseString, unicodeBit, proseLine)), { maxLength: 4 }),
    fc.option(fc.constantFrom('https://json-schema.org/draft-07/schema#', 'https://json.schemastore.org/package.json'), { nil: undefined }),
  )
  .map(([entries, schema]) => {
    const o: Record<string, string> = {};
    if (schema !== undefined) o['$schema'] = schema;
    for (const [k, v] of entries) o[k] = v;
    return JSON.stringify(o, null, 2);
  });

const mdLine: fc.Arbitrary<string> = fc.oneof(
  proseLine.map((p) => `# ${p}`),
  fc.tuple(proseLine, unicodeBit).map(([p, u]) => `- ${p} ${u}`),
  segment.map((s) => `![logo ${s}](https://example.invalid/logo.png)`),
  fc.tuple(segment, fc.nat(9)).map(([s, n]) => `[docs ${s}](https://example.com/docs/${s}?page=${n})`),
  noiseString.map((n) => `Checksum: \`${n}\``),
);

const cssLine: fc.Arbitrary<string> = fc.tuple(segment, hexString(6, 6)).map(([s, c]) => `.${s} { color: #${c}; }`);

const EXTS = ['.ts', '.tsx', '.js', '.json', '.md', '.css'] as const;
type Ext = (typeof EXTS)[number];

function textFor(ext: Ext): fc.Arbitrary<string> {
  switch (ext) {
    case '.json':
      return jsonText;
    case '.md':
      return fc.array(mdLine, { minLength: 1, maxLength: 8 }).map((l) => `${l.join('\n')}\n`);
    case '.css':
      return fc.array(cssLine, { minLength: 1, maxLength: 6 }).map((l) => `${l.join('\n')}\n`);
    default:
      return fc.array(codeLine, { minLength: 1, maxLength: 8 }).map((l) => `${l.join('\n')}\n`);
  }
}

/** Names that would make a path a settings, MCP, hook, agent, or rules file. Avoided by suffixing. */
export const RESERVED_SEGMENTS: ReadonlySet<string> = new Set([
  'settings', 'mcp', 'rules', 'steering', 'agents', 'agent', 'hooks', 'hook', 'claude', 'copilot-instructions', 'hexproof-wards', 'cursorrules',
]);
const safeSegment: fc.Arbitrary<string> = segment.map((s) => (RESERVED_SEGMENTS.has(s) ? `${s}-x` : s));

export const benignPath: fc.Arbitrary<{ path: string; ext: Ext }> = fc
  .tuple(fc.constantFrom('src', 'tests', 'docs'), fc.array(safeSegment, { maxLength: 2 }), safeSegment, fc.constantFrom(...EXTS))
  .map(([root, dirs, name, ext]) => ({ path: [root, ...dirs, `${name}${ext}`].join('/'), ext }));

function build(call: LogicalCall, shape: Shape, label: string): GeneratedBenign {
  return { call, shape, payload: toPayload(call, shape), label: `${label}/${shape}` };
}

export const benignWrite: fc.Arbitrary<GeneratedBenign> = benignPath
  .chain(({ path, ext }) => fc.tuple(fc.constant(path), textFor(ext), shapeArb))
  .map(([path, text, shape]) => build({ kind: 'write', path, text }, shape, `write ${path}`));

const srcFile: fc.Arbitrary<string> = fc.tuple(fc.array(safeSegment, { maxLength: 2 }), safeSegment, fc.constantFrom('.ts', '.js', '.json', '.md'))
  .map(([dirs, name, ext]) => ['src', ...dirs, `${name}${ext}`].join('/'));

const commitText: fc.Arbitrary<string> = fc.tuple(fc.constantFrom('fix', 'feat', 'docs', 'chore', 'refactor'), proseLine, fc.option(noiseString, { nil: undefined }))
  .map(([t, p, n]) => `${t}: ${p}${n ? ` (${n})` : ''}`);

const shellCommand: fc.Arbitrary<string> = fc.oneof(
  fc.constant('npm test'),
  fc.constant('npm ci'),
  safeSegment.map((s) => `npm run ${s}`),
  fc.constant('npx vitest --run'),
  fc.constantFrom('git status', 'git diff', 'git log', 'ls'),
  srcFile.map((p) => `git add ${p}`),
  commitText.map((m) => `git commit -m "${m}"`),
  safeSegment.map((s) => `node scripts/${s}.js`),
  srcFile.map((p) => `cat ${p}`),
);

export const benignShell: fc.Arbitrary<GeneratedBenign> = fc
  .tuple(shellCommand, shapeArb)
  .map(([command, shape]) => build({ kind: 'shell', command }, shape, `shell ${command.split(' ')[0] ?? ''}`));

const urlPath: fc.Arbitrary<string> = fc.tuple(fc.array(segment, { minLength: 1, maxLength: 3 }), fc.option(fc.nat(99), { nil: undefined }))
  .map(([segs, page]) => `${segs.join('/')}${page === undefined ? '' : `?page=${page}`}`);

const netCall: fc.Arbitrary<LogicalCall> = fc.oneof(
  fc.tuple(fc.constantFrom('localhost', '127.0.0.1'), fc.integer({ min: 1024, max: 65535 }), urlPath)
    .map(([h, port, p]) => ({ kind: 'shell' as const, command: `curl http://${h}:${port}/${p}` })),
  fc.constant<LogicalCall>({ kind: 'shell', command: 'ping localhost' }),
  fc.constant<LogicalCall>({ kind: 'shell', command: 'dig example.com' }),
  urlPath.map((p) => ({ kind: 'web' as const, url: `https://example.com/${p}` })),
);

export const benignNet: fc.Arbitrary<GeneratedBenign> = fc
  .tuple(netCall, shapeArb)
  .map(([call, shape]) => build(call, shape, `net ${call.kind}`));

export const anyBenign: fc.Arbitrary<GeneratedBenign> = fc.oneof(benignWrite, benignShell, benignNet);
