import { randomBytes } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

const file = new URL("../.dev.vars", import.meta.url);
const template = readFileSync(
  new URL("../.dev.vars.example", import.meta.url),
  "utf8",
);
const contents = template
  .replace('KEY=""', `KEY="${randomBytes(32).toString("base64")}"`)
  .replace(
    'ADMIN_PASSWORD=""',
    `ADMIN_PASSWORD="${randomBytes(24).toString("hex")}"`,
  );
writeFileSync(file, contents, { mode: 0o600, flag: "wx" });
console.log(
  "Generated private .dev.vars. Use its ADMIN_PASSWORD for local sign-in.",
);
