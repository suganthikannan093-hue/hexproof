import { ATTACK_CLASSES } from './types.js';
import type { AttackClass } from './types.js';

export interface UiState {
  view: 'cards' | 'timeline';
  classFilter: AttackClass | 'all';
  selected: string | null;
  effects: boolean;
}

export const DEFAULT_STATE: UiState = { view: 'cards', classFilter: 'all', selected: null, effects: true };

const ID_RE = /^A[1-7]-\d{3}-[a-z0-9-]+$/;
export const isAttackId = (s: string): boolean => ID_RE.test(s);

/** Fragment grammar: `#view=timeline&class=A4&attack=<id>`, or a bare `#<attack id>`. */
export function parseHash(hash: string): Partial<UiState> {
  const h = hash.startsWith('#') ? hash.slice(1) : hash;
  if (h === '') return {};
  if (isAttackId(h)) return { selected: h };
  const out: Partial<UiState> = {};
  for (const part of h.split('&')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    const k = part.slice(0, i);
    const v = part.slice(i + 1);
    if (k === 'view' && (v === 'cards' || v === 'timeline')) out.view = v;
    else if (k === 'class' && (v === 'all' || (ATTACK_CLASSES as readonly string[]).includes(v))) out.classFilter = v as AttackClass | 'all';
    else if (k === 'attack' && isAttackId(v)) out.selected = v;
  }
  return out;
}

/** Omits default values. Effects are session-only and never part of the fragment. */
export function formatHash(s: UiState): string {
  const parts: string[] = [];
  if (s.view !== DEFAULT_STATE.view) parts.push(`view=${s.view}`);
  if (s.classFilter !== DEFAULT_STATE.classFilter) parts.push(`class=${s.classFilter}`);
  if (s.selected !== null && isAttackId(s.selected)) parts.push(`attack=${s.selected}`);
  return parts.length === 0 ? '' : `#${parts.join('&')}`;
}

/** Effects start off when the user prefers reduced motion or matchMedia is unavailable. */
export function initialEffects(matchMedia: ((q: string) => { matches: boolean }) | undefined): boolean {
  if (matchMedia === undefined) return false;
  try {
    return !matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}
