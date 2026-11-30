import { renderCards } from './cards.js';
import { cardModels, headerModel } from './derive.js';
import type { CardModel } from './derive.js';
import { clear, el } from './dom.js';
import { renderFilter } from './filter.js';
import { renderHeader } from './header.js';
import { loadOptional, loadResults, parsePlantedGap, parseStory } from './load.js';
import { renderPlantedGap } from './pbt.js';
import { DEFAULT_STATE, formatHash, initialEffects, parseHash } from './state.js';
import type { UiState } from './state.js';
import { renderStory } from './story.js';
import { renderTabs } from './tabs.js';
import { applyTokens } from './theme.js';
import { renderTimeline } from './timeline.js';
import type { ResultsFile } from './types.js';
import './style.css';

function query(): { autoplayMs: number | null } {
  const q = new URLSearchParams(window.location.search);
  if (q.get('autoplay') !== '1') return { autoplayMs: null };
  const ms = Number(q.get('ms'));
  return { autoplayMs: Number.isFinite(ms) && ms >= 250 && ms <= 20000 ? ms : 4000 };
}

function errorPanel(title: string, lines: string[]): HTMLElement {
  const box = el('div', { class: 'panel-msg', attrs: { role: 'alert' } }, el('h2', { text: title }));
  for (const l of lines) box.append(el('p', { text: l }));
  return box;
}

function renderAttacks(file: ResultsFile, ui: UiState, root: HTMLElement): { focusCard: (id: string) => void; announce: () => void } {
  const models = cardModels(file);
  const total = models.length;
  const effectsOn = (): boolean => ui.effects;

  const sec = el('section', { class: 'block', attrs: { 'aria-labelledby': 'attacks-h' } }, el('h2', { id: 'attacks-h', text: 'Recorded attacks' }));
  const panelCards = el('div', { id: 'panel-cards', attrs: { role: 'tabpanel', 'aria-labelledby': 'tab-cards' } });
  const panelTl = el('div', { id: 'panel-timeline', attrs: { role: 'tabpanel', 'aria-labelledby': 'tab-timeline' } });
  const filter = renderFilter(ui.classFilter, (c) => {
    ui.classFilter = c;
    paint();
    writeHash();
  });
  const select = el('select', { id: 'attack-select', attrs: { 'aria-label': 'Attack to show on the timeline' } });
  const selectLabel = el('label', { text: 'Attack ', attrs: { for: 'attack-select' } });
  const timelineHost = el('div');
  select.addEventListener('change', () => {
    ui.selected = select.value;
    paintTimeline();
    writeHash();
  });
  for (const m of models) select.append(el('option', { text: `${m.id}${m.invalid !== undefined ? ' (invalid data)' : ''}`, attrs: { value: m.id } }));
  panelTl.append(el('div', { class: 'timeline-controls' }, selectLabel, select), timelineHost);

  const tabs = renderTabs(
    [
      { id: 'cards', label: 'Cards' },
      { id: 'timeline', label: 'Timeline' },
    ],
    ui.view,
    (id) => {
      ui.view = id === 'timeline' ? 'timeline' : 'cards';
      panelCards.hidden = ui.view !== 'cards';
      panelTl.hidden = ui.view !== 'timeline';
      if (ui.view === 'timeline') paintTimeline();
      writeHash();
    },
  );

  const visible = (): CardModel[] => models.filter((m) => ui.classFilter === 'all' || m.cls === ui.classFilter);
  function paint(): void {
    const v = visible();
    clear(panelCards);
    panelCards.append(renderCards(v, { effects: effectsOn() }));
    filter.update(ui.classFilter);
    filter.setCount(v.length, total);
  }
  function paintTimeline(): void {
    const sel = models.find((m) => m.id === ui.selected) ?? models[0] ?? null;
    if (sel !== null) select.value = sel.id;
    clear(timelineHost);
    timelineHost.append(renderTimeline(sel));
  }
  function writeHash(): void {
    const h = formatHash(ui);
    window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}${h}`);
  }

  panelCards.hidden = ui.view !== 'cards';
  panelTl.hidden = ui.view !== 'timeline';
  paint();
  paintTimeline();
  sec.append(el('nav', { class: 'controls', attrs: { 'aria-label': 'Views and filters' } }, tabs.list, filter.node), panelCards, panelTl);
  root.append(sec);

  return {
    focusCard: (id) => {
      if (ui.view !== 'cards') return;
      let target = document.getElementById(id);
      if (target === null && ui.classFilter !== 'all') {
        ui.classFilter = 'all';
        paint();
        target = document.getElementById(id);
      }
      if (target === null) return;
      target.scrollIntoView({ block: 'start' });
      target.querySelector<HTMLElement>('h3')?.focus({ preventScroll: true });
    },
    announce: () => filter.setCount(visible().length, total),
  };
}

async function boot(): Promise<void> {
  const html = document.documentElement;
  applyTokens(html);
  const ui: UiState = { ...DEFAULT_STATE, ...parseHash(window.location.hash), effects: initialEffects(typeof window.matchMedia === 'function' ? (q) => window.matchMedia(q) : undefined) };
  const app = document.getElementById('app');
  const tools = document.getElementById('header-tools');
  if (app === null || tools === null) return;

  const fxBtn = el('button', { id: 'fx-toggle', attrs: { type: 'button', 'aria-pressed': String(ui.effects) }, text: 'Effects' });
  const applyEffects = (): void => {
    html.classList.toggle('no-fx', !ui.effects);
    fxBtn.setAttribute('aria-pressed', String(ui.effects));
  };
  fxBtn.addEventListener('click', () => {
    ui.effects = !ui.effects;
    applyEffects();
  });
  tools.append(fxBtn);
  applyEffects();
  if (typeof window.matchMedia === 'function') {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    mq.addEventListener('change', () => {
      ui.effects = !mq.matches;
      applyEffects();
    });
  }

  const [res, story, planted] = await Promise.all([
    loadResults(window.fetch.bind(window)),
    loadOptional(window.fetch.bind(window), './forge-demo.json', parseStory),
    loadOptional(window.fetch.bind(window), './planted-gap.json', parsePlantedGap),
  ]);

  if (!res.ok) {
    app.append(
      res.missing
        ? errorPanel('No results yet', [...res.errors, 'Run npm run demo to generate dashboard/public/results.json.'])
        : errorPanel('results.json was not rendered', res.errors),
    );
    document.body.dataset['ready'] = 'true';
    return;
  }

  const file = res.data;
  const q = query();
  const storyHandle = renderStory(story, { effects: () => ui.effects, autoplayMs: q.autoplayMs });
  app.append(storyHandle.node, renderHeader(headerModel(file)), renderPlantedGap(planted));
  if (file.attacks.length === 0) app.append(el('p', { class: 'panel', text: 'no attacks recorded' }));
  const view = renderAttacks(file, ui, app);
  const scrollToHash = (): void => {
    const p = parseHash(window.location.hash);
    if (p.selected !== undefined && p.selected !== null) {
      ui.selected = p.selected;
      view.focusCard(p.selected);
    }
  };
  if (ui.selected !== null) scrollToHash();
  window.addEventListener('hashchange', scrollToHash);
  view.announce();
  document.body.dataset['ready'] = 'true';
}

void boot();
