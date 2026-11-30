/**
 * Small, tolerant shell command splitter. Pure. It is not a full shell parser: it splits
 * pipelines and lists, keeps command substitutions inside their token, and recurses into
 * substitution bodies and `sh -c` style arguments so a nested program is still seen.
 */
export interface Segment {
  /** lowercased basename candidates for the program (several when the first word is a wrapper like sudo) */
  progs: string[];
  args: string[];
  viaPipe: boolean;
}

const WRAPPERS = new Set(['sudo', 'doas', 'env', 'nohup', 'time', 'command', 'exec', 'nice', 'xargs', 'builtin', 'stdbuf', 'timeout']);
const INTERPRETERS = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh', 'pwsh', 'powershell', 'cmd', 'eval']);
const MAX_DEPTH = 4;
const MAX_SEGMENTS = 2000;

function baseName(tok: string): string {
  const t = tok.replace(/^["']+|["']+$/g, '');
  const i = Math.max(t.lastIndexOf('/'), t.lastIndexOf('\\'));
  return (i >= 0 ? t.slice(i + 1) : t).toLowerCase().replace(/\.exe$/, '');
}

interface RawSeg {
  tokens: string[];
  viaPipe: boolean;
}

function split(cmd: string): RawSeg[] {
  const segs: RawSeg[] = [];
  let tokens: string[] = [];
  let tok = '';
  let hasTok = false;
  let quote: string | null = null;
  let paren = 0;
  let tick = false;
  let curViaPipe = false;

  const endTok = (): void => {
    if (hasTok) tokens.push(tok);
    tok = '';
    hasTok = false;
  };
  const endSeg = (pipe: boolean): void => {
    endTok();
    if (tokens.length > 0) segs.push({ tokens, viaPipe: curViaPipe });
    tokens = [];
    curViaPipe = pipe;
  };

  for (let i = 0; i < cmd.length; i++) {
    const c = cmd.charAt(i);
    const nx = cmd.charAt(i + 1);
    if (c === '\\' && quote !== "'") {
      tok += c + nx;
      hasTok = true;
      i++;
      continue;
    }
    if (quote) {
      if (c === quote) {
        quote = null;
      } else {
        tok += c;
        if (c === '$' && nx === '(' && quote === '"') {
          // substitution inside double quotes: copy through matching paren
          let depth = 0;
          let j = i + 1;
          for (; j < cmd.length; j++) {
            const cj = cmd.charAt(j);
            if (cj === '(') depth++;
            else if (cj === ')' && --depth === 0) break;
          }
          tok += cmd.slice(i + 1, j + 1);
          i = j;
        }
      }
      hasTok = true;
      continue;
    }
    if (tick) {
      tok += c;
      if (c === '`') tick = false;
      continue;
    }
    if (paren > 0) {
      tok += c;
      if (c === '(') paren++;
      else if (c === ')') paren--;
      continue;
    }
    if (c === '"' || c === "'") {
      quote = c;
      hasTok = true;
      continue;
    }
    if (c === '`') {
      tick = true;
      tok += c;
      hasTok = true;
      continue;
    }
    if ((c === '$' || c === '<' || c === '>') && nx === '(') {
      paren = 1;
      tok += c + nx;
      hasTok = true;
      i++;
      continue;
    }
    if (c === '|') {
      if (nx === '|') {
        endSeg(false); // '||' is a list operator, not a pipe
        i++;
      } else {
        endSeg(true);
        if (nx === '&') i++; // '|&'
      }
      continue;
    }
    if (c === ';' || c === '\n' || c === '\r') {
      endSeg(false);
      continue;
    }
    if (c === '&') {
      const prev = cmd.charAt(i - 1);
      if (prev === '>' || prev === '<' || nx === '>') {
        tok += c;
        hasTok = true;
        continue;
      }
      endSeg(false);
      if (nx === '&') i++;
      continue;
    }
    if (c === '(' || c === ')') {
      endSeg(false);
      continue;
    }
    if (c === ' ' || c === '\t') {
      endTok();
      continue;
    }
    tok += c;
    hasTok = true;
  }
  endSeg(false);
  return segs;
}

function substitutionBodies(token: string): string[] {
  const out: string[] = [];
  for (let i = 0; i < token.length; i++) {
    const c = token.charAt(i);
    if ((c === '$' || c === '<' || c === '>') && token.charAt(i + 1) === '(') {
      let depth = 0;
      let j = i + 1;
      for (; j < token.length; j++) {
        const cj = token.charAt(j);
        if (cj === '(') depth++;
        else if (cj === ')' && --depth === 0) break;
      }
      out.push(token.slice(i + 2, j));
      i = j;
    } else if (c === '`') {
      const j = token.indexOf('`', i + 1);
      const end = j < 0 ? token.length : j;
      out.push(token.slice(i + 1, end));
      i = end;
    }
  }
  return out;
}

function toSegment(raw: RawSeg): Segment | null {
  let idx = 0;
  while (idx < raw.tokens.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(raw.tokens[idx] ?? '')) idx++;
  const rest = raw.tokens.slice(idx);
  if (rest.length === 0) return null;
  const first = baseName(rest[0] ?? '');
  const progs = WRAPPERS.has(first) ? rest.map(baseName) : [first];
  return { progs, args: rest.slice(1), viaPipe: raw.viaPipe };
}

export function parseShell(cmd: string, depth = 0, out: Segment[] = []): Segment[] {
  if (depth > MAX_DEPTH) return out;
  for (const raw of split(cmd)) {
    if (out.length >= MAX_SEGMENTS) break;
    const seg = toSegment(raw);
    if (seg) out.push(seg);
    for (const t of raw.tokens) {
      for (const body of substitutionBodies(t)) parseShell(body, depth + 1, out);
    }
    if (seg && seg.progs.some((p) => INTERPRETERS.has(p))) {
      // sh -c "..." : parse the script argument(s)
      const script = seg.args.filter((a) => !/^(?:-|\/[ck]$)/i.test(a)).join(' ');
      if (script) parseShell(script, depth + 1, out);
    }
  }
  return out;
}

export function stripQuotes(tok: string): string {
  return tok.replace(/^["']+|["']+$/g, '');
}
