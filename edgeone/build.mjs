import { build } from "esbuild";
import { mkdirSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { schema, bootstrap } from "./schema.mjs";

const root = fileURLToPath(new URL("./", import.meta.url));
const output = new URL("./dist/", import.meta.url);
const candidate = process.argv.includes("--candidate");
const deploy = new URL(candidate ? "candidate/" : "deploy/", output);
// Only generated deployment files belong here. SQL stays outside this tree.
rmSync(deploy, { recursive: true, force: true });
mkdirSync(new URL("public/", deploy), { recursive: true });
mkdirSync(new URL("edge-functions/api/", deploy), { recursive: true });
const objects = schema();
writeFileSync(new URL("bootstrap.sql", output), bootstrap(objects));
const result = await build({
  absWorkingDir: root,
  entryPoints: [candidate ? "candidate.mjs" : "entry.mjs"],
  bundle: true,
  format: "iife",
  globalName: "mailoraAPI",
  platform: "browser",
  write: false,
  target: "es2023",
  minify: true,
  legalComments: "none",
  plugins: [
    {
      name: "disable-external-services",
      setup(build) {
        build.onLoad({ filter: /\/zod\/v4\/core\/.*\.js$/ }, ({ path }) => ({
          contents: readFileSync(path, "utf8").replaceAll(
            "globalThis",
            "mailoraZod",
          ),
          loader: "js",
        }));
        if (candidate) return;
        // Google push and incoming MIME processing are unavailable during
        // the private rollout. Do not initialize their external dependencies.
        build.onLoad({ filter: /\/apps\/api\/watch\.ts$/ }, () => ({
          contents: `
        export const hook="/api/internal/gmail";
        export const configuredWatch=()=>false;
        export async function deliver(){return new Response(null,{status:404})}
        export async function disableFast(){throw Error("Gmail disabled")}
        export async function renew(){throw Error("Gmail disabled")}
      `,
        }));
        build.onResolve({ filter: /^htmlparser2$/ }, () => ({
          path: "disabled",
          namespace: "mailora",
        }));
        build.onLoad({ filter: /.*/, namespace: "mailora" }, () => ({
          contents:
            'export class Parser {constructor(){throw Error("MIME disabled")}}',
        }));
        // Keep the libSQL HTTP transport separate. Provider calls in the
        // shared app must stay offline even with unexpected fixture data.
        build.onLoad({ filter: /\/apps\/api\/.*\.ts$/ }, ({ path }) => {
          const source = readFileSync(path, "utf8");
          if (/\bglobalThis\.fetch\b/.test(source))
            throw Error("Review new network access");
          return {
            contents:
              "const fetch = async () => {throw Error('External services disabled')};\n" +
              source,
            loader: "ts",
          };
        });
      },
    },
  ],
});
// The Makers file scanner needs a literal function export in this file.
const code = Buffer.from(`
export async function onRequest(context) {
  try {
    const mailoraZod={__zod_globalConfig:{jitless:true}};
    ${result.outputFiles[0].text}
    return await mailoraAPI.onRequest(context);
  } catch {
    return new Response("Unavailable",{status:503,headers:{"Cache-Control":"no-store"}});
  }
}
`);
if (code.length > 5_000_000) throw Error("Function too large");
writeFileSync(new URL("edge-functions/api/[[default]].js", deploy), code);
if (candidate) {
  // Build the reviewed frontend separately. Never copy _worker.js, .env or
  // provider metadata into the secondary site.
  const { cpSync, existsSync } = await import("node:fs");
  const staticRoot = new URL("../dist/", import.meta.url);
  for (const item of [
    "index.html",
    "assets",
    "ocr",
    "mark.svg",
    "manifest.webmanifest",
    "reader.html",
    "reader.js",
    "sw.js",
    "icon-180.png",
    "icon-192.png",
    "icon-512.png",
    "info.css",
    "permissions.html",
    "privacy.html",
    "about.html",
    "_headers",
  ]) {
    if (!existsSync(new URL(item, staticRoot)))
      throw Error("Build the frontend first");
    cpSync(new URL(item, staticRoot), new URL("public/" + item, deploy), {
      recursive: true,
    });
  }
} else
  writeFileSync(
    new URL("public/index.html", deploy),
    '<!doctype html><meta name="robots" content="noindex"><title>MAILORA</title>Private test',
  );
writeFileSync(
  new URL("edgeone.json", deploy),
  JSON.stringify({ outputDirectory: "public" }),
);
console.log(
  "Edge function bytes:",
  code.length,
  "Schema objects:",
  objects.length,
);
