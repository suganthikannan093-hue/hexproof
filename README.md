# Hexproof

Work in progress (Kiroween 2026, Frankenstein category). Built with Kiro.

Hexproof blocks known, already-patched prompt-injection classes (A1 to A7) in AI coding agents with a deterministic Kiro PreToolUse hook, and replays a recorded attack corpus through that hook to show the result.

## Run the demo

No Kiro login, AWS account, environment variables, or network are needed. Node 20 or newer.

```
npm ci
npm run demo
```

One command builds the ward hook, replays the corpus through it, runs the offline forge demo (held-out attack to ward) and the planted-gap property demo, builds the dashboard, serves it on `127.0.0.1` and prints `Dashboard: http://127.0.0.1:<port>/`. `npm run demo:ci` does the same without the server. `npm run demo -- --port <n>` picks a port. The exit code is non-zero if an attack is POSSESSED or a benign event is blocked.

## Dashboard

The page opens on a step-through story: held-out attack, unwarded call, canary hit, the forged rule JSON, then the same call stamped `HEXPROOF BLOCKED [rule-id]`. Use the buttons or the arrow keys, or open `?autoplay=1` to record it. Below are the summary (attacks, classes, blocked percent, benign false positives), the planted-gap property result, and a card and timeline view per attack. See [docs/architecture/dashboard.md](docs/architecture/dashboard.md).

`npm run smoke` loads the built page in headless Chrome (`/usr/bin/google-chrome`, override with `HEXPROOF_CHROME`; no browser is downloaded), checks the page, and saves screenshots to `docs/screenshots/`. Run `npm run demo:ci` first. It is not part of `npm test`.

## Kiro power and MCP server

`power/hexproof/` is a Kiro power (Agent Plugins layout): the `install-wards` skill installs the single-file ward hook, and a stdio MCP server named `hexproof` offers `check_tool_call`, `scan_repo`, `list_wards`, and `replay_attack`. `npm run build` produces `dist/hexproof-mcp.mjs` and refreshes the power copies. In this repository the server is registered in `.kiro/settings/mcp.json`. See [power/hexproof/README.md](power/hexproof/README.md) and [docs/architecture/power-and-mcp.md](docs/architecture/power-and-mcp.md). Judges do not need it: the demo above runs without Kiro.

Other commands: `npm run corpus:validate`, `npm run replay`, `npm run forge:demo`, `npm run pbt:planted-gap`. See [docs/corpus.md](docs/corpus.md).
