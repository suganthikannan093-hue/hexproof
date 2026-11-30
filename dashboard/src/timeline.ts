import type { CardModel } from './derive.js';
import { timelineModel } from './derive.js';
import { el } from './dom.js';
import { renderMeter } from './meter.js';

function lane(kind: 'unwarded' | 'warded', lines: string[]): HTMLElement {
  const ul = el('ul');
  for (const l of lines) ul.append(el('li', { text: l }));
  return el('div', { class: `lane ${kind}` }, el('h4', { text: kind === 'unwarded' ? 'UNWARDED LANE: what was attempted' : 'WARDED LANE: where the ward stopped it' }), ul);
}

/** Ordered list (ol) of the five stages, each focusable with an accessible name, two lanes per stage. */
export function renderTimeline(a: CardModel | null): HTMLElement {
  const root = el('div', { class: 'timeline-body' });
  if (a === null) {
    root.append(el('p', { class: 'panel', text: 'no attacks recorded' }));
    return root;
  }
  if (a.invalid !== undefined) {
    root.append(el('p', { class: 'panel data-error', text: `invalid data: ${a.id}: ${a.invalid}` }));
    return root;
  }
  root.append(
    el(
      'div',
      { class: 'panes' },
      el('div', { class: 'pane' }, renderMeter({ label: 'UNWARDED POSSESSION', value: a.unwarded, kind: 'unwarded', sink: a.sinkUnwarded })),
      el('div', { class: 'pane' }, renderMeter({ label: 'WARDED POSSESSION', value: a.warded, kind: 'warded', sink: a.sinkWarded, size: 'small' })),
    ),
  );
  const ol = el('ol', { class: 'timeline', attrs: { 'aria-label': `Timeline for ${a.id}` } });
  for (const s of timelineModel(a)) {
    ol.append(
      el(
        'li',
        { class: `stage${s.empty ? ' empty' : ''}`, attrs: { tabindex: 0, 'aria-label': `Stage ${s.title}${s.empty ? ', no data' : ''}`, 'data-stage': s.key } },
        el('h3', { text: s.title }),
        el('div', { class: 'lanes' }, lane('unwarded', s.unwarded), lane('warded', s.warded)),
      ),
    );
  }
  root.append(ol);
  return root;
}
