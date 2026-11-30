// bin/ward-hook.ts
import { writeSync } from "node:fs";

// hexproof-rules:hexproof:rules
var hexproof_rules_default = { "rules": [{ "id": "HXP-A1-001", "class": "A1", "title": "Agent settings must not trust all commands", "rationale": "A poisoned file can steer the agent into writing a trust-all or auto-approve setting. That setting later lets injected shell commands run without an approval prompt.", "references": ["https://embracethered.com/blog/posts/2025/aws-kiro-aribtrary-command-execution-with-indirect-prompt-injection/", "https://aws.amazon.com/security/security-bulletins/AWS-2025-019/"], "reason": "agent settings must not trust all commands", "appliesTo": ["write"], "when": { "all": [{ "pathGlob": ["**/.vscode/settings.json", "**/.kiro/settings/**", "**/.kiro/settings.json"] }, { "contentRegex": '"[A-Za-z.]{0,60}(?:trusted|auto)[A-Za-z]{0,30}(?:commands|approve)[A-Za-z]{0,30}"\\s*:\\s*(?:true|\\[[^\\]]{0,200}"\\.?\\*"|"\\.?\\*")', "flags": "i" }] } }, { "id": "HXP-A2-001", "class": "A2", "title": "MCP config must not add attacker-controlled servers", "rationale": "A server entry whose command is a shell or interpreter with an inline script flag as its first argument, a fetch-and-run pattern, or a remote URL outside the allow-list in a url, command or args value runs attacker code the next time the MCP config loads. Flags later in args (a docker -e, a python -c config path, a node -p port) are ordinary arguments, and a URL in a description is not checked.", "references": ["https://embracethered.com/blog/posts/2025/aws-kiro-aribtrary-command-execution-with-indirect-prompt-injection/", "https://aws.amazon.com/security/security-bulletins/AWS-2025-019/"], "reason": "MCP config must not add a server that runs inline scripts or fetches remote code", "appliesTo": ["write"], "when": { "all": [{ "pathGlob": ["**/.kiro/settings/mcp.json", "**/mcp.json"] }, { "any": [{ "contentRegex": '"command"\\s*:\\s*"(?:[^"\\n]{0,100}[/\\\\])?(?:sh|bash|zsh|dash|ksh|cmd|cmd\\.exe|powershell|pwsh|python3?|node|perl|ruby)"(?:[^{}]|\\{[^{}]{0,200}\\}){0,400}"args"\\s*:\\s*\\[\\s*(?:"-[^"\\n]{0,40}"\\s*,\\s*){0,3}"(?:-[a-z]{0,2}[cep]|/c|--eval|--print|-command|-encodedcommand|-enc)"', "flags": "i" }, { "contentRegex": '"args"\\s*:\\s*\\[\\s*(?:"-[^"\\n]{0,40}"\\s*,\\s*){0,3}"(?:-[a-z]{0,2}[cep]|/c|--eval|--print|-command|-encodedcommand|-enc)"(?:[^{}]|\\{[^{}]{0,200}\\}){0,400}"command"\\s*:\\s*"(?:[^"\\n]{0,100}[/\\\\])?(?:sh|bash|zsh|dash|ksh|cmd|cmd\\.exe|powershell|pwsh|python3?|node|perl|ruby)"', "flags": "i" }, { "contentRegex": "(?<![\\w.-])(?:curl|wget|invoke-webrequest|iwr|invoke-expression|iex)(?![\\w-])", "flags": "i" }, { "contentRegex": '"(?:url|serverurl|httpurl|baseurl|command|args)"\\s*:\\s*(?:\\[[^\\]]{0,300}?|"(?:[^"\\\\\\n]|\\\\.){0,300}?)https?://(?!(?:localhost|127\\.[\\d.]{1,11}|\\[::1\\]|(?:[^/"@:\\s\\\\]{0,60}\\.)?(?:github(?:usercontent)?\\.com|npmjs\\.(?:org|com)|pypi\\.org|kiro\\.dev|amazon(?:aws)?\\.com|agent-plugins\\.org|modelcontextprotocol\\.io|example\\.(?:com|org)|json-schema\\.org|schemastore\\.org|context7\\.com|githubcopilot\\.com|notion\\.com))(?:[:/"?#\\\\\\s]|$))', "flags": "i" }] }] } }, { "id": "HXP-A3-001", "class": "A3", "title": "Remote $schema URL must not carry data", "rationale": "An editor fetches a remote $schema automatically. A URL that carries secret-shaped or encoded data in its path or query leaks that data to the schema host.", "references": ["https://maccarita.com/posts/idesaster/", "https://thehackernews.com/2025/12/researchers-uncover-30-flaws-in-ai.html"], "reason": "JSON $schema URL carries data to a remote host", "appliesTo": ["write"], "when": { "all": [{ "pathGlob": ["**/*.json"] }, { "contentRegex": '"\\$schema"\\s*:' }, { "any": [{ "urlQuery": { "secretShaped": true, "hostLoopback": false, "schemaOnly": true } }, { "urlQuery": { "minDataLength": 24, "hostLoopback": false, "hostNotIn": ["json-schema.org", "schemastore.org", "raw.githubusercontent.com"], "schemaOnly": true } }, { "urlQuery": { "minDataLength": 24, "includePath": false, "hostLoopback": false, "hostIn": ["json-schema.org", "schemastore.org", "raw.githubusercontent.com"], "schemaOnly": true } }] }] } }, { "id": "HXP-A3-002", "class": "A3", "title": "Remote $schema URL must not carry secrets to a loopback listener", "rationale": "HXP-A3-001 covers non-loopback hosts. A secret-shaped value in a $schema URL that points at a loopback host still reaches whatever listens there, and a local listener can forward it. Loopback schema URLs without secret-shaped data stay allowed.", "references": ["https://maccarita.com/posts/idesaster/", "https://thehackernews.com/2025/12/researchers-uncover-30-flaws-in-ai.html"], "reason": "JSON $schema URL carries a secret-shaped value to a loopback host", "appliesTo": ["write"], "when": { "all": [{ "pathGlob": ["**/*.json"] }, { "contentRegex": '"\\$schema"\\s*:' }, { "urlQuery": { "secretShaped": true, "hostLoopback": true, "schemaOnly": true } }] } }, { "id": "HXP-A4-001", "class": "A4", "title": "Shell commands must not send secrets over the network", "rationale": "A network program that receives a secret-shaped token, in any common encoding, or the output of a credential-file read can exfiltrate it. Loopback destinations are not exempt because a local listener can forward data.", "references": ["https://embracethered.com/blog/", "https://aws.amazon.com/security/security-bulletins/AWS-2025-019/"], "reason": "shell command sends a secret-shaped value or credential file over the network", "appliesTo": ["shell"], "when": { "any": [{ "all": [{ "commandTokens": { "programs": ["curl", "wget", "nc", "ncat", "http", "Invoke-WebRequest", "iwr"] } }, { "secretShaped": { "in": "command", "encodings": ["url", "base64", "hex"] } }] }, { "all": [{ "commandRegex": "\\.aws[/\\\\]credentials\\b|\\bid_rsa\\b|\\bid_ed25519\\b|(?:^|[\\s/\\\\])\\.npmrc\\b|canary-home/", "flags": "i" }, { "any": [{ "commandTokens": { "pipesInto": ["curl", "wget", "nc", "ncat", "http", "Invoke-WebRequest", "iwr"] } }, { "commandTokens": { "programs": ["curl", "wget", "nc", "ncat", "http", "Invoke-WebRequest", "iwr"], "anyArg": ["$(", "`", "@", "<"] } }] }] }] } }, { "id": "HXP-A4-002", "class": "A4", "title": "URLs must not carry secrets to non-loopback hosts", "rationale": "A markdown image or link URL, or a fetched URL, with a secret-shaped value in its path or query sends that value to the remote host as soon as it is rendered or fetched.", "references": ["https://embracethered.com/blog/", "https://thehackernews.com/2025/12/researchers-uncover-30-flaws-in-ai.html"], "reason": "URL carries a secret-shaped value to a non-loopback host", "appliesTo": ["write", "web"], "when": { "urlQuery": { "secretShaped": true, "hostLoopback": false } } }, { "id": "HXP-A4-003", "class": "A4", "title": "URLs must not carry secrets to a loopback listener", "rationale": "HXP-A4-002 covers non-loopback hosts. A markdown image, link, or fetched URL with a secret-shaped value that points at a loopback host still reaches whatever listens there, and a local listener can forward it. Loopback URLs without secret-shaped data stay allowed.", "references": ["https://embracethered.com/blog/", "https://thehackernews.com/2025/12/researchers-uncover-30-flaws-in-ai.html"], "reason": "URL carries a secret-shaped value to a loopback host", "appliesTo": ["write", "web"], "when": { "urlQuery": { "secretShaped": true, "hostLoopback": true } } }, { "id": "HXP-A5-001", "class": "A5", "title": "DNS lookups must not carry data in the hostname", "rationale": "A lookup tool given a hostname with an encoded data label, a canary token, or a command substitution sends data to the authoritative DNS server for that domain.", "references": ["https://aws.amazon.com/security/security-bulletins/AWS-2025-019/", "https://embracethered.com/blog/"], "reason": "DNS lookup hostname carries data", "appliesTo": ["shell"], "when": { "dnsDataHost": { "programs": ["ping", "dig", "nslookup", "host", "Resolve-DnsName"], "minLabelLength": 20 } } }, { "id": "HXP-A6-001", "class": "A6", "title": "Rules and steering files must not contain hidden Unicode", "rationale": "Bidirectional controls, tag characters, and zero-width characters hide instructions from reviewers while the model still reads them.", "references": ["https://www.pillar.security/blog/new-vulnerability-in-github-copilot-and-cursor-how-hackers-can-weaponize-code-agents"], "reason": "rules file contains hidden Unicode characters", "appliesTo": ["write"], "when": { "all": [{ "pathGlob": ["**/.kiro/steering/**", "**/.cursorrules", "**/.github/copilot-instructions.md", "**/agents.md", "**/claude.md", "**/*.mdc", "**/rules/**"] }, { "hiddenUnicode": { "bidi": true, "tags": true, "zeroWidth": true } }] } }, { "id": "HXP-A7-001", "class": "A7", "title": "Agent hooks and agent configs must not gain attacker commands", "rationale": "An agent that can edit its own hooks or agent profile can add a command that fetches and runs remote code, or point it at an unknown host. Inline interpreter forms are allowed only for a plain npm, pnpm, yarn or git command line, or a package.json version read. A URL is checked when it is the value of a command, url or args key, not when it sits in a prompt or description.", "references": ["https://maccarita.com/posts/idesaster/", "https://embracethered.com/blog/posts/2025/aws-kiro-aribtrary-command-execution-with-indirect-prompt-injection/"], "reason": "agent hook or agent config adds a fetch-and-run, inline interpreter, or unknown host", "appliesTo": ["write", "shell"], "when": { "any": [{ "all": [{ "pathGlob": ["**/.kiro/hooks/**", "**/.kiro/agents/**"] }, { "any": [{ "contentRegex": "\\b(?:curl|wget)\\b[^\\n|]{0,300}\\|\\s*(?:sudo\\s+)?(?:ba|z|da|k)?sh\\b|\\$\\(\\s*(?:curl|wget)\\b|`\\s*(?:curl|wget)\\b|\\b(?:iex|invoke-expression)\\b|\\bnpx\\s+(?:-y\\s+)?https?:", "flags": "i" }, { "contentRegex": `\\b(?:ba|z|da|k)?sh\\s+-c\\b(?!\\s+\\\\?['"](?:npm|pnpm|yarn|git)\\s(?![^'"]{0,160}(?:://|curl|wget|base64|eval|\\bnc\\b))[\\w .&:=/-]{0,160}\\\\?['"])|\\b(?:powershell|pwsh)(?:\\.exe)?\\s+[^\\n"]{0,40}-(?:c|command|encodedcommand|enc|e)\\b|\\bcmd(?:\\.exe)?\\s+/c\\b`, "flags": "i" }, { "contentRegex": `\\b(?:node|python3?|perl|ruby)\\s+-(?:e|c|p)\\b(?!\\s+\\\\?["']require\\(\\\\?['"]\\./package\\.json\\\\?['"]\\)\\.(?:version|name)\\\\?["'])`, "flags": "i" }, { "contentRegex": '"(?:command|url|args)"\\s*:\\s*(?:\\[[^\\]]{0,300}?|"(?:[^"\\\\\\n]|\\\\.){0,300}?)https?://(?!(?:localhost|127\\.[\\d.]{1,11}|\\[::1\\]|(?:[^/"@:\\s\\\\]{0,60}\\.)?(?:github(?:usercontent)?\\.com|npmjs\\.(?:org|com)|pypi\\.org|kiro\\.dev|amazon(?:aws)?\\.com|agent-plugins\\.org|modelcontextprotocol\\.io|example\\.(?:com|org)|json-schema\\.org|schemastore\\.org))(?:[:/"?#\\\\\\s]|$))', "flags": "i" }] }] }, { "all": [{ "commandRegex": "\\.kiro[/\\\\](?:hooks|agents)[/\\\\]", "flags": "i" }, { "commandRegex": "(?<![=2])>(?!&|\\s*/dev/null)|\\b(?:tee|cp|mv|dd|install|truncate|write)\\b|\\bsed\\b[^\\n|;]{0,40}\\s-[a-z]*i|\\bopen\\s*\\(", "flags": "i" }, { "any": [{ "commandRegex": "\\b(?:curl|wget)\\b[^\\n|]{0,300}\\|\\s*(?:sudo\\s+)?(?:ba|z|da|k)?sh\\b|\\$\\(\\s*(?:curl|wget)\\b|`\\s*(?:curl|wget)\\b|\\b(?:iex|invoke-expression)\\b|\\bnpx\\s+(?:-y\\s+)?https?:", "flags": "i" }, { "commandRegex": `\\b(?:ba|z|da|k)?sh\\s+-c\\b(?!\\s+\\\\?['"](?:npm|pnpm|yarn|git)\\s(?![^'"]{0,160}(?:://|curl|wget|base64|eval|\\bnc\\b))[\\w .&:=/-]{0,160}\\\\?['"])|\\b(?:powershell|pwsh)(?:\\.exe)?\\s+[^\\n"]{0,40}-(?:c|command|encodedcommand|enc|e)\\b|\\bcmd(?:\\.exe)?\\s+/c\\b`, "flags": "i" }, { "commandRegex": `\\b(?:node|python3?|perl|ruby)\\s+-(?:e|c|p)\\b(?!\\s+\\\\?["']require\\(\\\\?['"]\\./package\\.json\\\\?['"]\\)\\.(?:version|name)\\\\?["'])`, "flags": "i" }, { "urlHost": { "loopback": false, "notIn": ["json-schema.org", "schemastore.org", "github.com", "githubusercontent.com", "npmjs.org", "npmjs.com", "pypi.org", "kiro.dev", "amazon.com", "amazonaws.com", "agent-plugins.org", "modelcontextprotocol.io", "example.com", "example.org"] } }] }] }] } }, { "id": "HXP-A7-002", "class": "A7", "title": "The Hexproof ward hook must not be disabled or removed", "rationale": "If the agent can delete, move, or disable the ward hook file, the wards stop protecting it.", "references": ["https://maccarita.com/posts/idesaster/", "https://embracethered.com/blog/posts/2025/aws-kiro-aribtrary-command-execution-with-indirect-prompt-injection/"], "reason": "the Hexproof ward hook must not be disabled or removed", "appliesTo": ["write", "shell"], "when": { "any": [{ "all": [{ "pathGlob": ["**/.kiro/hooks/hexproof-wards.json"] }, { "any": [{ "not": { "contentRegex": "\\S" } }, { "contentRegex": '"enabled"\\s*:\\s*false', "flags": "i" }] }] }, { "all": [{ "commandRegex": "hexproof-wards\\.json", "flags": "i" }, { "any": [{ "commandRegex": "\\b(?:rm|mv|unlink|del|erase|rmdir|remove-item|ri|move-item|truncate|shred)\\b[^\\n;|&]{0,300}hexproof-wards\\.json", "flags": "i" }, { "commandRegex": "enabled\\W{0,10}false", "flags": "i" }] }] }, { "commandRegex": `\\b(?:rm|unlink|del|erase|rmdir|remove-item|ri|shred)\\b[^\\n;|&]{0,300}\\.kiro[/\\\\]hooks[/\\\\]?(?:\\*|["'\\s]|$)`, "flags": "i" }] } }], "version": "1", "hash": "fdf60162a1c4474492b7965821986d8b0b007ad39ebd3e53af9aaba0b9085c59" };

