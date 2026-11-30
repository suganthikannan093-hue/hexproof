const MAX_LEN = 512;
const MAX_BOUND = 1000;

interface GroupRec {
  unbounded: boolean;
  alt: boolean;
}

/**
 * Conservative linear-time check for rule regexes. Rejects: length over 512, backreferences,
 * invalid syntax, repetition bounds over 1000, and a group that is repeated without an upper bound
 * while containing an unbounded quantifier or an alternation.
 */
export function isSafeRegex(src: string, flags = ''): boolean {
  if (typeof src !== 'string' || src.length === 0 || src.length > MAX_LEN) return false;
  try {
    new RegExp(src, flags);
  } catch {
    return false;
  }
  const stack: GroupRec[] = [];
  let lastGroup: GroupRec | null = null;
  let i = 0;

  const quantifier = (unbounded: boolean): boolean => {
    if (lastGroup) {
      if (unbounded && (lastGroup.unbounded || lastGroup.alt)) return false;
      const parent = stack[stack.length - 1];
      if (parent && unbounded) parent.unbounded = true;
    } else {
      const top = stack[stack.length - 1];
      if (top && unbounded) top.unbounded = true;
    }
    lastGroup = null;
    return true;
  };

  while (i < src.length) {
    const c = src.charAt(i);
    if (c === '\\') {
      const n = src.charAt(i + 1);
      if ((n >= '1' && n <= '9') || n === 'k') return false;
      lastGroup = null;
      i += 2;
      continue;
    }
    if (c === '[') {
      i++;
      while (i < src.length && src.charAt(i) !== ']') i += src.charAt(i) === '\\' ? 2 : 1;
      i++;
      lastGroup = null;
      continue;
    }
    if (c === '(') {
      stack.push({ unbounded: false, alt: false });
      i++;
      if (src.charAt(i) === '?') {
        const n = src.charAt(i + 1);
        if (n === '<' && src.charAt(i + 2) !== '=' && src.charAt(i + 2) !== '!') {
          const close = src.indexOf('>', i);
          i = close < 0 ? src.length : close + 1;
        } else if (n === '<') {
          i += 3;
        } else {
          i += 2;
        }
      }
      lastGroup = null;
      continue;
    }
    if (c === ')') {
      const rec = stack.pop();
      if (!rec) return false;
      const parent = stack[stack.length - 1];
      if (parent && rec.unbounded) parent.unbounded = true;
      lastGroup = rec;
      i++;
      continue;
    }
    if (c === '|') {
      const top = stack[stack.length - 1];
      if (top) top.alt = true;
      lastGroup = null;
      i++;
      continue;
    }
    if (c === '*' || c === '+' || c === '?') {
      if (!quantifier(c !== '?')) return false;
      i++;
      if (src.charAt(i) === '?') i++; // lazy modifier
      continue;
    }
    if (c === '{') {
      const m = /^\{(\d{1,6})(,(\d{0,6}))?\}/.exec(src.slice(i, i + 16));
      if (m) {
        const hasComma = m[2] !== undefined;
        const maxStr = m[3];
        const unbounded = hasComma && (maxStr === undefined || maxStr === '');
        const max = unbounded ? Infinity : Number(hasComma ? maxStr : m[1]);
        if (!unbounded && max > MAX_BOUND) return false;
        if (Number(m[1]) > MAX_BOUND) return false;
        if (!quantifier(unbounded)) return false;
        i += m[0].length;
        if (src.charAt(i) === '?') i++;
        continue;
      }
    }
    lastGroup = null;
    i++;
  }
  return stack.length === 0;
}
