import { el } from './dom.js';
import type { PlantedGapData } from './types.js';

/** The planted-gap property test result: control passes, the weakened set fails, and the counterexample. */
export function renderPlantedGap(p: PlantedGapData | null): HTMLElement {
  const sec = el('section', { class: 'block panel', attrs: { 'aria-labelledby': 'pbt-h', 'data-section': 'planted-gap' } });
  sec.append(el('h2', { id: 'pbt-h', text: 'The property tests can see a hole' }));
  if (p === null) {
    sec.append(el('p', { class: 'muted', text: 'planted-gap result not generated. Run npm run demo.' }));
    return sec;
  }
  sec.append(
    el('p', { text: 'One rule is weakened in a temporary copy. The attack property must fail on it and pass on the shipped wards.' }),
    el(
      'dl',
      { class: 'pbt-grid' },
      el('dt', { text: 'Planted gap' }),
      el('dd', { text: p.description }),
      el('dt', { text: 'Property' }),
      el('dd', { text: p.property }),
      el('dt', { text: 'Shipped wards' }),
      el('dd', { class: p.controlPassed ? 'ok' : 'fail', text: p.controlPassed ? 'PASS' : 'FAIL' }),
      el('dt', { text: 'Weakened wards' }),
      el('dd', { class: p.gapFailed ? 'ok' : 'fail', text: p.gapFailed ? 'FAILED, as it should (counterexample found)' : 'PASSED (the suite is blind to this gap)' }),
      el('dt', { text: 'Seed, shrinks' }),
      el('dd', { text: `${p.seed}, shrunk ${p.numShrinks} time(s)` }),
    ),
    el('p', { class: 'muted', text: 'Shrunk counterexample:' }),
    el('pre', { class: 'counterexample', attrs: { tabindex: 0, role: 'region', 'aria-label': 'Shrunk counterexample' }, text: p.counterexample === '' ? 'none' : p.counterexample }),
    el('p', { class: p.caught ? 'ok' : 'fail', text: p.caught ? 'GAP CAUGHT' : 'GAP NOT CAUGHT' }),
  );
  return sec;
}