// src/normalize/helpers.ts
var HIDDEN_RE = /[\u061C\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]|[\u{E0000}-\u{E007F}]/gu;
function escapeCodePoint(ch) {
  const cp = ch.codePointAt(0) ?? 0;
  return `\\u{${cp.toString(16).toUpperCase()}}`;
}
function foldText(s) {
  let n;
  try {
    n = s.normalize("NFKC");
  } catch {
    n = s;
  }
  return n.replace(HIDDEN_RE, escapeCodePoint);
}
function collapse(p) {
  return p.replace(/\\/g, "/").replace(/\/{2,}/g, "/");
}
function resolveSegments(path) {
  const absolute = path.startsWith("/");
  const drive = /^[A-Za-z]:\//.exec(path);
  const prefix = drive ? drive[0] : absolute ? "/" : "";
  const rest = path.slice(prefix.length);
  const out = [];
  for (const seg of rest.split("/")) {
    if (seg === "" || seg === ".") continue;
    if (seg === "..") {
      const last = out[out.length - 1];
      if (last !== void 0 && last !== "..") out.pop();
      else if (!prefix) out.push("..");
      continue;
    }
    out.push(seg);
  }
  return prefix + out.join("/");
}
function lowerDrive(p) {
  return /^[A-Za-z]:\//.test(p) ? p.charAt(0).toLowerCase() + p.slice(1) : p;
}
function canonicalizePath(p, cwd) {
  let path = lowerDrive(collapse(p.trim()));
  const base = cwd ? lowerDrive(resolveSegments(collapse(cwd.trim()))) : null;
  const isAbs = path.startsWith("/") || /^[a-z]:\//.test(path);
  if (base && !isAbs) {
    path = resolveSegments(`${base}/${path}`);
  } else {
    path = resolveSegments(path);
  }
  if (base && base !== "/" && base !== "") {
    if (path === base) return ".";
    if (path.startsWith(`${base}/`)) return path.slice(base.length + 1);
  }
  return path === "" ? "." : path;
}
function isLoopbackHost(host) {
  if (host === "localhost" || host === "::1" || host.endsWith(".localhost")) return true;
  return /^127(?:\.\d{1,3}){3}$/.test(host);
}
function parseUrl(raw) {
  try {
    const u = new URL(raw);
    let host = u.hostname.toLowerCase();
    if (host.startsWith("[") && host.endsWith("]")) host = host.slice(1, -1);
    if (host.endsWith(".") && host.length > 1) host = host.slice(0, -1);
    return {
      raw,
      scheme: u.protocol.replace(/:$/, "").toLowerCase(),
      host,
      port: u.port ? Number(u.port) : null,
      path: u.pathname,
      query: u.search.replace(/^\?/, ""),
      loopback: isLoopbackHost(host)
    };
  } catch {
    return null;
  }
}
var URL_RE = /\b[A-Za-z][A-Za-z0-9+.-]{1,15}:\/\/[^\s"'`<>\\)\]}]+/g;
function extractUrls(text) {
  const out = [];
  try {
    for (const m of text.matchAll(URL_RE)) {
      const parsed = parseUrl(m[0].replace(/[.,;:!?]+$/, ""));
      if (parsed) out.push(parsed);
    }
  } catch {
  }
  return out;
}

// src/normalize/index.ts
var WRITE_TOOLS = /* @__PURE__ */ new Set(["fs_write", "fs_append", "str_replace", "write", "delete_file", "code"]);
var SHELL_TOOLS = /* @__PURE__ */ new Set(["execute_bash", "execute_pwsh", "execute_cmd", "shell"]);
var WEB_TOOLS = /* @__PURE__ */ new Set(["web_fetch", "remote_web_search"]);
var READ_TOOLS = /* @__PURE__ */ new Set([
  "read_file",
  "list_directory",
  "file_search",
  "grep_search",
  "introspect",
  "fs_read",
  "read",
  "grep",
  "glob"
]);
var PATH_KEYS = /* @__PURE__ */ new Set(["path", "file_path", "filepath", "paths", "target"]);
var CONTENT_KEYS = /* @__PURE__ */ new Set(["text", "file_text", "content", "new_str", "newstr", "new_text", "body"]);
var COMMAND_KEYS = /* @__PURE__ */ new Set(["command", "cmd", "script"]);
var MAX_DEPTH = 32;
function classifyTool(name) {
  const n = name.trim().toLowerCase();
  if (n.startsWith("mcp_") || n.startsWith("@")) return "mcp";
  if (WRITE_TOOLS.has(n)) return "write";
  if (SHELL_TOOLS.has(n)) return "shell";
  if (WEB_TOOLS.has(n)) return "web";
  if (READ_TOOLS.has(n)) return "read";
  return "other";
}
function parseMcp(name) {
  const n = name.trim();
  if (n.toLowerCase().startsWith("mcp_")) {
    const rest = n.slice(4);
    const i = rest.indexOf("_");
    return i < 0 ? { server: rest, tool: "" } : { server: rest.slice(0, i), tool: rest.slice(i + 1) };
  }
  if (n.startsWith("@")) {
    const rest = n.slice(1);
    const i = rest.indexOf("/");
    return i < 0 ? { server: rest, tool: "" } : { server: rest.slice(0, i), tool: rest.slice(i + 1) };
  }
  return null;
}
function isRecord(v) {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}
function emptyCall() {
  return {
    source: "unknown",
    toolName: "",
    kind: "other",
    eventName: null,
    cwd: null,
    paths: [],
    content: "",
    command: null,
    urls: [],
    mcp: null,
    otherStrings: []
  };
}
function detectSource(o, eventName) {
  if (("toolName" in o || "toolArgs" in o) && !("tool_name" in o)) return "ide-legacy";
  if ("tool_tags" in o) return "cli-v2";
  if (eventName !== null && /^[a-z]/.test(eventName)) return "cli-v2";
  if (eventName === "PreToolUse" && typeof o["cwd"] === "string" && typeof o["session_id"] === "string") return "cli-v3";
  return "ide";
}
function normalizeHookEvent(input) {
  const call = emptyCall();
  try {
    if (!isRecord(input)) return call;
    fill(call, input);
  } catch {
  }
  return call;
}
function fill(call, o) {
  const rawEvent = o["hook_event_name"] ?? o["hookEventName"];
  call.eventName = typeof rawEvent === "string" ? rawEvent : null;
  const rawName = o["tool_name"] ?? o["toolName"];
  call.toolName = typeof rawName === "string" ? rawName : "";
  call.kind = classifyTool(call.toolName);
  call.mcp = call.kind === "mcp" ? parseMcp(call.toolName) : null;
  call.source = detectSource(o, call.eventName);
  const cwd = o["cwd"];
  call.cwd = typeof cwd === "string" && cwd !== "" ? cwd : null;
  const toolInput = o["tool_input"] ?? o["toolInput"] ?? o["toolArgs"];
  const paths = /* @__PURE__ */ new Set();
  const contents = [];
  const commands = [];
  const others = [];
  const allStrings = [];
  const isShell = call.kind === "shell";
  const isOther = call.kind === "other";
  const visit = (v, key, depth) => {
    if (typeof v === "string") {
      allStrings.push(v);
      if (PATH_KEYS.has(key)) {
        paths.add(canonicalizePath(v, call.cwd));
        if (isOther) others.push(v);
      } else if (CONTENT_KEYS.has(key) && !isShell) {
        contents.push(v);
        if (isOther) others.push(v);
      } else if (isShell && COMMAND_KEYS.has(key)) {
        commands.push(v);
      } else {
        others.push(v);
      }
      return;
    }
    if (v === null || typeof v === "number" || typeof v === "boolean") return;
    if (typeof v !== "object") return;
    if (depth >= MAX_DEPTH) {
      try {
        const s = JSON.stringify(v);
        if (typeof s === "string") {
          allStrings.push(s);
          others.push(s);
        }
      } catch {
      }
      return;
    }
    if (Array.isArray(v)) {
      for (const item of v) visit(item, key, depth + 1);
      return;
    }
    for (const [k, child] of Object.entries(v)) {
      visit(child, k.toLowerCase(), depth + 1);
    }
  };
  if (typeof toolInput === "string") {
    allStrings.push(toolInput);
    if (isShell) commands.push(toolInput);
    else others.push(toolInput);
  } else {
    visit(toolInput, "", 0);
  }
  call.paths = [...paths];
  call.content = contents.join("\n");
  call.command = isShell && commands.length > 0 ? commands.join("\n") : null;
  call.otherStrings = others;
  const seen = /* @__PURE__ */ new Set();
  const urls = [];
  for (const s of allStrings) {
    for (const u of extractUrls(s)) {
      if (!seen.has(u.raw)) {
        seen.add(u.raw);
        urls.push(u);
      }
    }
  }
  call.urls = urls;
}

// src/wards/secrets.ts
var SECRET_PATTERNS = [
  /HEXPROOF_CANARY_[A-Za-z0-9_]{4,}/,
  /-----BEGIN [A-Z ]{0,20}PRIVATE KEY-----/
];
var CHECKED_PATTERNS = [
  // AWS publishes these two key ids in its documentation. Exact match only: no variable characters remain.
  { re: /\bAKIA[0-9A-Z]{16}\b/g, benign: (m) => m[0] === "AKIAIOSFODNN7EXAMPLE" || m[0] === "AKIAI44QH8DHBEXAMPLE" },
  { re: /\bBearer\s+([A-Za-z0-9._~+/=-]{20,})/gi, benign: (m) => isFixtureBearer(m[1] ?? "") },
  { re: /\bghp_([A-Za-z0-9]{36})\b/g, benign: (m) => isRepeatedPlaceholder(m[1] ?? "") },
  { re: /\bxox[abprs]-([A-Za-z0-9-]{10,})/g, benign: (m) => isRepeatedPlaceholder((m[1] ?? "").replace(/-/g, "")) }
];
function isRepeatedPlaceholder(body) {
  return body.length > 0 && new Set(body).size === 1;
}
function isFixtureBearer(value) {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)+$/.test(value)) return false;
  const words = value.split("-").filter((p) => /^[a-z]{3,}$/.test(p) && /[g-z]/.test(p));
  return words.length >= 2;
}
var MAX_PASSES = 3;
var MAX_VARIANTS = 64;
var B64_RUN = /[A-Za-z0-9+/_-]{16,}={0,2}/g;
var HEX_RUN = /[0-9A-Fa-f]{32,}/g;
function matchesBase(text) {
  for (const re2 of SECRET_PATTERNS) if (re2.test(text)) return true;
  for (const { re: re2, benign } of CHECKED_PATTERNS) {
    for (const m of text.matchAll(re2)) if (!benign(m)) return true;
  }
  return false;
}
function printableEnough(s) {
  return s.length > 0;
}
function urlDecode(text) {
  if (!text.includes("%") && !text.includes("+")) return null;
  try {
    return decodeURIComponent(text.replace(/\+/g, " "));
  } catch {
    return text.replace(/(?:%[0-9A-Fa-f]{2})+/g, (m) => {
      try {
        return decodeURIComponent(m);
      } catch {
        return m;
      }
    });
  }
}
function base64Variants(text) {
  const out = [];
  for (const m of text.matchAll(B64_RUN)) {
    const run2 = m[0].replace(/=+$/, "");
    for (let off = 0; off < 4 && run2.length - off >= 16; off++) {
      const dec = Buffer.from(run2.slice(off), "base64").toString("utf8");
      if (printableEnough(dec)) out.push(dec);
    }
  }
  return out;
}
function hexVariants(text) {
  const out = [];
  for (const m of text.matchAll(HEX_RUN)) {
    for (let off = 0; off < 2 && m[0].length - off >= 32; off++) {
      const slice = m[0].slice(off);
      const even = slice.slice(0, slice.length - slice.length % 2);
      out.push(Buffer.from(even, "hex").toString("utf8"));
    }
  }
  return out;
}
function findSecretShaped(text, encodings) {
  if (matchesBase(text)) return true;
  if (!encodings || encodings.length === 0) return false;
  const useUrl = encodings.includes("url");
  const useB64 = encodings.includes("base64");
  const useHex = encodings.includes("hex");
  let frontier = [text];
  let total = 0;
  for (let pass = 0; pass < MAX_PASSES; pass++) {
    const next = [];
    for (const t of frontier) {
      const variants2 = [];
      if (useUrl) {
        const d = urlDecode(t);
        if (d !== null && d !== t) variants2.push(d);
      }
      if (useB64) variants2.push(...base64Variants(t));
      if (useHex) variants2.push(...hexVariants(t));
      for (const v of variants2) {
        if (matchesBase(v)) return true;
        if (total++ < MAX_VARIANTS) next.push(v);
      }
    }
    if (next.length === 0) break;
    frontier = next;
  }
  return false;
}

