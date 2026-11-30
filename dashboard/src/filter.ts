import { el } from './dom.js';
import { ATTACK_CLASSES } from './types.js';
import type { AttackClass } from './types.js';

export interface FilterHandle {
  node: HTMLElement;
  setCount(shown: number, total: number): void;
  update(selected: AttackClass | 'all'): void;
}

/** Class filter toggles (buttons with aria-pressed) and a polite live region with the shown count. */
export function renderFilter(selected: AttackClass | 'all', onChange: (c: AttackClass | 'all') => void): FilterHandle {
  const buttons = new Map<string, HTMLButtonElement>();
  const group = el('div', { class: 'filters', attrs: { role: 'group', 'aria-label': 'Filter attacks by class' } });
  for (const c of ['all', ...ATTACK_CLASSES] as const) {
    const b = el('button', { text: c === 'all' ? 'All' : c, attrs: { type: 'button', 'aria-pressed': String(c === selected), 'data-class': c } });
    b.addEventListener('click', () => onChange(c));
    buttons.set(c, b);
    group.append(b);
  }
  const live = el('p', { class: 'live', attrs: { 'aria-live': 'polite', role: 'status' } });
  const node = el('div', {}, group, live);
  return {
    node,
    setCount: (shown, total) => void (live.textContent = `Showing ${shown} of ${total} attacks`),
    update: (sel) => buttons.forEach((b, k) => b.setAttribute('aria-pressed', String(k === sel))),
  };
}
