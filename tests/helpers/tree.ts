import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

/** Every file and directory under root with file contents, for byte-identity checks. */
export function snapshot(root: string, rel = ''): Record<string, string> {
  const out: Record<string, string> = {};
  for (const name of readdirSync(join(root, rel)).sort()) {
    const r = rel === '' ? name : `${rel}/${name}`;
    if (statSync(join(root, r)).isDirectory()) {
      out[`${r}/`] = 'dir';
      Object.assign(out, snapshot(root, r));
    } else out[r] = readFileSync(join(root, r)).toString('base64');
  }
  return out;
}
