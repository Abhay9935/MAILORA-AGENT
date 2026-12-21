import { initial } from "./production.mjs";
import { writeFileSync, realpathSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
const path = resolve(process.env.MAILOS_SECRETS || ".");
const root = fileURLToPath(new URL("../", import.meta.url));
if (
  !process.env.MAILOS_SECRETS ||
  (realpathSync(dirname(path)) + "/").startsWith(root)
)
  throw Error("Choose a private MAILOS_SECRETS path outside this repository.");
const data = initial(process.argv[2]);
writeFileSync(path, JSON.stringify(data, null, 2) + "\n", {
  mode: 0o600,
  flag: "wx",
});
console.log(
  "Created a new private configuration. Back it up securely. No provider connections enabled.",
);