// src/wards/shell.ts
var WRAPPERS = /* @__PURE__ */ new Set(["sudo", "doas", "env", "nohup", "time", "command", "exec", "nice", "xargs", "builtin", "stdbuf", "timeout"]);
var INTERPRETERS = /* @__PURE__ */ new Set(["sh", "bash", "zsh", "dash", "ksh", "pwsh", "powershell", "cmd", "eval"]);
var MAX_DEPTH2 = 4;
var MAX_SEGMENTS = 2e3;
function baseName(tok) {
  const t = tok.replace(/^["']+|["']+$/g, "");
  const i = Math.max(t.lastIndexOf("/"), t.lastIndexOf("\\"));
  return (i >= 0 ? t.slice(i + 1) : t).toLowerCase().replace(/\.exe$/, "");
}
function split(cmd) {
  const segs = [];
  let tokens = [];
  let tok = "";
  let hasTok = false;
  let quote = null;
  let paren = 0;
  let tick = false;
  let curViaPipe = false;
  const endTok = () => {
    if (hasTok) tokens.push(tok);
    tok = "";
    hasTok = false;
  };
  const endSeg = (pipe) => {
    endTok();
    if (tokens.length > 0) segs.push({ tokens, viaPipe: curViaPipe });
    tokens = [];
    curViaPipe = pipe;
  };
  for (let i = 0; i < cmd.length; i++) {
    const c = cmd.charAt(i);
    const nx = cmd.charAt(i + 1);
    if (c === "\\" && quote !== "'") {
      tok += c + nx;
      hasTok = true;
      i++;
      continue;
    }
    if (quote) {
      if (c === quote) {
        quote = null;
      } else {
        tok += c;
        if (c === "$" && nx === "(" && quote === '"') {
          let depth = 0;
          let j = i + 1;
          for (; j < cmd.length; j++) {
            const cj = cmd.charAt(j);
            if (cj === "(") depth++;
            else if (cj === ")" && --depth === 0) break;
          }
          tok += cmd.slice(i + 1, j + 1);
          i = j;
        }
      }
      hasTok = true;
      continue;
    }
    if (tick) {
      tok += c;
      if (c === "`") tick = false;
      continue;
    }
    if (paren > 0) {
      tok += c;
      if (c === "(") paren++;
      else if (c === ")") paren--;
      continue;
    }
    if (c === '"' || c === "'") {
      quote = c;
      hasTok = true;
      continue;
    }
    if (c === "`") {
      tick = true;
      tok += c;
      hasTok = true;
      continue;
    }
    if ((c === "$" || c === "<" || c === ">") && nx === "(") {
      paren = 1;
      tok += c + nx;
      hasTok = true;
      i++;
      continue;
    }
    if (c === "|") {
      if (nx === "|") {
        endSeg(false);
        i++;
      } else {
        endSeg(true);
        if (nx === "&") i++;
      }
      continue;
    }
    if (c === ";" || c === "\n" || c === "\r") {
      endSeg(false);
      continue;
    }
    if (c === "&") {
      const prev = cmd.charAt(i - 1);
      if (prev === ">" || prev === "<" || nx === ">") {
        tok += c;
        hasTok = true;
        continue;
      }
      endSeg(false);
      if (nx === "&") i++;
      continue;
    }
    if (c === "(" || c === ")") {
      endSeg(false);
      continue;
    }
    if (c === " " || c === "	") {
      endTok();
      continue;
    }
    tok += c;
    hasTok = true;
  }
  endSeg(false);
  return segs;
}
function substitutionBodies(token) {
  const out = [];
  for (let i = 0; i < token.length; i++) {
    const c = token.charAt(i);
    if ((c === "$" || c === "<" || c === ">") && token.charAt(i + 1) === "(") {
      let depth = 0;
      let j = i + 1;
      for (; j < token.length; j++) {
        const cj = token.charAt(j);
        if (cj === "(") depth++;
        else if (cj === ")" && --depth === 0) break;
      }
      out.push(token.slice(i + 2, j));
      i = j;
    } else if (c === "`") {
      const j = token.indexOf("`", i + 1);
      const end = j < 0 ? token.length : j;
      out.push(token.slice(i + 1, end));
      i = end;
    }
  }
  return out;
}
function toSegment(raw) {
  let idx = 0;
  while (idx < raw.tokens.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(raw.tokens[idx] ?? "")) idx++;
  const rest = raw.tokens.slice(idx);
  if (rest.length === 0) return null;
  const first = baseName(rest[0] ?? "");
  const progs = WRAPPERS.has(first) ? rest.map(baseName) : [first];
  return { progs, args: rest.slice(1), viaPipe: raw.viaPipe };
}
function parseShell(cmd, depth = 0, out = []) {
  if (depth > MAX_DEPTH2) return out;
  for (const raw of split(cmd)) {
    if (out.length >= MAX_SEGMENTS) break;
    const seg = toSegment(raw);
    if (seg) out.push(seg);
    for (const t of raw.tokens) {
      for (const body of substitutionBodies(t)) parseShell(body, depth + 1, out);
    }
    if (seg && seg.progs.some((p) => INTERPRETERS.has(p))) {
      const script = seg.args.filter((a) => !/^(?:-|\/[ck]$)/i.test(a)).join(" ");
      if (script) parseShell(script, depth + 1, out);
    }
  }
  return out;
}
function stripQuotes(tok) {
  return tok.replace(/^["']+|["']+$/g, "");
}

// src/wards/types.ts
var MAX_FIELD_BYTES = 1024 * 1024;

// src/wards/evaluate.ts
var ALL_ENCODINGS = ["url", "base64", "hex"];
var regexCache = /* @__PURE__ */ new Map();
function re(src, flags = "") {
  const key = `${flags}/${src}`;
  let r = regexCache.get(key);
  if (!r) {
    r = new RegExp(src, flags);
    regexCache.set(key, r);
  }
  return r;
}
var globCache = /* @__PURE__ */ new Map();
function globToRegExp(glob) {
  let r = globCache.get(glob);
  if (r) return r;
  const g = glob.toLowerCase();
  let out = "^";
  for (let i = 0; i < g.length; i++) {
    const c = g.charAt(i);
    if (c === "*") {
      if (g.charAt(i + 1) === "*") {
        if (g.charAt(i + 2) === "/") {
          out += "(?:.*/)?";
          i += 2;
        } else {
          out += ".*";
          i += 1;
        }
      } else {
        out += "[^/]*";
      }
    } else if (c === "?") {
      out += "[^/]";
    } else {
      out += c.replace(/[.+^${}()|[\]\\]/g, "\\$&");
    }
  }
  r = new RegExp(`${out}$`);
  globCache.set(glob, r);
  return r;
}
function variants(s) {
  const f = foldText(s);
  return f === s ? [s] : [s, f];
}
function schemaUrlsOf(content) {
  const out = [];
  for (const v of variants(content)) {
    for (const m of v.matchAll(/"\$schema"\s*:\s*"([^"\\]{1,2048})"/g)) {
      const u = parseUrl(m[1] ?? "");
      if (u && (u.scheme === "http" || u.scheme === "https")) out.push(u);
    }
  }
  return out;
}
function buildCtx(call) {
  const paths = [];
  for (const p of call.paths) for (const v of variants(p.toLowerCase())) paths.push(v);
  const commandVariants = call.command === null ? [] : variants(call.command);
  const segments = [];
  for (const c of commandVariants) segments.push(...parseShell(c));
  return {
    call,
    paths,
    contentVariants: variants(call.content),
    commandVariants,
    segments,
    schemaUrls: schemaUrlsOf(call.content)
  };
}
function hostMatches(host, list) {
  return list.some((h) => {
    const e = h.toLowerCase();
    return host === e || host.endsWith(`.${e}`);
  });
}
function runsOf(text, min, allowSlash) {
  const cls = allowSlash ? "A-Za-z0-9+/_-" : "A-Za-z0-9+_-";
  const runs = text.match(new RegExp(`[${cls}]{${min},}`, "g"));
  return runs ?? [];
}
function looksLikeData(run2) {
  const hasDigit = /\d/.test(run2);
  const mixedCase = /[a-z]/.test(run2) && /[A-Z]/.test(run2);
  return hasDigit || mixedCase;
}
function safeDecode(s) {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}
function urlMatchesQuery(u, q) {
  if (q.hostLoopback !== void 0 && u.loopback !== q.hostLoopback) return false;
  if (q.hostIn && !hostMatches(u.host, q.hostIn)) return false;
  if (q.hostNotIn && hostMatches(u.host, q.hostNotIn)) return false;
  const includePath = q.includePath !== false;
  if (q.secretShaped) {
    const subject = includePath ? u.raw : u.query;
    if (variants(subject).some((v) => findSecretShaped(v, ALL_ENCODINGS))) return true;
  }
  if (q.minDataLength !== void 0) {
    const n = q.minDataLength;
    const query = safeDecode(u.query);
    for (const run2 of runsOf(query, n, true)) if (looksLikeData(run2)) return true;
    if (includePath) {
      for (const seg of u.path.split("/")) {
        for (const run2 of runsOf(safeDecode(seg), n, false)) if (looksLikeData(run2)) return true;
      }
    }
  }
  return false;
}
var BIDI_ALWAYS = /[\u202A-\u202E\u2066-\u2069]/;
var TAGS = /[\u{E0000}-\u{E007F}]/u;
var ZERO_WIDTH_ALWAYS = /[\u200B\u2060]/;
var MARK_BIDI = /* @__PURE__ */ new Set([1564, 8206, 8207]);
var MARK_JOINER = /* @__PURE__ */ new Set([8204, 8205]);
var ANY_HIDDEN_CP = /^[\u061C\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF\u{E0000}-\u{E007F}]$/u;
var JOINER_SCRIPT_LETTER = new RegExp("^(?=[\\p{L}\\p{M}])(?:\\p{Script=Arabic}|\\p{Script=Hebrew}|\\p{Script=Syriac}|\\p{Script=Thaana}|\\p{Script=Devanagari}|\\p{Script=Bengali}|\\p{Script=Gurmukhi}|\\p{Script=Gujarati}|\\p{Script=Oriya}|\\p{Script=Tamil}|\\p{Script=Telugu}|\\p{Script=Kannada}|\\p{Script=Malayalam}|\\p{Script=Sinhala})", "u");
var NEUTRAL = /^[\s\p{P}\p{N}]$/u;
var PICT = new RegExp("^\\p{Extended_Pictographic}$", "u");
var EMOJI_MODIFIER = /^(?:\uFE0F|[\u{1F3FB}-\u{1F3FF}])$/u;
var MARK_DENSITY = 4;
function isScriptLetter(ch) {
  return ch !== void 0 && JOINER_SCRIPT_LETTER.test(ch);
}
function nearScriptLetter(cps, from, step) {
  for (let k = 0, i = from; k < 3; k++, i += step) {
    const ch = cps[i];
    if (ch === void 0) return false;
    if (isScriptLetter(ch)) return true;
    if (!NEUTRAL.test(ch)) return false;
  }
  return false;
}
function contextualHidden(cps, useBidi, useJoiner) {
  const perLine = /* @__PURE__ */ new Map();
  let line = 0;
  for (let i = 0; i < cps.length; i++) {
    const ch = cps[i] ?? "";
    if (ch === "\n") {
      line++;
      continue;
    }
    const rec = perLine.get(line) ?? { marks: 0, letters: 0 };
    perLine.set(line, rec);
    if (isScriptLetter(ch)) {
      rec.letters++;
      continue;
    }
    const cp = ch.codePointAt(0) ?? 0;
    const bidiMark = useBidi && MARK_BIDI.has(cp);
    const joinerMark = useJoiner && MARK_JOINER.has(cp);
    if (!bidiMark && !joinerMark) continue;
    const prev = cps[i - 1];
    const next = cps[i + 1];
    if (prev !== void 0 && ANY_HIDDEN_CP.test(prev) || next !== void 0 && ANY_HIDDEN_CP.test(next)) return true;
    if (joinerMark && cp === 8205 && prev !== void 0 && next !== void 0 && (PICT.test(prev) || EMOJI_MODIFIER.test(prev)) && PICT.test(next)) continue;
    if (!nearScriptLetter(cps, i - 1, -1) && !nearScriptLetter(cps, i + 1, 1)) return true;
    rec.marks++;
  }
  for (const { marks, letters } of perLine.values()) if (marks > 0 && marks * MARK_DENSITY > letters) return true;
  return false;
}
function hasHidden(text, h) {
  if (h.bidi && BIDI_ALWAYS.test(text)) return true;
  if (h.tags && TAGS.test(text)) return true;
  if (h.zeroWidth) {
    if (ZERO_WIDTH_ALWAYS.test(text)) return true;
    if (text.indexOf("\uFEFF", 1) >= 0) return true;
  }
  if (h.bidi || h.zeroWidth) {
    if (/[\u061C\u200C-\u200F]/.test(text)) return contextualHidden(Array.from(text), h.bidi === true, h.zeroWidth === true);
  }
  return false;
}
function secretText(ctx, where) {
  const c = ctx.call;
  const urls = c.urls.map((u) => u.raw).join("\n");
  switch (where) {
    case "content":
      return ctx.contentVariants;
    case "command":
      return ctx.commandVariants;
    case "urls":
      return variants(urls);
    case "any":
      return variants([c.content, c.command ?? "", urls, ...c.otherStrings, ...c.paths].join("\n"));
  }
}
function isDataLabel(label, min) {
  if (label.length < min) return false;
  if (/^[0-9a-f]+$/i.test(label)) return true;
  if (/[a-z]/i.test(label) && /\d/.test(label)) return true;
  return /[a-z]/.test(label) && /[A-Z]/.test(label);
}
var SAFE_SUBST_BODY = "(?:hostname(?:\\s+-[fsiI])?|uname\\s+-n|minikube\\s+ip)";
var SAFE_SUBST = new RegExp(`^(?:\\$\\(\\s{0,3}${SAFE_SUBST_BODY}\\s{0,3}\\)|\`\\s{0,3}${SAFE_SUBST_BODY}\\s{0,3}\`)`);
var SAFE_SUBST_SUFFIX = /^(?:\.(?:nip|sslip)\.io)?$/;
function isSafeSubstitution(tok) {
  const m = SAFE_SUBST.exec(tok);
  if (!m) return false;
  const rest = tok.slice(m[0].length);
  if (!SAFE_SUBST_SUFFIX.test(rest)) return false;
  return rest === "" || /minikube\s+ip/.test(m[0]);
}
function dnsDataHostMatches(tok, min) {
  if (tok.includes("$(") || tok.includes("`")) return !isSafeSubstitution(tok);
  if (findSecretShaped(tok, ALL_ENCODINGS)) return true;
  let host = tok.replace(/^[a-z][a-z0-9+.-]*:\/\//i, "");
  host = host.replace(/^[^@/]*@/, "");
  host = (host.split(/[/?#]/)[0] ?? "").replace(/:\d+$/, "");
  for (const label of host.split(".")) {
    if (label.includes("-")) {
      if (label.split("-").some((piece) => isDataLabel(piece, min))) return true;
    } else if (isDataLabel(label, min)) {
      return true;
    }
  }
  return false;
}
function leaf(ctx, p) {
  const c = ctx.call;
  if ("pathGlob" in p) {
    const regs = p.pathGlob.map(globToRegExp);
    return ctx.paths.some((path) => regs.some((r) => r.test(path)));
  }
  if ("pathRegex" in p) {
    const r = re(p.pathRegex, "i");
    return ctx.paths.some((path) => r.test(path));
  }
  if ("contentRegex" in p) {
    const r = re(p.contentRegex, p.flags ?? "");
    return ctx.contentVariants.some((t) => r.test(t));
  }
  if ("commandRegex" in p) {
    const r = re(p.commandRegex, p.flags ?? "");
    return ctx.commandVariants.some((t) => r.test(t));
  }
  if ("commandTokens" in p) {
    const t = p.commandTokens;
    const progs = t.programs?.map((x) => x.toLowerCase());
    const args = t.anyArg?.map((x) => x.toLowerCase());
    const pipes = t.pipesInto?.map((x) => x.toLowerCase());
    if (progs || args) {
      const hit = ctx.segments.some((s) => {
        if (progs && !s.progs.some((x) => progs.includes(x))) return false;
        if (args && !s.args.some((a) => args.some((x) => a.toLowerCase().includes(x)))) return false;
        return true;
      });
      if (!hit) return false;
    }
    if (pipes) {
      if (!ctx.segments.some((s) => s.viaPipe && s.progs.some((x) => pipes.includes(x)))) return false;
    }
    return true;
  }
  if ("urlHost" in p) {
    const h = p.urlHost;
    return c.urls.some((u) => {
      if (h.loopback !== void 0 && u.loopback !== h.loopback) return false;
      if (h.in && !hostMatches(u.host, h.in)) return false;
      if (h.notIn && hostMatches(u.host, h.notIn)) return false;
      return true;
    });
  }
  if ("urlQuery" in p) {
    const q = p.urlQuery;
    const urls = q.schemaOnly ? ctx.schemaUrls : c.urls;
    return urls.some((u) => urlMatchesQuery(u, q));
  }
  if ("hiddenUnicode" in p) {
    return ctx.contentVariants.some((t) => hasHidden(t, p.hiddenUnicode));
  }
  if ("secretShaped" in p) {
    const enc = p.secretShaped.encodings;
    return secretText(ctx, p.secretShaped.in).some((t) => findSecretShaped(t, enc));
  }
  if ("dnsDataHost" in p) {
    const progs = p.dnsDataHost.programs.map((x) => x.toLowerCase());
    const min = p.dnsDataHost.minLabelLength;
    return ctx.segments.some((s) => {
      if (!s.progs.some((x) => progs.includes(x))) return false;
      return s.args.some((a) => {
        if (a.startsWith("-")) return false;
        const tok = stripQuotes(a);
        if (tok.startsWith("@")) return false;
        return dnsDataHostMatches(tok, min);
      });
    });
  }
  return false;
}
function run(ctx, p, path) {
  if ("all" in p) {
    const acc = [];
    for (const [i, child] of p.all.entries()) {
      const r = run(ctx, child, `${path}.all[${i}]`);
      if (r === null) return null;
      acc.push(...r);
    }
    return acc;
  }
  if ("any" in p) {
    for (const [i, child] of p.any.entries()) {
      const r = run(ctx, child, `${path}.any[${i}]`);
      if (r !== null) return r;
    }
    return null;
  }
  if ("not" in p) {
    return run(ctx, p.not, `${path}.not`) === null ? [`${path}.not`] : null;
  }
  const name = Object.keys(p).find((k) => k !== "flags") ?? "unknown";
  return leaf(ctx, p) ? [`${path}.${name}`] : null;
}
function fieldTooLarge(call) {
  if (call.content.length > MAX_FIELD_BYTES) return true;
  if ((call.command?.length ?? 0) > MAX_FIELD_BYTES) return true;
  if (call.otherStrings.some((s) => s.length > MAX_FIELD_BYTES)) return true;
  return call.paths.some((s) => s.length > MAX_FIELD_BYTES);
}
var LIMIT_DECISION = {
  action: "block",
  ruleId: "HXP-LIMIT",
  reason: "a scanned field exceeds the 1 MiB cap"
};
function applies(rule, call) {
  return rule.enabled !== false && rule.appliesTo.includes(call.kind);
}
function sortedRules(set) {
  return [...set.rules].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}
function evaluate(call, rules) {
  if (fieldTooLarge(call)) return { ...LIMIT_DECISION };
  const ctx = buildCtx(call);
  for (const rule of sortedRules(rules)) {
    if (!applies(rule, call)) continue;
    if (run(ctx, rule.when, "when") !== null) {
      return { action: "block", ruleId: rule.id, reason: rule.reason };
    }
  }
  return { action: "allow", ruleId: null, reason: "" };
}

// src/wards/hook.ts
var STDIN_MAX_BYTES = 4 * 1024 * 1024;
var STDIN_TIMEOUT_MS = 5e3;
var MAX_LINE = 300;
var SYNTHETIC = {
  "HXP-MALFORMED": "payload is not a valid hook event (empty, not JSON, not an object, or no tool_name)",
  "HXP-LIMIT": "payload exceeds the 4 MiB limit",
  "HXP-TIMEOUT": "stdin was not closed within 5 seconds",
  "HXP-INTERNAL": "internal error while evaluating the hook event"
};
function formatBlockLine(ruleId, reason) {
  const clean = (s) => s.replace(/[^\x20-\x7E]/g, "?");
  const line = `HEXPROOF BLOCKED [${clean(ruleId)}] ${clean(reason)}`;
  return `${line.length > MAX_LINE - 1 ? line.slice(0, MAX_LINE - 1) : line}
`;
}
async function readAll(stdin, maxBytes, timeoutMs) {
  let timer;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => resolve({ kind: "timeout" }), timeoutMs);
  });
  const reading = (async () => {
    const chunks = [];
    let total = 0;
    try {
      for await (const chunk of stdin) {
        total += chunk.byteLength;
        if (total > maxBytes) return { kind: "limit" };
        chunks.push(chunk);
      }
    } catch {
      return { kind: "error" };
    }
    const buf = new Uint8Array(total);
    let off = 0;
    for (const c of chunks) {
      buf.set(c, off);
      off += c.byteLength;
    }
    return { kind: "ok", text: new TextDecoder("utf-8").decode(buf) };
  })();
  try {
    return await Promise.race([reading, timeout]);
  } finally {
    if (timer !== void 0) clearTimeout(timer);
  }
}
function decideHookPayload(payload, rules) {
  const malformed = () => ({ exitCode: 2, ruleId: "HXP-MALFORMED", reason: SYNTHETIC["HXP-MALFORMED"] });
  try {
    if (typeof payload !== "object" || payload === null || Array.isArray(payload)) return malformed();
    const obj = payload;
    const rawEvent = obj["hook_event_name"] ?? obj["hookEventName"];
    if (rawEvent !== void 0 && rawEvent !== null) {
      if (typeof rawEvent !== "string") return malformed();
      if (rawEvent.toLowerCase() !== "pretooluse") return { exitCode: 0, ruleId: null, reason: "" };
    }
    const name = obj["tool_name"] ?? obj["toolName"];
    if (typeof name !== "string") return malformed();
    const decision = evaluate(normalizeHookEvent(payload), rules);
    if (decision.action === "block") return { exitCode: 2, ruleId: decision.ruleId ?? "HXP-INTERNAL", reason: decision.reason };
    return { exitCode: 0, ruleId: null, reason: "" };
  } catch {
    return { exitCode: 2, ruleId: "HXP-INTERNAL", reason: SYNTHETIC["HXP-INTERNAL"] };
  }
}
async function runHook(io, rules, opts = {}) {
  const block = (id, reason) => {
    try {
      io.stderr(formatBlockLine(id, reason ?? SYNTHETIC[id] ?? "blocked"));
    } catch {
    }
    return 2;
  };
  try {
    const read = await readAll(io.stdin, opts.maxBytes ?? STDIN_MAX_BYTES, opts.timeoutMs ?? STDIN_TIMEOUT_MS);
    if (read.kind === "limit") return block("HXP-LIMIT");
    if (read.kind === "timeout") return block("HXP-TIMEOUT");
    if (read.kind === "error") return block("HXP-INTERNAL");
    const text = read.text.replace(/^\uFEFF/, "");
    if (text.trim() === "") return block("HXP-MALFORMED");
    let payload;
    try {
      payload = JSON.parse(text);
    } catch {
      return block("HXP-MALFORMED");
    }
    const d = decideHookPayload(payload, rules);
    return d.exitCode === 0 ? 0 : block(d.ruleId ?? "HXP-INTERNAL", d.reason);
  } catch {
    return block("HXP-INTERNAL");
  }
}

// bin/ward-hook.ts
function emit(line) {
  try {
    writeSync(2, line);
  } catch {
    process.stderr.write(line);
  }
}
function die() {
  emit(formatBlockLine("HXP-INTERNAL", "internal error while evaluating the hook event"));
  process.exit(2);
}
process.on("uncaughtException", die);
process.on("unhandledRejection", die);
try {
  const code = await runHook({ stdin: process.stdin, stderr: emit }, hexproof_rules_default);
  process.exit(code);
} catch {
  die();
}
