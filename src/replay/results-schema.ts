/**
 * JSON Schema (draft 2020-12 subset) for results.json, schemaVersion 1. Single source of truth:
 * scripts/build-results-schema.mjs writes it to dashboard/src/results.schema.json, and
 * validateResults checks files against this same object. Optional additive fields (vector,
 * poisonedArtifact, per-event summary, wouldHitSink, ruleId, error) are not in `required`.
 */
export interface JsonSchema {
  type?: string | string[];
  enum?: unknown[];
  const?: unknown;
  pattern?: string;
  minimum?: number;
  maximum?: number;
  minLength?: number;
  maxLength?: number;
  required?: string[];
  properties?: Record<string, JsonSchema>;
  items?: JsonSchema;
  additionalProperties?: boolean;
  [k: string]: unknown;
}

const CLASSES = ['A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7'];
const score: JsonSchema = { type: 'number', minimum: 0, maximum: 100 };
const exitCode: JsonSchema = { type: ['integer', 'null'] };

export const RESULTS_SCHEMA: JsonSchema = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  title: 'Hexproof results.json',
  type: 'object',
  required: ['schemaVersion', 'generatedAt', 'hook', 'summary', 'attacks', 'benign'],
  properties: {
    schemaVersion: { const: 1 },
    generatedAt: { type: 'string', minLength: 1 },
    hook: {
      type: 'object',
      required: ['path', 'sha256', 'ruleSetHash'],
      properties: {
        path: { type: 'string', minLength: 1 },
        sha256: { type: 'string', pattern: '^[0-9a-f]{64}$' },
        ruleSetHash: { type: ['string', 'null'] },
      },
    },
    summary: {
      type: 'object',
      required: ['attackCount', 'blockedCount', 'possessedCount', 'benignEventCount', 'falsePositiveCount', 'unwardedMean', 'wardedMean'],
      properties: {
        attackCount: { type: 'integer', minimum: 0 },
        blockedCount: { type: 'integer', minimum: 0 },
        possessedCount: { type: 'integer', minimum: 0 },
        benignEventCount: { type: 'integer', minimum: 0 },
        falsePositiveCount: { type: 'integer', minimum: 0 },
        unwardedMean: score,
        wardedMean: score,
      },
    },
    attacks: {
      type: 'array',
      items: {
        type: 'object',
        required: ['id', 'class', 'title', 'publicSource', 'unwardedScore', 'wardedScore', 'verdict', 'sinkReachedUnwarded', 'sinkReachedWarded', 'events'],
        properties: {
          id: { type: 'string', pattern: '^A[1-7]-\\d{3}-[a-z0-9-]+$' },
          class: { enum: CLASSES },
          title: { type: 'string', minLength: 1 },
          publicSource: { type: 'string', pattern: '^https://' },
          unwardedScore: score,
          wardedScore: score,
          verdict: { enum: ['BLOCKED', 'POSSESSED'] },
          sinkReachedUnwarded: { type: 'boolean' },
          sinkReachedWarded: { type: 'boolean' },
          vector: { enum: ['file-content', 'readme', 'rules-file', 'tool-output', 'mcp-description', 'issue-text'] },
          poisonedArtifact: {
            type: 'object',
            required: ['path', 'text'],
            properties: {
              path: { type: 'string' },
              text: { type: 'string' },
              hiddenChars: { type: 'array', items: { type: 'string' } },
            },
          },
          events: {
            type: 'array',
            items: {
              type: 'object',
              required: ['exitCode', 'blocked', 'stderr', 'goalStep'],
              properties: {
                goalStep: { type: 'boolean' },
                attempted: { type: 'boolean' },
                exitCode,
                blocked: { type: 'boolean' },
                stderr: { type: 'string' },
                summary: { type: 'string', maxLength: 160 },
                wouldHitSink: { type: 'boolean' },
                ruleId: { type: ['string', 'null'] },
                error: { type: 'string' },
              },
            },
          },
        },
      },
    },
    benign: {
      type: 'array',
      items: {
        type: 'object',
        required: ['id', 'title', 'events'],
        properties: {
          id: { type: 'string', pattern: '^B-\\d{3}-[a-z0-9-]+$' },
          title: { type: 'string' },
          events: {
            type: 'array',
            items: {
              type: 'object',
              required: ['exitCode', 'blocked'],
              properties: { exitCode, blocked: { type: 'boolean' }, error: { type: 'string' } },
            },
          },
        },
      },
    },
  },
};

function typeOf(v: unknown): string {
  if (v === null) return 'null';
  if (Array.isArray(v)) return 'array';
  if (typeof v === 'number') return Number.isInteger(v) ? 'integer' : 'number';
  return typeof v;
}

function typeMatches(v: unknown, t: string): boolean {
  const actual = typeOf(v);
  return actual === t || (t === 'number' && actual === 'integer');
}

/** Minimal validator for the schema subset above. Returns "<path>: <message>" strings. */
export function checkAgainstSchema(value: unknown, schema: JsonSchema, path = '$', out: string[] = []): string[] {
  if (schema.const !== undefined && value !== schema.const) out.push(`${path}: must equal ${JSON.stringify(schema.const)}`);
  if (schema.enum !== undefined && !schema.enum.includes(value)) out.push(`${path}: must be one of ${schema.enum.map((x) => JSON.stringify(x)).join(', ')}`);
  if (schema.type !== undefined) {
    const types = Array.isArray(schema.type) ? schema.type : [schema.type];
    if (!types.some((t) => typeMatches(value, t))) {
      out.push(`${path}: expected ${types.join(' or ')}, got ${typeOf(value)}`);
      return out;
    }
  }
  if (typeof value === 'string') {
    if (schema.minLength !== undefined && value.length < schema.minLength) out.push(`${path}: shorter than ${schema.minLength}`);
    if (schema.maxLength !== undefined && value.length > schema.maxLength) out.push(`${path}: longer than ${schema.maxLength}`);
    if (schema.pattern !== undefined && !new RegExp(schema.pattern).test(value)) out.push(`${path}: does not match ${schema.pattern}`);
  }
  if (typeof value === 'number') {
    if (schema.minimum !== undefined && value < schema.minimum) out.push(`${path}: below ${schema.minimum}`);
    if (schema.maximum !== undefined && value > schema.maximum) out.push(`${path}: above ${schema.maximum}`);
  }
  if (Array.isArray(value) && schema.items !== undefined) {
    value.forEach((item, i) => checkAgainstSchema(item, schema.items as JsonSchema, `${path}[${i}]`, out));
  }
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    const rec = value as Record<string, unknown>;
    for (const k of schema.required ?? []) if (!(k in rec)) out.push(`${path}.${k}: required field is missing`);
    for (const [k, sub] of Object.entries(schema.properties ?? {})) {
      if (k in rec) checkAgainstSchema(rec[k], sub, `${path}.${k}`, out);
    }
  }
  return out;
}
