import { Category } from "./documents/Category";
import { officeText } from "./documents/read";
import { useRef, useState, useEffect } from "react";
import { Paperclip } from "lucide-react";
import { points, facts } from "../decision";
import { attachmentBytes } from "./shared";

type AttachmentInfo = { id: string; name: string; size?: number };
const images: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
};
const maxSize = 3 * 1024 * 1024;
async function readPDF(
  data: ArrayBuffer,
  signal: AbortSignal,
  progress?: (s: string) => void,
) {
  const pdf = await import("pdfjs-dist");
  pdf.GlobalWorkerOptions.workerSrc = (
    await import("pdfjs-dist/build/pdf.worker.min.mjs?url")
  ).default;
  signal.throwIfAborted();
  const loading = pdf.getDocument({
    data,
    useWasm: false,
    maxImageSize: 12000000,
    canvasMaxAreaInBytes: 16000000,
    useWorkerFetch: false,
    disableFontFace: true,
  });
  const cancel = () => void loading.destroy();
  signal.addEventListener("abort", cancel);
  const timeout = setTimeout(cancel, progress ? 100000 : 15000);
  try {
    const doc = await loading.promise;
    if (progress)
      return await (
        await import("./documents/scan")
      ).scan(doc, progress, signal);
    let result = "";
    for (
      let i = 1;
      i <= Math.min(doc.numPages, 15) && result.length < 30000;
      i++
    ) {
      const page = await doc.getPage(i);
      const content = await page.getTextContent();
      for (const part of content.items) {
        if ("str" in part) result += part.str + (part.hasEOL ? "\n" : " ");
        if (result.length >= 30000) break;
      }
      result += "\n";
      page.cleanup();
    }
    if (!result.trim()) throw Error("No readable text");
    return result.trim().slice(0, 30000);
  } finally {
    signal.removeEventListener("abort", cancel);
    clearTimeout(timeout);
    await loading.destroy();
  }
}
export default function Attachment({
  message,
  file,
  onPreview,
}: {
  onPreview?: (text: string) => void;
  message: string;
  file: AttachmentInfo;
}) {
  const href =
    "/api/google/attachment/" +
    encodeURIComponent(message) +
    "/" +
    encodeURIComponent(file.id);
  const ext = file.name.split(".").pop()?.toLowerCase() || "";
  const image = Object.hasOwn(images, ext) ? images[ext] : undefined;
  const preview =
    (image ||
      ["docx", "xlsx", "txt", "csv", "md", "pdf", "json", "tsv"].includes(
        ext,
      )) &&
    !!file.size &&
    file.size <= maxSize;
  const [text, setText] = useState("");
  const [url, setURL] = useState("");
  const [summary, setSummary] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, fail] = useState("");
  const [blob, setBlob] = useState<Blob>();
  useEffect(() => {
    if (!blob) {
      setURL("");
      return;
    }
    const address = URL.createObjectURL(blob);
    setURL(address);
    return () => URL.revokeObjectURL(address);
  }, [blob]);
  const controller = useRef<AbortController | null>(null);
  const [progress, show] = useState("");
  const [ocr, scanned] = useState(false);
  useEffect(() => () => controller.current?.abort(), []);
  async function open(scan = false) {
    const op = new AbortController();
    controller.current = op;
    if (scan) show("Opening document…");
    fail("");
    setBusy(true);
    try {
      async function download() {
        const data = await attachmentBytes(href, op.signal);
        op.signal.throwIfAborted();
        if (data.byteLength > maxSize) throw Error();
        return data;
      }
      // Reuse only the image already displayed in this open preview.
      const data = image
        ? (blob ?? new Blob([await download()], { type: image }))
        : await download();
      if (data instanceof Blob && !scan) {
        setBlob(data);
        return;
      }
      const result =
        data instanceof Blob
          ? await (await import("./documents/scan")).scan(data, show, op.signal)
          : ext === "pdf"
            ? await readPDF(data, op.signal, scan ? show : undefined)
            : ext === "docx" || ext === "xlsx"
              ? await officeText(data, ext === "docx")
              : new TextDecoder("utf-8", { fatal: true })
                  .decode(data.slice(0, 30004), {
                    stream: data.byteLength > 30004,
                  })
                  .slice(0, 30000);
      op.signal.throwIfAborted();
      if (!result.trim() || result.includes("\0")) throw Error();
      setText(result);
      onPreview?.(result);
      scanned(scan);
      setSummary("");
    } catch {
      if (!op.signal.aborted)
        fail(
          scan
            ? "Could not read this scan. Try a smaller, clear English image or PDF."
            : "Preview unavailable. Check the format and connection. Scanned or protected PDFs may have no readable text.",
        );
    } finally {
      show("");
      setBusy(false);
    }
  }
  async function summarize() {
    setBusy(true);
    try {
      setSummary(
        "Key lines from the preview · " +
          file.name +
          "\n" +
          points(facts(text))
            .slice(0, 4)
            .map((x) => x.quote.slice(0, 400))
            .join("\n"),
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="my-3">
      <div className="row">
        <a download={file.name} href={href}>
          <Paperclip />
          {file.name}
        </a>
        <Category file={file} message={message} />
        {preview && (image || ext === "pdf") && (
          <button disabled={busy} onClick={() => open(true)}>
            {image ? "Scan image · English" : "Scan text · English · 3 pages"}
          </button>
        )}
        {progress && (
          <button onClick={() => controller.current?.abort()}>
            Cancel scan
          </button>
        )}
        {preview &&
          (text || url ? (
            <button
              onClick={() => {
                setBlob(undefined);
                setText("");
                onPreview?.("");
                setSummary("");
              }}
              disabled={busy}
            >
              Close preview
            </button>
          ) : (
            <button onClick={() => open()} disabled={busy}>
              Preview
            </button>
          ))}
        {text && (
          <button onClick={summarize} disabled={busy}>
            Summarize attachment
          </button>
        )}
      </div>
      {busy && <small role="status">{progress || "Working…"}</small>}
      {error && <small role="alert">{error}</small>}
      {url && (
        <img
          className="max-h-80 max-w-full"
          src={url}
          alt={file.name}
          onError={() => {
            setBlob(undefined);
            fail("Image preview unavailable.");
          }}
        />
      )}
      {text && (
        <section className="card grid gap-2">
          <small>
            Text preview ·{" "}
            {ocr
              ? image
                ? "English image OCR · Check for errors · "
                : "English OCR · First 3 pages · Check for errors · "
              : ext === "pdf"
                ? "First 15 pages · "
                : ext === "xlsx"
                  ? "Sheets 1–3 · Saved values only · "
                  : ""}
            Up to 30,000 characters
          </small>
          {summary && (
            <p className="whitespace-pre-wrap break-words">{summary}</p>
          )}
          <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-all">
            {text}
          </pre>
        </section>
      )}
    </div>
  );
}
