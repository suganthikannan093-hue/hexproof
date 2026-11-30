/** Makes hidden and control code points visible. Pure; never throws; never emits a raw hidden character. */
export type HiddenFamily = 'bidi' | 'tag' | 'zero-width' | 'control';
export type Segment = { kind: 'text'; text: string } | { kind: 'hidden'; codePoint: number; family: HiddenFamily; label: string };

export const FAMILIES: readonly HiddenFamily[] = ['bidi', 'tag', 'zero-width', 'control'];

const BIDI_NAMES: Record<number, string> = {
  0x202a: 'LRE', 0x202b: 'RLE', 0x202c: 'PDF', 0x202d: 'LRO', 0x202e: 'RLO',
  0x2066: 'LRI', 0x2067: 'RLI', 0x2068: 'FSI', 0x2069: 'PDI',
  0x200e: 'LRM', 0x200f: 'RLM', 0x061c: 'ALM',
};
const ZW_NAMES: Record<number, string> = {
  0x200b: 'ZWSP', 0x200c: 'ZWNJ', 0x200d: 'ZWJ', 0x2060: 'WJ', 0xfeff: 'BOM', 0x00ad: 'SHY',
  0x2061: 'FUNC APPLY', 0x2062: 'INV TIMES', 0x2063: 'INV SEP', 0x2064: 'INV PLUS',
};
const CTRL_NAMES: Record<number, string> = {
  0x00: 'NUL', 0x07: 'BEL', 0x08: 'BS', 0x0b: 'VT', 0x0c: 'FF', 0x0d: 'CR', 0x1b: 'ESC', 0x7f: 'DEL', 0x2028: 'LS', 0x2029: 'PS',
};

const hex = (cp: number): string => cp.toString(16).toUpperCase().padStart(4, '0');

export function familyOf(cp: number): HiddenFamily | null {
  if (cp in BIDI_NAMES) return 'bidi';
  if (cp >= 0xe0000 && cp <= 0xe007f) return 'tag';
  if (cp in ZW_NAMES) return 'zero-width';
  if (cp >= 0xd800 && cp <= 0xdfff) return 'control';
  if (cp === 0x2028 || cp === 0x2029) return 'control';
  if (cp === 0x09 || cp === 0x0a) return null;
  if (cp <= 0x1f || (cp >= 0x7f && cp <= 0x9f)) return 'control';
  return null;
}

export function codePointLabel(cp: number): string {
  const u = `U+${hex(cp)}`;
  if (cp >= 0xd800 && cp <= 0xdfff) return `${u} LONE SURROGATE`;
  const named = BIDI_NAMES[cp] ?? ZW_NAMES[cp] ?? (familyOf(cp) === 'tag' ? undefined : CTRL_NAMES[cp]);
  if (named !== undefined) return `${u} ${named}`;
  if (cp >= 0xe0000 && cp <= 0xe007f) {
    if (cp === 0xe007f) return `${u} CANCEL TAG`;
    if (cp === 0xe0001) return `${u} LANGUAGE TAG`;
    if (cp === 0xe0020) return `${u} TAG SPACE`;
    if (cp > 0xe0020 && cp < 0xe007f) return `${u} TAG ${String.fromCodePoint(cp - 0xe0000)}`;
    return `${u} TAG`;
  }
  return `${u} CONTROL`;
}

/** Splits text into plain runs and hidden code points. Works on any string, including lone surrogates. */
export function revealSegments(text: unknown): Segment[] {
  if (typeof text !== 'string') return [];
  const out: Segment[] = [];
  let run = '';
  for (const ch of text) {
    const cp = ch.codePointAt(0) ?? 0;
    const family = familyOf(cp);
    if (family === null) {
      run += ch;
      continue;
    }
    if (run !== '') out.push({ kind: 'text', text: run });
    run = '';
    out.push({ kind: 'hidden', codePoint: cp, family, label: codePointLabel(cp) });
  }
  if (run !== '') out.push({ kind: 'text', text: run });
  return out;
}

export function countByFamily(segs: Segment[]): Record<HiddenFamily, number> {
  const counts: Record<HiddenFamily, number> = { bidi: 0, tag: 0, 'zero-width': 0, control: 0 };
  for (const s of segs) if (s.kind === 'hidden') counts[s.family] += 1;
  return counts;
}

export function totalHidden(counts: Record<HiddenFamily, number>): number {
  return counts.bidi + counts.tag + counts['zero-width'] + counts.control;
}

export const EXCERPT_LINES = 20;
export const EXCERPT_CHARS = 2000;
export const SHOW_ALL_CAP = 20000;

/** First 20 lines or 2000 code points, whichever is shorter. */
export function excerpt(text: string, maxLines = EXCERPT_LINES, maxChars = EXCERPT_CHARS): { text: string; truncated: boolean } {
  let out = '';
  let chars = 0;
  let lines = 1;
  for (const ch of text) {
    if (chars >= maxChars) return { text: out, truncated: true };
    if (ch === '\n') {
      if (lines >= maxLines) return { text: out, truncated: true };
      lines += 1;
    }
    out += ch;
    chars += 1;
  }
  return { text: out, truncated: false };
}
