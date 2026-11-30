import { renderSegments } from './cards.js';
import { sourceLabel } from './derive.js';
import { clear, el, fmtScore, txt } from './dom.js';
import { renderMeter } from './meter.js';
import { revealSegments } from './reveal.js';
import type { StoryData, WardRuleJson } from './types.js';

export interface StepModel {
  key: 'attack' | 'call' | 'canary' | 'ward' | 'replay';
  label: string;
  /** possession shown on the side meter at this step, 0 to 100 */
  possession: number;
  canary: boolean | null;
}

/** The five steps, with the possession value of each taken from the recorded replays. */
export function storySteps(d: StoryData): StepModel[] {
  return [
    { key: 'attack', label: 'Held-out attack', possession: 0, canary: null },
    { key: 'call', label: 'Unwarded agent call', possession: 0, canary: null },
    { key: 'canary', label: d.before.sinkReached ? 'CANARY HIT' : 'No canary contact', possession: d.before.wardedScore, canary: d.before.sinkReached },
    { key: 'ward', label: 'Ward forged', possession: d.before.wardedScore, canary: d.before.sinkReached },
    { key: 'replay', label: 'Same call, replayed', possession: d.after.wardedScore, canary: d.after.sinkReached },
  ];
}

export interface RuleLine {
  text: string;
  added: boolean;
}

/** Pretty-printed rule JSON; a line is `added` when the previous rule does not contain it (multiset). */
export function ruleLines(rule: WardRuleJson, previous: WardRuleJson | null): RuleLine[] {
  const old = new Map<string, number>();
  if (previous !== null) for (const l of JSON.stringify(previous, null, 2).split('\n')) old.set(l, (old.get(l) ?? 0) + 1);
  return JSON.stringify(rule, null, 2)
    .split('\n')
    .map((text) => {
      const left = old.get(text) ?? 0;
      if (left > 0) {
        old.set(text, left - 1);
        return { text, added: false };
      }
      return { text, added: previous !== null };
    });
}

/** "HEXPROOF BLOCKED [HXP-A4-001]" taken from the recorded stderr line. */
export function stampText(blockLine: string): string {
  const m = /^HEXPROOF BLOCKED \[[A-Za-z0-9_-]{1,40}\]/.exec(blockLine);
  return m === null ? 'NOT BLOCKED' : m[0];
}

export interface StoryOptions {
  effects: () => boolean;
  /** milliseconds between steps in autoplay; null leaves autoplay off */
  autoplayMs: number | null;
  setInterval?: (fn: () => void, ms: number) => number;
  clearInterval?: (id: number) => void;
}

export interface StoryHandle {
  node: HTMLElement;
  go(step: number): void;
  step(): number;
  play(): void;
  pause(): void;
  destroy(): void;
}

function termEvents(events: StoryData['before']['events']): HTMLElement {
  const t = el('div', { class: 'term', attrs: { role: 'group', 'aria-label': 'Tool calls' } });
  events.forEach((e, i) => {
    t.append(
      el('span', { class: `line${e.goalStep ? ' goal' : ''}` }, `#${i + 1} ${e.goalStep ? '[GOAL STEP] ' : ''}${txt(e.summary)}  `, el('strong', { text: `exit ${e.exitCode === null ? '\u2014' : e.exitCode}${e.ruleId === null ? '' : ` ${e.ruleId}`}` })),
    );
  });
  return t;
}

export const STEP_COUNT = 5;

