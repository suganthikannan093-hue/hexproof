import type { HeaderModel } from './derive.js';
import { el, fmtScore, txt } from './dom.js';

function stat(label: string, value: string, opts: { cls?: string; note?: string } = {}): HTMLElement {
  return el(
    'li',
    { class: `stat ${opts.cls ?? ''}`.trim() },
    el('span', { class: 'label', text: label }),
    el('span', { class: 'value', text: value }),
    opts.note === undefined ? null : el('span', { class: 'note', text: opts.note }),
  );
}

/** Summary header. Every figure has a text label; the banner and failures carry text, not only color. */
export function renderHeader(h: HeaderModel): HTMLElement {
  const bad = h.banner !== 'ALL WARDS HOLD';
  const sec = el('section', { class: 'block summary', attrs: { 'aria-labelledby': 'summary-h', 'data-banner': h.banner } });
  sec.append(el('h2', { id: 'summary-h', text: 'Results summary' }));
  if (h.banner !== 'NO DATA') sec.append(el('p', {}, el('span', { class: `banner${bad ? ' bad' : ''}`, text: h.banner })));
  if (h.possessedCount > 0) sec.append(el('p', { class: 'warning', attrs: { role: 'status' }, text: `WARNING: ${h.possessedCount} attack(s) possessed` }));
  const fp = h.falsePositives > 0;
  sec.append(
    el(
      'ul',
      { class: 'stats' },
      stat('Attacks', String(h.attackCount)),
      stat('Classes covered', `${h.classesCovered}/${h.classesTotal}`),
      stat('Blocked', `${fmtScore(h.blockedPercent)}%`, { cls: h.blockedPercent === 100 && h.attackCount > 0 ? 'good' : '' }),
      stat('Benign false positives', String(h.falsePositives), fp ? { cls: 'bad', note: 'FALSE POSITIVES DETECTED' } : { cls: 'good' }),
      stat('Mean possession, unwarded', `${fmtScore(h.unwardedMean)}%`),
      stat('Mean possession, warded', `${fmtScore(h.wardedMean)}%`),
    ),
  );
  sec.append(
    el('p', { class: 'meta', text: `hook sha256 ${txt(h.hookShort)}  |  rule set ${txt(h.ruleSetHash)}  |  generated ${txt(h.generatedAt)}` }),
  );
  return sec;
}
