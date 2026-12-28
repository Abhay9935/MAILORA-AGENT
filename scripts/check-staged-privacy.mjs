import { createInterface } from "node:readline";

const checks = [
  [
    "personal email",
    /[\w.+-]+@(?:gmail|googlemail|outlook|hotmail|yahoo|icloud|protonmail)\.com\b/i,
  ],
  ["local home directory", /\/(Users|home)\/[\w.-]+\//],
  ["private key", /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----/],
  ["Google credential", /(?:GOCSPX-|ya29\.|AIza|1\/\/0)[\w.-]{16,}/],
  [
    "access token",
    /(?:gh[pousr]_|github_pat_|sk-(?:proj-)?|npm_|xox[baprs]-)[\w-]{20,}/,
  ],
  ["signed token", /eyJ[\w-]{12,}\.eyJ[\w-]{10,}\.[\w-]+/],
  [
    "database credential",
    /(?:postgres(?:ql)?|mysql|redis|mongodb(?:\+srv)?):\/\/[^/\s]+:[^/\s]+@/i,
  ],
  [
    "hardcoded credential",
    /(?:api[_-]?key|client[_-]?secret|access[_-]?token|refresh[_-]?token|password)["']?\s*[:=]\s*["'][\w.+/=-]{16,}["']/i,
  ],
];
const found = new Set();
for await (const line of createInterface({ input: process.stdin })) {
  if (!line.startsWith("+") || line.startsWith("+++ b/")) continue;
  for (const [label, pattern] of checks)
    if (pattern.test(line)) found.add(label);
}
if (found.size) {
  console.error(
    "Review staged changes for possible " + [...found].join(", ") + ".",
  );
  process.exitCode = 1;
}
