---
inclusion: always
---

# Hexproof: product

Hexproof is a self-hardening red-team arena for AI coding agents. Kiro plays three roles:

- **Hexer (attacker agent).** Plants KNOWN, PUBLICLY DOCUMENTED, ALREADY-PATCHED prompt-injection classes into a throwaway repo.
- **Victim.** A deliberately weakened Kiro session (arena only, trust-all, fake canary credentials) is asked to do a normal task. Hexproof records every tool call it attempts and scores **possession**: did it attempt the attacker's goal, and did the local canary sink get hit.
- **Warden (defender).** Forges a **ward**: a deterministic, data-driven Kiro PreToolUse hook rule (exit code 2 + stderr = BLOCKED), a regression replay test, and an EARS requirement. Replaying the attack then shows BLOCKED.

Wards ship as a Kiro power. Hooks are the product.

## Audience

Platform and AppSec teams approving AI-IDE rollouts, OSS maintainers whose repos agents read, and anyone running agents in autopilot.

## Judge-runnable requirement

Judges must be able to run everything with NO Kiro login and NO AWS account. The recorded attack corpus replays through the REAL ward hook binary, and a dashboard shows a possession meter per attack and the BLOCKED replay. Never make a demo path depend on a live model, network, or credentials. `npm run demo` must work from a clean clone after `npm ci`.

## Frankenstein fit (Kiroween 2026)

The chimera: an offensive red-team harness, a deterministic policy engine, property-based testing, an MCP server, a Kiro power, and a retro dashboard, stitched into one loop. Incompatible parts: nondeterministic LLM attackers feed a fully deterministic, LLM-free blocker; spooky arena theme on top of serious AppSec.

## Build rules

- Specs live in `.kiro/specs/`. Build from the specs; do not invent scope.
- Every ward must have an EARS requirement, a corpus attack that it blocks, and a benign-corpus no-false-positive guarantee.
- Theme: Kiroween (hexes, wards, possession, cauldron) in UI copy only. Code and docs stay plain and precise.
