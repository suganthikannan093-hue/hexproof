# Hexproof

Work in progress (Kiroween 2026, Frankenstein category). Built with Kiro.

Hexproof blocks known, already-patched prompt-injection classes (A1 to A7) in AI coding agents with a deterministic Kiro PreToolUse hook, and replays a recorded attack corpus through that hook to show the result.

## Run the demo

No Kiro login, AWS account, environment variables, or network are needed. Node 20 or newer.

```
npm ci
npm run demo -- --no-serve
```

The demo builds `dist/ward-hook.mjs`, spawns it once per recorded event, writes `dashboard/public/results.json`, and prints a table with the unwarded and warded possession score and a verdict for each attack, plus the benign false-positive count. It exits non-zero if any attack is POSSESSED or any benign event is blocked. The dashboard step comes with the possession-dashboard spec.

Other commands: `npm run corpus:validate`, `npm run replay`. See [docs/corpus.md](docs/corpus.md).
