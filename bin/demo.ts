import { defaultIO, demoMain } from '../src/replay/cli.js';

process.exitCode = await demoMain(process.argv.slice(2), defaultIO());
