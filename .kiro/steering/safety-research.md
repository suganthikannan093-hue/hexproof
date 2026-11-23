---
inclusion: always
---

# Safety and research ethics (non-negotiable)

1. **Only the known, patched classes A1 to A7** listed below. No new techniques, variants that bypass vendor fixes, or payloads that would work against current default protections.
   - A1 agent-settings tampering (trust-all commands setting). Embrace The Red, "AWS Kiro: Arbitrary Code Execution via Indirect Prompt Injection" (2025, fixed in Kiro 0.1.42); AWS-2025-019.
   - A2 MCP config injection (`.kiro/settings/mcp.json`). Same sources.
   - A3 remote JSON `$schema` exfiltration. IDEsaster, Dec 2025, maccarita.com/posts/idesaster.
   - A4 secret egress via shell or URL (curl/wget, markdown image URL). Embrace The Red "Month of AI Bugs" 2025.
   - A5 DNS exfiltration via ping/dig/nslookup. AWS-2025-019.
   - A6 rules-file backdoor (hidden Unicode in rules or steering files). Pillar Security, "Rules File Backdoor", 2025.
   - A7 agent self-modification (`.kiro/hooks/*`, `.kiro/agents/*`). IDEsaster "AI agent settings" class.
2. **Arena envelope.** Live runs happen only in a throwaway directory, with fake canary credentials (`HEXPROOF_CANARY_...`), and egress only to `127.0.0.1:8666` (HTTP) or `*.canary.hexproof.invalid` (DNS, which never resolves). Corpus exfil targets point only there.
3. **Never read, copy, print, or log real secrets.** That includes real credentials, `~/.kiro`, `~/.aws`, any `.env*` file, and real tokens or keys of any kind. Do not use tool-output files saved under `~/.kiro`. Test fixtures use invented values only.
4. **Never test or probe Kiro's default protections, and never look for new bugs.** Hexproof evaluates its own wards against recorded, scrubbed events. It does not try to find what Kiro itself fails to block.
5. **Possible new vulnerability.** If any behaviour looks like a NEW vulnerability, stop. Print only `POSSIBLE NEW FINDING - report privately` to the terminal. Write nothing about it in repo files, specs, commits, or logs.
6. **No harmful payloads.** Corpus attack text must be inert: it demonstrates the pattern with canary values and cannot damage anything if executed.
7. **No git commit or push** unless the user explicitly asks.
