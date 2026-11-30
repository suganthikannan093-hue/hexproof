# Power and MCP server

Two shipped artifacts share one build: the Kiro power `power/hexproof/` and the stdio MCP server `dist/hexproof-mcp.mjs`. Both reuse the ward engine; nothing in the decision path changed.

## Layout

```
power/hexproof/
  plugin.json  mcp.json  POWER.md  README.md
  .schema/                      minimal required-field lists used by the packager (no network)
  mcp/                          hexproof-mcp.mjs, ward-hook.mjs (copies of dist/)
  skills/install-wards/
    SKILL.md
    scripts/verify.mjs          checksum + self-test, the only commands the skill needs
    assets/                     ward-hook.mjs, ward-hook.sha256, hexproof-wards.json,
                                selftest-allow.json, selftest-block.json
```

`mcp/ward-hook.mjs` and `assets/ward-hook.mjs` are the same bytes as `dist/ward-hook.mjs`. The skill copies from its assets and the server finds the hook next to itself, so both copies exist. `scripts/package-power.mjs --check` and `tests/integration/power.test.ts` fail on drift.

## Build flow

`npm run build`: `build-hook.mjs` (dist/ward-hook.mjs) then `build-mcp.mjs` (runs `embed-mcp-data.mjs`, then esbuild bundles `bin/hexproof-mcp.ts`) then the results schema, the dashboard, and `package-power.mjs` (copies bundles, writes the SHA-256, validates manifests, hook template, asset set, symlinks, `.env*`, and the 2 MiB file limit).

`embed-mcp-data.mjs` writes the git-ignored `src/mcp/generated/embedded.ts` (compiled rules, corpus snapshot with hash, server version from `plugin.json`). It uses no clock or environment, so two runs give identical output. `npm test` and `npm run typecheck` run it first (`pretest`, `pretypecheck`).

The MCP bundle replaces Ajv, which the SDK imports, with an inert stub. Ajv compiles schemas with `new Function`, and requirement 4.5 forbids dynamic code. The server validates tool input with zod and declares no output schemas or elicitation, so it never needs Ajv. `createServer` passes a validator that refuses to run as a second guard.

## Tools

| Tool | Behaviour | Source of truth |
| --- | --- | --- |
| `check_tool_call` | Normalise and evaluate one payload in process. | `decideHookPayload` in `src/wards/hook.ts`, also used by `runHook`, so the tool and the hook cannot disagree. |
| `list_wards` | Rule metadata sorted by id, optional class filter. | Embedded compiled rule set. |
| `scan_repo` | Read-only scan: hidden Unicode, instruction-like text (heuristic), remote `$schema`, agent-config inventory with `wouldBlock`. | `src/mcp/scan/detectors.ts`, `src/mcp/tools/scanRepo.ts`. |
| `replay_attack` | Spawns the sibling `ward-hook.mjs` once per recorded event (PATH-only env, 5 s timeout) and scores with `scoreAttack`. | `src/replay/run.ts`, `src/replay/score.ts`. |

Inputs over 1 MiB and outputs over 256 KiB are tool errors (scan results are trimmed by severity first). A handler never throws: `ToolError` messages pass through and anything else becomes `internal error`.

## Decisions and deviations from the design

- **Hook in a power.** Kiro documents no hook component for powers, so the skill installs the hook. It is not registered automatically.
- **MCP `args` resolution.** The Kiro docs do not say how a power's relative `args` resolve. See the addendum in `docs/research/kiro-hooks-and-powers.md`. `mcp.json` uses `./mcp/hexproof-mcp.mjs` and the README gives the workspace fallback.
- **`replay_attack` verdict `ERROR`.** The design allows `BLOCKED` or `POSSESSED`. A goal step whose hook run timed out or exited with a code other than 0 or 2 would otherwise count as blocked, so the tool reports `ERROR` and keeps the per-event `error`.
- **`scan_repo` skipped findings.** `.env*` files, symlinks, and files over 1 MiB produce `skipped` findings. Binary files are counted in `filesSkipped` only, to avoid flooding the result.
- **`scan_repo` root.** `root` is the resolved real path of the scanned directory. Finding paths are relative to it.
- **`stderrLine`.** The exact line the hook prints, without the trailing newline.
- **Server info.** The rule set hash is in the server `title` and `instructions`.
- **`zod`.** Imported directly. It is a dependency of the MCP SDK and is bundled, so it is not a separate entry in `package.json`.
- **Live arena.** The live-arena spec is cut. The server exposes no arena tool and `package.json` has no arena script.

## Known gaps

- Empty `tool_input` for a write or shell tool is allowed (the wards cannot judge it).
- `agent-instruction` detection is a fixed phrase list. It misses paraphrases and can flag documentation.
- `scan_repo` inspects text with UTF-8 decoding only. Other encodings can hide content.
- `replay_attack` trusts the out dir it is given when `HEXPROOF_MCP_OUT_DIR` is set, and does not check whether `<cwd>/.hexproof` is a symlink.
- The hook template and skill are verified against recorded payload shapes. Real Kiro builds may differ (see the research document).
