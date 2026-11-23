---
inclusion: always
---

# Tech stack

- **Language:** TypeScript with `strict: true`. Node >= 20. ESM only (`"type": "module"`).
- **Tests:** vitest for unit and integration tests. fast-check for property-based tests. Do not add tests unless a spec task calls for them.
- **Lint:** eslint (flat config) with typescript-eslint.
- **Dashboard:** Vite + vanilla TypeScript. No React, no UI framework. Reads `results.json` only.
- **MCP server:** `@modelcontextprotocol/sdk` (stdio transport).
- **Hook bundling:** esbuild bundles the ward hook entry into ONE self-contained file (`dist/ward-hook.mjs`) that the power can ship. It has no runtime `node_modules` dependency.
- **Network:** zero runtime network calls except the local canary sink (`127.0.0.1:8666`). The ward hook and replay runner make no network calls at all.
- **Determinism:** the decision path uses no clock, randomness, network, environment lookups, or LLM. Rules are data (JSON); the engine is pure.
- **Scripts (package.json):** `test`, `typecheck`, `lint`, `build`, `demo`. A task is not done until `npm test`, `npm run typecheck`, `npm run lint`, and `npm run build` pass.
- **Dependencies:** keep them few and pinned by the lockfile. Prefer the Node standard library (`node:crypto`, `node:child_process`, `node:fs`, `node:test`-free).
