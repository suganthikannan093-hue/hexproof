import { writeSync } from 'node:fs';
import rules from 'hexproof:rules';
import { formatBlockLine, runHook } from '../src/wards/hook.js';

function emit(line: string): void {
  try {
    writeSync(2, line);
  } catch {
    process.stderr.write(line);
  }
}

function die(): never {
  emit(formatBlockLine('HXP-INTERNAL', 'internal error while evaluating the hook event'));
  process.exit(2);
}

process.on('uncaughtException', die);
process.on('unhandledRejection', die);

try {
  const code = await runHook({ stdin: process.stdin, stderr: emit }, rules);
  process.exit(code);
} catch {
  die();
}
