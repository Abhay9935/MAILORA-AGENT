import { execFileSync } from "node:child_process";
import { build } from "esbuild";

execFileSync("npm", ["run", "build"], { stdio: "inherit" });
await build({
  entryPoints: ["apps/api/pages.ts"],
  bundle: true,
  format: "esm",
  target: "es2022",
  outfile: "dist/_worker.js",
  minify: true,
});
