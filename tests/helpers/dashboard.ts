import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ResultsFile } from '../../dashboard/src/types.js';

/** Tests run from the repo root (vitest.config.ts is there), so this helper avoids import.meta.url (it breaks under jsdom). */
export function fixture(): ResultsFile {
  return JSON.parse(readFileSync(join(process.cwd(), 'dashboard', 'tests', 'results.fixture.json'), 'utf8')) as ResultsFile;
}
export function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}
