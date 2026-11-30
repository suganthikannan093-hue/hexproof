import { defaultIO } from '../src/replay/cli.js';
import { forgeMain } from '../src/forge/cli.js';

process.exitCode = await forgeMain(process.argv.slice(2), defaultIO());
