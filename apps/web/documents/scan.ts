import { createWorker, OEM } from "tesseract.js";
import type { PDFDocumentProxy } from "pdfjs-dist";
let running = false;
export async function scan(
  doc: PDFDocumentProxy | Blob,
  progress: (s: string) => void,
  signal: AbortSignal,
) {
  if (running) throw Error("Finish the other scan first.");
  running = true;
  let stopped = false;
  let worker: Awaited<ReturnType<typeof createWorker>> | undefined;
  let stop = () => {};
  const interrupted = new Promise<never>((_, reject) => {
    stop = () => reject(Error("Scan stopped"));
  });
  signal.addEventListener("abort", stop);
  const timer = setTimeout(stop, 90000);
  async function run() {
    progress("Loading English text recognition…");
    const w = await createWorker("eng", OEM.LSTM_ONLY, {
      workerPath: "/ocr/worker.js",
      corePath: "/ocr/core.js",
      langPath: "/ocr",
      workerBlobURL: false,
      cacheMethod: "none",
      errorHandler: stop,
    });
    if (stopped) {
      await w.terminate();
      throw Error();
    }
    worker = w;
    if (doc instanceof Blob) {
      progress("Reading image…");
      const bitmap = await createImageBitmap(doc);
      try {
        if (stopped || bitmap.width * bitmap.height > 16000000) throw Error();
        const canvas = document.createElement("canvas");
        const scale = Math.min(
          1,
          2000 / Math.max(bitmap.width, bitmap.height),
          Math.sqrt(2000000 / (bitmap.width * bitmap.height)),
        );
        canvas.width = Math.max(1, Math.round(bitmap.width * scale));
        canvas.height = Math.max(1, Math.round(bitmap.height * scale));
        canvas
          .getContext("2d")!
          .drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        const result = await w.recognize(canvas);
        return result.data.text.trim().slice(0, 30000);
      } finally {
        bitmap.close();
      }
    }
    let text = "";
    const count = Math.min(doc.numPages, 3);
    for (let i = 1; i <= count && !stopped; i++) {
      progress("Reading page " + i + " of " + count + "…");
      const page = await doc.getPage(i);
      const base = page.getViewport({ scale: 1 });
      const scale = Math.min(
        3,
        2000 / Math.max(base.width, base.height),
        Math.sqrt(2000000 / (base.width * base.height)),
      );
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement("canvas");
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      try {
        if (!canvas.width || !canvas.height) throw Error();
        await page.render({ canvas, viewport }).promise;
        if (stopped) break;
        const result = await w.recognize(canvas);
        if (result.data.text.trim())
          text += "Page " + i + "\n" + result.data.text.trim() + "\n";
      } finally {
        canvas.width = canvas.height = 0;
        page.cleanup();
      }
    }
    if (!text.trim()) throw Error();
    return text.slice(0, 30000);
  }
  try {
    signal.throwIfAborted();
    return await Promise.race([run(), interrupted]);
  } finally {
    stopped = true;
    clearTimeout(timer);
    signal.removeEventListener("abort", stop);
    running = false;
    void worker?.terminate();
  }
}
