import { publicPages } from "./scripts/public-pages";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// The worker can install only public shell resources from this exact build.
// Generate it last so HTML, lazy chunks, fonts and icons all version together.
function appShell(): Plugin {
  return {
    name: "mailos-app-shell",
    apply: "build",
    generateBundle() {
      for (const page of publicPages())
        this.emitFile({ type: "asset", ...page });
    },
    writeBundle({ dir }, bundle) {
      if (!dir) throw new Error("MailOS requires a build directory");
      const paths = [
        "index.html",
        "manifest.webmanifest",
        "mark.svg",
        "icon-192.png",
        "icon-512.png",
        "maskable-512.png",
        "apple-touch-icon.png",
        "badge-96.png",
        ...Object.keys(bundle)
          .filter((path) => /^assets\/[^/]+\.(js|css|woff2)$/.test(path))
          .sort(),
      ];
      const shell = paths.map((path) => [
        path === "index.html" ? "/" : "/" + path,
        "sha256-" +
          createHash("sha256")
            .update(readFileSync(join(dir, path)))
            .digest("base64"),
      ]);
      const source = readFileSync(
        new URL("./scripts/pwa-worker.js", import.meta.url),
        "utf8",
      );
      const manifest = JSON.stringify(shell);
      const version = createHash("sha256")
        .update(manifest)
        .update(source)
        .digest("hex");
      writeFileSync(
        join(dir, "sw.js"),
        `const SHELL = new Map(${manifest});\nconst VERSION = "${version}";\n${source}`,
      );
    },
  };
}

export default defineConfig({
  root: "apps/web",
  plugins: [react(), tailwindcss(), appShell()],
  build: { outDir: "../../dist", emptyOutDir: true },
});
