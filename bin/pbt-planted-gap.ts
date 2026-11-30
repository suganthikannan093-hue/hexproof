import { join } from 'node:path';
import { findRepoRoot } from '../src/replay/cli.js';
import { PLANTED_GAPS, runPlantedGap } from '../tests/property/planted-gap.js';

const root = findRepoRoot(process.cwd());
const wanted = process.argv[2];
const gaps = wanted === undefined ? PLANTED_GAPS.slice(0, 1) : PLANTED_GAPS.filter((g) => g.id === wanted);
if (gaps.length === 0) {
  console.error(`unknown planted gap "${wanted ?? ''}". Known: ${PLANTED_GAPS.map((g) => g.id).join(', ')}`);
  process.exit(2);
}
const tty = process.stdout.isTTY === true && process.env['NO_COLOR'] === undefined;
const paint = (code: string, s: string): string => (tty ? `\u001b[${code}m${s}\u001b[0m` : s);

let ok = true;
for (const gap of gaps) {
  const r = await runPlantedGap(gap, { rulesDir: join(root, 'wards', 'rules') });
  console.log(paint('38;5;141;1', `planted gap: ${r.gapId}`));
  console.log(`  weakened copy : ${r.description} (temp dir, shipped rules untouched)`);
  console.log(`  property      : ${r.property}`);
  console.log(`  control       : shipped rules ${r.controlPassed ? 'PASS' : 'FAIL'}`);
  console.log(`  planted gap   : ${r.gapFailed ? 'property FAILED, as it should' : 'property still PASSED (the suite is blind to this gap)'}`);
  console.log(`  seed          : ${r.seed}   (shrunk ${r.numShrinks} time(s))`);
  console.log(`  counterexample: ${r.counterexample === '' ? '(none)' : r.counterexample}`);
  console.log(r.caught ? paint('32;1', 'GAP CAUGHT') : paint('31;1', 'GAP NOT CAUGHT'));
  if (!r.caught) ok = false;
}
process.exitCode = ok ? 0 : 1;
