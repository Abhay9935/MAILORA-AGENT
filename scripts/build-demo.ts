import { buildSync } from "esbuild";
import { readFileSync, writeFileSync } from "node:fs";
export function buildDemo() {
  const bundle = buildSync({
    entryPoints: ["apps/presentation/demo.tsx"],
    bundle: true,
    minify: true,
    jsx: "automatic",
    define: { "process.env.NODE_ENV": '"production"' },
    write: false,
  }).outputFiles[0].text;
  const css = readFileSync("apps/presentation/demo.css", "utf8");
  const html =
    '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Mailora · Interactive demo</title><style>' +
    css +
    '</style><body><div id="root"></div><script src="/demo.js"></script></body></html>';
  writeFileSync("dist/demo.js", bundle);
  writeFileSync("dist/demo.html", html);
  const logo = readFileSync("apps/web/public/mark.svg").toString("base64");
  const embedded = bundle
    .replace('"/mark.svg"', () => '"data:image/svg+xml;base64,' + logo + '"')
    .replace(/<\/script/gi, "<\\/script");
  writeFileSync(
    "dist/demo-download.html",
    html.replace('<script src="/demo.js">', () => "<script>" + embedded),
  );
}
