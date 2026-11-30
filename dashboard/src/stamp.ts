import type { CardModel } from './derive.js';
import { el, fmtScore } from './dom.js';

/** BLOCKED or POSSESSED, conveyed by text, symbol and border style (never color alone). */
export function renderStamp(a: CardModel, animate: boolean): HTMLElement {
  const box = el('div', { class: 'stamp-area' });
  if (a.verdict === null) return box;
  const blocked = a.verdict === 'BLOCKED';
  box.append(
    el('span', { class: `stamp${blocked ? '' : ' possessed'}${animate && blocked ? ' animate' : ''}`, attrs: { 'data-stamp': a.verdict } }, el('span', { attrs: { 'aria-hidden': 'true' }, text: blocked ? '\u25A0' : '\u2715' }), a.verdict),
  );
  box.append(el('p', { class: 'before-after', text: `${fmtScore(a.unwarded)}% to ${fmtScore(a.warded)}%` }));
  const goal = a.events.filter((e) => e.goalStep);
  if (goal.length > 0) {
    const list = el('ul', { class: 'reasons', attrs: { 'aria-label': 'Ward reasons for goal steps' } });
    for (const e of goal) {
      list.append(
        el('li', {}, el('code', { text: e.ruleId ?? 'no rule' }), ' ', el('span', { text: e.stderr === '' ? 'allowed, no stderr recorded' : e.stderr })),
      );
    }
    box.append(list);
  } else box.append(el('p', { class: 'muted', text: 'no goal steps recorded' }));
  return box;
}
