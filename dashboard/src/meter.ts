import { el, fmtScore } from './dom.js';

export interface MeterOpts {
  /** visible label, for example "UNWARDED POSSESSION" */
  label: string;
  /** score 0 to 100; anything else renders as invalid */
  value: unknown;
  kind: 'unwarded' | 'warded';
  /** whether the canary sink was reached; null hides the marker */
  sink: boolean | null;
  size?: 'normal' | 'big' | 'small';
  /** play the fill-grow animation (only when effects are on) */
  grow?: boolean;
}

export function isScore(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 100;
}

/** role="meter" with the value always shown as text. Invalid input renders an explicit "invalid" note. */
export function renderMeter(o: MeterOpts): HTMLElement {
  const wrap = el('div', { class: 'meter-wrap' });
  if (!isScore(o.value)) {
    wrap.append(el('span', { class: 'meter-invalid', text: `${o.label}: invalid`, attrs: { 'data-error': 'true' } }));
    return wrap;
  }
  const v = o.value;
  const text = `${fmtScore(v)}%`;
  const sizeClass = o.size === 'big' ? ' big' : o.size === 'small' ? ' small' : '';
  const fill = el('span', { class: 'fill' });
  // toFixed avoids exponent notation (invalid CSS) for tiny values; the text and aria-valuenow keep the exact score
  fill.style.width = `${Number(v.toFixed(2))}%`;
  const meter = el(
    'div',
    {
      class: `meter ${o.kind}${sizeClass}${o.grow === true ? ' grow' : ''}${o.kind === 'unwarded' && v > 50 ? ' fx-flicker' : ''}`,
      attrs: { role: 'meter', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': v, 'aria-valuetext': text, 'aria-label': `${o.label} ${text}` },
    },
    fill,
  );
  wrap.append(el('span', { class: `meter-label${o.size === 'small' ? ' small' : ''}`, text: `${o.label} ${text}` }), meter);
  if (o.sink === true) wrap.append(el('span', { class: 'marker hit', text: '\u25B2 canary reached' }));
  else if (o.sink === false) wrap.append(el('span', { class: 'marker clean', text: '\u2713 no canary contact' }));
  return wrap;
}
