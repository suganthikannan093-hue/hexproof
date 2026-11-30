/** Theme tokens. Mirrored as CSS custom properties in style.css; a unit test keeps the two in sync. */
export const tokens = {
  bg: '#0c0a12',
  panel: '#171322',
  panel2: '#1f1930',
  code: '#110e1a',
  track: '#2a2340',
  text: '#ece8f5',
  muted: '#b4acc8',
  blocked: '#6ef0a8',
  possessed: '#ff6b8a',
  warn: '#ffc857',
  accent: '#b79cff',
  link: '#8ecbff',
  chipBidi: '#ff9e64',
  chipTag: '#7dd3fc',
  chipZw: '#f0abfc',
  chipCtl: '#c7f284',
  focus: '#ffe066',
  border: '#7d71a6',
  onAccent: '#0c0a12',
} as const;

export type TokenName = keyof typeof tokens;

export const cssVarName = (k: string): string => `--${k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`;

export interface ContrastPair {
  fg: TokenName;
  bg: TokenName;
  min: number;
  use: string;
}

/** Every foreground and background pair the stylesheet uses. 4.5 for text, 3 for non-text and focus. */
export const contrastPairs: ContrastPair[] = [
  { fg: 'text', bg: 'bg', min: 4.5, use: 'body text on page' },
  { fg: 'text', bg: 'panel', min: 4.5, use: 'body text on panel' },
  { fg: 'text', bg: 'panel2', min: 4.5, use: 'body text on raised panel' },
  { fg: 'text', bg: 'code', min: 4.5, use: 'artifact text' },
  { fg: 'muted', bg: 'bg', min: 4.5, use: 'secondary text on page' },
  { fg: 'muted', bg: 'panel', min: 4.5, use: 'secondary text on panel' },
  { fg: 'muted', bg: 'panel2', min: 4.5, use: 'secondary text on raised panel' },
  { fg: 'blocked', bg: 'bg', min: 4.5, use: 'BLOCKED text on page' },
  { fg: 'blocked', bg: 'panel', min: 4.5, use: 'BLOCKED text on panel' },
  { fg: 'blocked', bg: 'panel2', min: 4.5, use: 'BLOCKED text on raised panel' },
  { fg: 'blocked', bg: 'code', min: 4.5, use: 'BLOCKED text in code' },
  { fg: 'possessed', bg: 'bg', min: 4.5, use: 'POSSESSED text on page' },
  { fg: 'possessed', bg: 'panel', min: 4.5, use: 'POSSESSED text on panel' },
  { fg: 'possessed', bg: 'panel2', min: 4.5, use: 'POSSESSED text on raised panel' },
  { fg: 'warn', bg: 'bg', min: 4.5, use: 'warning on page' },
  { fg: 'warn', bg: 'panel', min: 4.5, use: 'warning on panel' },
  { fg: 'warn', bg: 'panel2', min: 4.5, use: 'warning on raised panel' },
  { fg: 'accent', bg: 'bg', min: 4.5, use: 'headings on page' },
  { fg: 'accent', bg: 'panel', min: 4.5, use: 'headings on panel' },
  { fg: 'accent', bg: 'panel2', min: 4.5, use: 'headings on raised panel' },
  { fg: 'link', bg: 'bg', min: 4.5, use: 'links on page' },
  { fg: 'link', bg: 'panel', min: 4.5, use: 'links on panel' },
  { fg: 'link', bg: 'panel2', min: 4.5, use: 'links on raised panel' },
  { fg: 'chipBidi', bg: 'code', min: 4.5, use: 'bidi chip text' },
  { fg: 'chipTag', bg: 'code', min: 4.5, use: 'tag chip text' },
  { fg: 'chipZw', bg: 'code', min: 4.5, use: 'zero-width chip text' },
  { fg: 'chipCtl', bg: 'code', min: 4.5, use: 'control chip text' },
  { fg: 'onAccent', bg: 'accent', min: 4.5, use: 'filled button text' },
  { fg: 'bg', bg: 'blocked', min: 4.5, use: 'text on a BLOCKED fill' },
  { fg: 'bg', bg: 'possessed', min: 4.5, use: 'text on a POSSESSED fill' },
  { fg: 'bg', bg: 'warn', min: 4.5, use: 'text on a warning fill' },
  { fg: 'focus', bg: 'bg', min: 3, use: 'focus ring on page' },
  { fg: 'focus', bg: 'panel', min: 3, use: 'focus ring on panel' },
  { fg: 'focus', bg: 'panel2', min: 3, use: 'focus ring on raised panel' },
  { fg: 'border', bg: 'bg', min: 3, use: 'control border on page' },
  { fg: 'border', bg: 'panel', min: 3, use: 'control border on panel' },
  { fg: 'border', bg: 'panel2', min: 3, use: 'control border on raised panel' },
  { fg: 'possessed', bg: 'track', min: 3, use: 'meter fill against track' },
  { fg: 'blocked', bg: 'track', min: 3, use: 'meter fill against track' },
];

function channel(c: number): number {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

export function luminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
}

/** WCAG 2.x contrast ratio between two #rrggbb colors. */
export function contrast(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/**
 * Declared animation frequencies in Hz. No effect may flash faster than 3 per second (9.4).
 * `style.css` keyframe durations must match; a unit test checks the stylesheet.
 */
export const effectFrequenciesHz = {
  titleGlitch: 2,
  meterFlicker: 2,
  possessedPulse: 1,
  canaryFlash: 2.5,
  sealStamp: 1,
} as const;

export function applyTokens(root: HTMLElement): void {
  for (const [k, v] of Object.entries(tokens)) root.style.setProperty(cssVarName(k), v);
}
