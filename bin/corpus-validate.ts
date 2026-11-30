import { defaultIO, validateMain } from '../src/replay/cli.js';

process.exitCode = validateMain(defaultIO());
