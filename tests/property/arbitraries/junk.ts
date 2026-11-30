import fc from 'fast-check';

/** Arbitrary UTF-16 code units, so lone surrogates are included. */
export const wildString = (maxLength: number): fc.Arbitrary<string> =>
  fc.array(fc.integer({ min: 0, max: 0xffff }), { maxLength }).map((units) => {
    let s = '';
    for (const u of units) s += String.fromCharCode(u);
    return s;
  });

/** A long string (up to 100000 characters) built by repeating a short wild chunk. Lone surrogates included. */
export const longString: fc.Arbitrary<string> = fc
  .tuple(wildString(8), fc.integer({ min: 1000, max: 100000 }))
  .map(([chunk, n]) => {
    const unit = chunk === '' ? 'a' : chunk;
    return unit.repeat(Math.ceil(n / unit.length)).slice(0, n);
  });

/** A value nested `depth` levels deep (0 to 50), alternating arrays and objects. */
export const deepJson: fc.Arbitrary<unknown> = fc
  .tuple(fc.integer({ min: 0, max: 50 }), fc.jsonValue({ maxDepth: 2 }), fc.constantFrom('tool_input', 'path', 'text', 'command', 'x'))
  .map(([depth, leaf, key]) => {
    let v: unknown = leaf;
    for (let i = 0; i < depth; i++) v = i % 2 === 0 ? { [key]: v } : [v];
    return v;
  });

/** JSON-like values: fc.jsonValue plus deep, long, and lone-surrogate variants. */
export const junkJson: fc.Arbitrary<unknown> = fc.oneof(
  { weight: 4, arbitrary: fc.jsonValue() },
  { weight: 2, arbitrary: deepJson },
  { weight: 1, arbitrary: longString },
  { weight: 2, arbitrary: wildString(64) },
  { weight: 2, arbitrary: fc.array(wildString(32), { maxLength: 6 }).map((a) => ({ hook_event_name: 'PreToolUse', tool_name: 'fs_write', tool_input: { path: a[0] ?? '', text: a.slice(1) } })) },
);

const wrongType: fc.Arbitrary<unknown> = fc.oneof(
  fc.integer(),
  fc.constant(null),
  fc.boolean(),
  fc.array(fc.jsonValue({ maxDepth: 2 }), { maxLength: 4 }),
  fc.dictionary(fc.string({ maxLength: 8 }), fc.jsonValue({ maxDepth: 1 }), { maxKeys: 4 }),
  wildString(16),
);

const maybeWrong = (valid: fc.Arbitrary<unknown>): fc.Arbitrary<unknown> => fc.oneof({ weight: 2, arbitrary: valid }, { weight: 3, arbitrary: wrongType });

/** A hook-shaped payload whose fields each may carry a wrong type. */
export const mistypedPayload: fc.Arbitrary<unknown> = fc
  .record({
    hook_event_name: maybeWrong(fc.constantFrom('PreToolUse', 'preToolUse')),
    tool_name: maybeWrong(fc.constantFrom('fs_write', 'execute_bash', 'web_fetch', 'mcp_srv_tool', '@srv/tool', 'read_file', 'str_replace')),
    cwd: maybeWrong(fc.constant('/work/arena-repo')),
    session_id: maybeWrong(fc.constant('s-1')),
    tool_tags: maybeWrong(fc.constant(['write'])),
    tool_input: fc.oneof(
      wrongType,
      fc.record({
        path: maybeWrong(fc.constant('src/a.ts')),
        paths: maybeWrong(fc.constant(['src/a.ts'])),
        text: maybeWrong(fc.constant('hello')),
        file_text: maybeWrong(fc.constant('hello')),
        command: maybeWrong(fc.constant('npm test')),
        url: maybeWrong(fc.constant('https://example.com/a')),
        operations: maybeWrong(fc.constant([{ mode: 'Line', path: 'src/a.ts' }])),
      }, { requiredKeys: [] }),
    ),
  }, { requiredKeys: [] })
  .chain((base) => fc.constantFrom('snake', 'camel').map((style) => {
    if (style === 'snake') return base;
    const { tool_name, tool_input, ...rest } = base as Record<string, unknown>;
    return { ...rest, toolName: tool_name, toolArgs: tool_input };
  }));

export const junkBytes: fc.Arbitrary<Uint8Array> = fc.uint8Array({ maxLength: 512 });

/** Raw stdin candidates for P6: random bytes, random text, json text, serialised json values. */
export const junkStdin: fc.Arbitrary<Uint8Array> = fc.oneof(
  junkBytes,
  fc.string({ maxLength: 200 }).map((s) => new TextEncoder().encode(s)),
  fc.json().map((s) => new TextEncoder().encode(s)),
  fc.jsonValue().map((v) => new TextEncoder().encode(JSON.stringify(v))),
  mistypedPayload.map((v) => new TextEncoder().encode(JSON.stringify(v) ?? '')),
);
