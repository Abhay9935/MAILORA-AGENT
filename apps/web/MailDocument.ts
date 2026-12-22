import { api } from "./shared";

export const attachmentLink = (message: string, file: string) =>
  "/api/google/attachment/" +
  encodeURIComponent(message) +
  "/" +
  encodeURIComponent(file);

export async function attachmentBytes(
  message: string,
  file: string,
  limit: number,
) {
  const response = await fetch(attachmentLink(message, file), {
    redirect: "error",
    cache: "no-store",
  });
  if (
    !response.ok ||
    response.headers.get("Content-Type") !== "application/octet-stream" ||
    !response.body
  )
    throw Error("Attachment unavailable.");
  const reader = response.body.getReader();
  const buffer = new Uint8Array(limit);
  let offset = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value.length + offset > limit) {
      await reader.cancel();
      throw Error("File exceeds the preview size limit.");
    }
    buffer.set(value, offset);
    offset += value.length;
  }
  if (!offset) throw Error("File is empty.");
  return buffer.slice(0, offset);
}

// Both callers require an explicit owner confirmation before any transfer.
export async function queueDocument(
  message: string,
  file: string,
  search: string,
) {
  const bytes = await attachmentBytes(message, file, 256 * 1024);
  let raw = "";
  for (let i = 0; i < bytes.length; i += 8192)
    raw += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return api<{ id: string }>("/ai/document", {
    id: message,
    attachment: file,
    content: btoa(raw),
    search,
    confirmed: true,
  });
}