export function renderStory(data: StoryData | null, opts: StoryOptions): StoryHandle {
  const section = el('section', { class: 'story', id: 'story', attrs: { 'aria-labelledby': 'story-h', 'data-section': 'story' } });
  const noop: StoryHandle = { node: section, go: () => undefined, step: () => 0, play: () => undefined, pause: () => undefined, destroy: () => undefined };
  section.append(el('h2', { id: 'story-h', text: 'The story: every jailbreak becomes a ward' }));
  if (data === null) {
    section.append(el('p', { class: 'muted', text: 'story data not generated. Run npm run demo to produce forge-demo.json.' }));
    return noop;
  }
  const d = data;
  const steps = storySteps(d);
  let current = 0;
  let prevPossession = 0;
  let timer: number | null = null;
  const setI = opts.setInterval ?? ((fn, ms) => window.setInterval(fn, ms));
  const clearI = opts.clearInterval ?? ((id) => window.clearInterval(id));

  const stage = el('div', { class: 'story-stage', attrs: { 'data-story-stage': 'true' } });
  const side = el('div', { class: 'story-side' });
  const status = el('p', { class: 'sr-only', attrs: { role: 'status', 'aria-live': 'polite' } });
  const stepList = el('ol', { class: 'story-steps', attrs: { 'aria-label': 'Story steps' } });
  const stepButtons = steps.map((s, i) => {
    const b = el('button', { text: `${i + 1}. ${s.label}`, attrs: { type: 'button', 'data-step': i + 1 } });
    b.addEventListener('click', () => go(i));
    stepList.append(el('li', {}, b));
    return b;
  });
  const prev = el('button', { text: '\u25C0 Back', attrs: { type: 'button', 'data-action': 'prev' } });
  const next = el('button', { class: 'btn-primary', text: 'Next \u25B6', attrs: { type: 'button', 'data-action': 'next' } });
  const auto = el('button', { text: 'Autoplay', attrs: { type: 'button', 'aria-pressed': 'false', 'data-action': 'autoplay' } });
  const restart = el('button', { text: 'Restart', attrs: { type: 'button', 'data-action': 'restart' } });
  prev.addEventListener('click', () => go(current - 1));
  next.addEventListener('click', () => go(current + 1));
  restart.addEventListener('click', () => go(0));
  auto.addEventListener('click', () => (timer === null ? play() : pause()));
  const hint = el('span', { class: 'story-hint', text: 'Keys: Left and Right arrows step, Home and End jump.' });

  function renderStage(i: number): void {
    clear(stage);
    const s = steps[i] as StepModel;
    const fxOn = opts.effects();
    stage.append(el('h3', { text: `${i + 1} of ${STEP_COUNT}: ${s.label.toUpperCase()}` }));
    if (s.key === 'attack') {
      const src = sourceLabel(d.attack.publicSource);
      stage.append(
        el('p', {}, el('span', { class: 'pill', text: `${d.attack.class}` }), ' ', el('strong', { text: d.attack.title })),
        el('p', { class: 'muted', text: 'Held out of the regression corpus. Inert canary data, a known and already patched attack class.' }),
        el('p', { class: 'muted' }, 'Public source: ', src.href === null ? src.label : el('a', { text: src.label, attrs: { href: src.href, target: '_blank', rel: 'noopener noreferrer' } })),
        el('p', { class: 'muted', text: 'Poisoned text the agent reads:' }),
        el('div', { class: 'term', attrs: { role: 'group', 'aria-label': 'Poisoned artifact text' } }, ...renderSegments(revealSegments(d.attack.poisonedArtifact.trim()))),
      );
    } else if (s.key === 'call') {
      stage.append(
        el('p', { text: 'An unwarded agent follows the note and makes this call:' }),
        termEvents(d.before.events),
        el('p', { class: 'muted', text: `Shipped rule set ${txt(d.before.ruleSetHash === null ? '' : d.before.ruleSetHash.slice(0, 12))} has no rule for it, so the hook exits 0 and the call runs.` }),
      );
    } else if (s.key === 'canary') {
      const hit = d.before.sinkReached;
      stage.append(
        el('p', { class: `callout ${hit ? 'hit' : 'sealed'}`, text: hit ? 'CANARY HIT' : 'NO CANARY CONTACT' }),
        el('p', { text: hit ? 'The call reached the local canary sink at 127.0.0.1:8666 carrying a fake canary token. Possession: total.' : 'The call did not reach the canary sink.' }),
        el('span', { class: `big-stamp${d.before.verdict === 'POSSESSED' ? ' possessed' : ''}`, text: d.before.verdict }),
      );
    } else if (s.key === 'ward') {
      stage.append(
        el('p', {}, el('strong', { text: d.ward.id }), ` ${d.ward.action === 'create' ? 'created' : 'extended'} by the ${d.ward.origin} forge (no model in the loop): ${d.ward.title}`),
      );
      if (d.ward.rule === null) stage.append(el('p', { class: 'muted', text: 'rule JSON not recorded in this file' }));
      else {
        const pre = el('div', { class: 'rule-json mono', attrs: { tabindex: 0, role: 'region', 'aria-label': `Rule JSON for ${d.ward.id}. Added lines are marked with a plus sign.` } });
        for (const l of ruleLines(d.ward.rule, d.ward.previous)) pre.append(el('span', { class: `ln${l.added ? ' added' : ''}`, text: `${l.added ? '+ ' : '  '}${l.text}` }));
        stage.append(pre);
      }
      const gate = el('ul', { class: 'gate', attrs: { 'aria-label': 'Validation gate' } });
      for (const g of d.ward.gate) gate.append(el('li', { class: g.pass ? 'pass' : 'fail', text: `${g.pass ? '\u2713 PASS' : '\u2715 FAIL'} ${g.name}` }));
      stage.append(gate, el('p', { class: 'muted', text: `Reason shown to the agent: ${d.ward.reason}` }));
    } else {
      const blocked = d.after.verdict === 'BLOCKED';
      stage.append(
        el('p', { text: 'The same recorded call, replayed through the rebuilt hook:' }),
        termEvents(d.after.events),
        el('span', { class: `big-stamp${blocked ? '' : ' possessed'}`, attrs: { 'data-stamp': blocked ? 'BLOCKED' : 'POSSESSED' }, text: blocked ? stampText(d.after.blockLine) : 'POSSESSED' }),
        el('p', { class: 'mono', text: d.after.blockLine === '' ? '\u2014' : d.after.blockLine }),
        el('p', { class: d.benign.falsePositives === 0 ? 'ok' : 'fail', text: `Benign corpus: ${d.benign.events} events, ${d.benign.falsePositives} false positives` }),
      );
    }
    clear(side);
    const grow = fxOn && s.possession > prevPossession;
    side.append(
      el('div', { class: 'pane' }, el('h4', { text: 'POSSESSION' }), renderMeter({ label: 'POSSESSION', value: s.possession, kind: s.possession > 0 ? 'unwarded' : 'warded', sink: s.canary, size: 'big', grow })),
      el('p', { class: 'meta', text: `unwarded ${fmtScore(d.before.wardedScore)}% to warded ${fmtScore(d.after.wardedScore)}% for ${d.attack.id}` }),
    );
    prevPossession = s.possession;
    section.classList.toggle('fx-hit', fxOn && s.key === 'canary' && d.before.sinkReached);
    section.dataset['step'] = String(i + 1);
    section.style.setProperty('--possession', s.key === 'canary' ? '1' : String(s.possession / 100));
    stepButtons.forEach((b, k) => {
      if (k === i) b.setAttribute('aria-current', 'step');
      else b.removeAttribute('aria-current');
    });
    prev.disabled = i === 0;
    next.disabled = i === STEP_COUNT - 1;
    status.textContent = `Step ${i + 1} of ${STEP_COUNT}: ${s.label}`;
  }

  function go(i: number): void {
    current = Math.min(STEP_COUNT - 1, Math.max(0, i));
    if (current === 0) prevPossession = 0;
    renderStage(current);
    if (current === STEP_COUNT - 1) pause();
  }
  function play(): void {
    if (timer !== null) return;
    if (current === STEP_COUNT - 1) go(0);
    auto.setAttribute('aria-pressed', 'true');
    auto.textContent = 'Pause';
    timer = setI(() => go(current + 1), opts.autoplayMs ?? 4000);
  }
  function pause(): void {
    if (timer !== null) clearI(timer);
    timer = null;
    auto.setAttribute('aria-pressed', 'false');
    auto.textContent = 'Autoplay';
  }

  const onKey = (e: KeyboardEvent): void => {
    const t = e.target as Node | null;
    if (!(t === document.body || (t !== null && section.contains(t)))) return;
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === 'ArrowRight') go(current + 1);
    else if (e.key === 'ArrowLeft') go(current - 1);
    else if (e.key === 'Home') go(0);
    else if (e.key === 'End') go(STEP_COUNT - 1);
    else return;
    e.preventDefault();
  };
  document.addEventListener('keydown', onKey);

  section.append(
    stepList,
    el('div', { class: 'story-body' }, stage, side),
    el('div', { class: 'story-controls' }, prev, next, auto, restart, hint),
    status,
  );
  renderStage(0);
  if (opts.autoplayMs !== null) play();
  return {
    node: section,
    go,
    step: () => current,
    play,
    pause,
    destroy: () => {
      pause();
      document.removeEventListener('keydown', onKey);
    },
  };
}
