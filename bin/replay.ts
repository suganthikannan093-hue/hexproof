import { defaultIO, replayMain } from '../src/replay/cli.js';

process.exitCode = await replayMain(process.argv.slice(2), defaultIO());
