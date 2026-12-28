import { buildDemo } from "./scripts/build-demo";
import { buildSync } from "esbuild";
import { copyFileSync, mkdirSync } from "node:fs";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
export default defineConfig({
  root: "apps/web",
  plugins: [
    {
      name: "local-ocr",
      apply: "build",
      closeBundle() {
        buildDemo();
        buildSync({
          entryPoints: ["apps/web/offline/reader.ts"],
          bundle: true,
          minify: true,
          outfile: "dist/reader.js",
        });
        mkdirSync("dist/ocr", { recursive: true });
        for (const [src, dest] of [
          ["tesseract.js/dist/worker.min.js", "worker.js"],
          ["tesseract.js-core/tesseract-core-lstm.wasm.js", "core.js"],
          [
            "@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz",
            "eng.traineddata.gz",
          ],
          ["tesseract.js/LICENSE.md", "Tesseract.txt"],
          ["tesseract.js-core/LICENSE", "LICENSE.txt"],
        ])
          copyFileSync("node_modules/" + src, "dist/ocr/" + dest);
      },
    },
    react(),
    tailwindcss(),
  ],
  build: { outDir: "../../dist", emptyOutDir: true },
});
