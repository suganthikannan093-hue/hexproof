import { main } from '../src/mcp/main.js';

main().catch((e: unknown) => {
  process.stderr.write(`hexproof-mcp failed to start: ${e instanceof Error ? e.message : 'unknown error'}\n`);
  process.exit(1);
});
