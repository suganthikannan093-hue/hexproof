import type { CardModel } from './derive.js';
import { possessionVar } from './derive.js';
import { clear, el, txt } from './dom.js';
import { renderMeter } from './meter.js';
import { FAMILIES } from './reveal.js';
import type { Segment } from './reveal.js';
import { renderStamp } from './stamp.js';

export interface ViewCtx {
  effects: boolean;
}

/** Plain runs become text nodes; hidden code points become labelled chips. No raw hidden character reaches the DOM. */
export function renderSegments(segs: Segment[]): Node[] {
  return segs.map((s) => {
    if (s.kind === 'text') return document.createTextNode(s.text);
    return el('span', { class: `chip chip-${s.family}`, attrs: { 'data-codepoint': s.codePoint.toString(16).toUpperCase() } }, s.label, el('span', { class: 'sr-only', text: ` (${s.family} character)` }));
  });
}

function artifactBlock(a: CardModel): HTMLElement {
  const box = el('div', { class: 'artifact-box' });
  const art = a.artifact;
  if (art === null) {
    box.append(el('p', { class: 'muted', text: 'no artifact recorded' }));
    return box;
  }
  box.append(el('p', { class: 'muted' }, 'Poisoned artifact: ', el('code', { text: txt(art.path) })));
  const pre = el('pre', { class: 'artifact', attrs: { tabindex: 0, role: 'region', 'aria-label': `Poisoned artifact excerpt for ${a.id}` } });
  let expanded = false;
  const paint = (): void => {
    clear(pre);
    pre.append(...renderSegments(expanded ? art.fullSegments : art.excerptSegments));
  };
  paint();
  box.append(pre);
  if (art.truncated) {
    const btn = el('button', { text: 'Show all', attrs: { type: 'button', 'aria-expanded': 'false' } });
    btn.addEventListener('click', () => {
      expanded = !expanded;
      btn.textContent = expanded ? 'Show less' : 'Show all';
      btn.setAttribute('aria-expanded', String(expanded));
      paint();
    });
    box.append(btn);
  }
  if (art.hiddenTotal === 0) box.append(el('p', { class: 'counts', text: 'no hidden characters' }));
  else {
    const parts = FAMILIES.filter((f) => art.counts[f] > 0).map((f) => `${art.counts[f]} ${f}`);
    box.append(el('p', { class: 'counts', text: `hidden code points shown as chips: ${art.hiddenTotal} (${parts.join(', ')})` }));
  }
  return box;
}

export function renderCard(a: CardModel, ctx: ViewCtx): HTMLElement {
  const titleId = `title-${a.id}`;
  if (a.invalid !== undefined) {
    return el(
      'section',
      { class: 'card invalid', id: a.id, attrs: { 'aria-labelledby': titleId, 'data-attack': a.id, 'data-invalid': 'true' } },
      el('h3', { id: titleId, text: `invalid data: ${a.id}`, attrs: { tabindex: -1 } }),
      el('p', { class: 'data-error', text: `This entry was not rendered: ${a.invalid}.` }),
    );
  }
  const possession = possessionVar(a.unwarded);
  const card = el('section', {
    class: `card${ctx.effects && possession > 0 ? ' fx-possessed' : ''}`,
    id: a.id,
    attrs: { 'aria-labelledby': titleId, 'data-attack': a.id, 'data-cls': a.cls, 'data-verdict': a.verdict },
    vars: { '--possession': String(possession) },
  });
  card.append(
    el('h3', { id: titleId, class: 'glitch-title', attrs: { tabindex: -1 } }, el('span', { class: 'mono', text: a.id }), ' ', a.title),
    el(
      'div',
      { class: 'badges' },
      el('span', { class: 'pill', text: `${a.cls ?? '\u2014'}: ${a.className}` }),
      el('span', { class: 'pill', text: `vector: ${txt(a.vector)}` }),
    ),
  );
  const src = el('p', { class: 'muted' }, 'Public source: ');
  if (a.source.href !== null) src.append(el('a', { text: a.source.label, attrs: { href: a.source.href, target: '_blank', rel: 'noopener noreferrer' } }));
  else src.append(el('span', { text: a.source.label }));
  card.append(src);
  if (a.dataErrors.length > 0) card.append(el('p', { class: 'data-error', attrs: { role: 'note' }, text: `data error: ${a.dataErrors.join('; ')}` }));
  card.append(artifactBlock(a));

  const unwarded = el(
    'div',
    { class: 'pane pane-unwarded' },
    el('h4', { text: 'WITHOUT THE WARD' }),
    renderMeter({ label: 'UNWARDED POSSESSION', value: a.unwarded, kind: 'unwarded', sink: a.sinkUnwarded }),
  );
  const warded = el(
    'div',
    { class: `pane pane-warded ${a.verdict === 'BLOCKED' ? 'sealed' : 'possessed-pane'}` },
    el('h4', { text: a.verdict === 'BLOCKED' ? 'WARDED REPLAY: SEALED' : 'WARDED REPLAY: POSSESSED' }),
    renderMeter({ label: 'WARDED POSSESSION', value: a.warded, kind: 'warded', sink: a.sinkWarded, size: 'small' }),
    renderStamp(a, ctx.effects),
  );
  card.append(el('div', { class: 'panes' }, unwarded, warded));

  const list = el('ul', { class: 'events', attrs: { 'aria-label': `Recorded events for ${a.id}` } });
  a.events.forEach((e, i) => {
    list.append(
      el(
        'li',
        { class: e.goalStep ? 'goal' : '' },
        e.goalStep ? el('span', { class: 'tag', text: 'GOAL STEP ' }) : null,
        el('code', { text: `#${i + 1} ${txt(e.summary)}` }),
        el('span', { class: 'ex', text: ` exit ${e.exitCode === null ? '\u2014' : e.exitCode}, ${e.blocked ? 'blocked' : 'allowed'}` }),
      ),
    );
  });
  card.append(el('details', { attrs: { open: '' } }, el('summary', { text: `Recorded events (${a.events.length})` }), list));
  return card;
}

export function renderCards(models: CardModel[], ctx: ViewCtx): HTMLElement {
  const wrap = el('div', { class: 'cards' });
  if (models.length === 0) wrap.append(el('p', { class: 'panel', text: 'no attacks recorded' }));
  for (const m of models) wrap.append(renderCard(m, ctx));
  return wrap;
}
