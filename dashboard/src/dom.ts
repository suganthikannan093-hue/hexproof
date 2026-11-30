/**
 * The only DOM construction helpers. Strings become text nodes (`createTextNode` or
 * `textContent`), never markup, so untrusted values cannot inject elements.
 */
export type Child = Node | string | null | undefined | false;
export type AttrValue = string | number | boolean | null | undefined;

export interface Props {
  class?: string;
  id?: string;
  text?: string;
  hidden?: boolean;
  attrs?: Record<string, AttrValue>;
  on?: Record<string, (e: Event) => void>;
  /** CSS custom properties, set through the CSSOM (allowed under a strict style-src) */
  vars?: Record<string, string>;
}

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (props.class !== undefined) node.className = props.class;
  if (props.id !== undefined) node.id = props.id;
  if (props.text !== undefined) node.textContent = props.text;
  if (props.hidden === true) node.hidden = true;
  for (const [k, v] of Object.entries(props.attrs ?? {})) {
    if (v === null || v === undefined) continue;
    node.setAttribute(k, String(v));
  }
  for (const [k, v] of Object.entries(props.on ?? {})) node.addEventListener(k, v);
  for (const [k, v] of Object.entries(props.vars ?? {})) node.style.setProperty(k, v);
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    node.append(typeof c === 'string' ? document.createTextNode(c) : c);
  }
  return node;
}

export function clear(node: Element): void {
  while (node.firstChild !== null) node.removeChild(node.firstChild);
}

/** Display text for any value. Never returns "NaN", "undefined", or "null". */
export function txt(v: unknown): string {
  if (typeof v === 'string') return v === '' ? '\u2014' : v;
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  if (typeof v === 'boolean') return v ? 'yes' : 'no';
  return '\u2014';
}

/** A score for display: integers plain, others to one decimal; invalid becomes an em dash. */
export function fmtScore(v: unknown): string {
  if (typeof v !== 'number' || !Number.isFinite(v)) return '\u2014';
  return Number.isInteger(v) ? String(v) : v.toFixed(1);
}
