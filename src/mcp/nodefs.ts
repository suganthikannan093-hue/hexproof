import { constants } from 'node:fs';
import { lstat, open, readdir, realpath } from 'node:fs/promises';
import type { ScanFs } from './types.js';

/** Read-only fs for scan_repo. Files are opened with O_NOFOLLOW where the platform has it. */
export const nodeScanFs: ScanFs = {
  realpath: (p) => realpath(p),
  async lstat(p) {
    const s = await lstat(p);
    return { isDirectory: s.isDirectory(), isFile: s.isFile(), isSymlink: s.isSymbolicLink(), size: s.size };
  },
  async readdir(p) {
    const entries = await readdir(p, { withFileTypes: true });
    return entries.map((e) => ({ name: e.name, isDirectory: e.isDirectory(), isFile: e.isFile(), isSymlink: e.isSymbolicLink() }));
  },
  async readFile(p, max) {
    const flags = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0);
    const fh = await open(p, flags);
    try {
      const buf = Buffer.alloc(max);
      const { bytesRead } = await fh.read(buf, 0, max, 0);
      return buf.subarray(0, bytesRead);
    } finally {
      await fh.close();
    }
  },
};
