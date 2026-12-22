import { test, expect } from "vitest";
import { preview } from "../apps/web/MailAttachment";
test("attachment previews never accept active content or oversized binary input", () => {
  const html = new TextEncoder().encode("<script>alert(1)</script>");
  for (const type of [
    "text/html",
    "image/svg+xml",
    "image/png",
    "application/pdf",
  ])
    expect(() => preview(type, html)).toThrow();
  expect(preview("text/plain", html)).toEqual("<script>alert(1)</script>");
  expect(() => preview("text/plain", new Uint8Array(2000001))).toThrow();
  expect(() => preview("text/plain", new Uint8Array([0]))).toThrow();
});
test("caps JPEG frame dimensions before browser decoding", () => {
  const frame = new Uint8Array([
    0xff, 0xd8, 0xff, 0xe0, 0, 2, 0xff, 0xc0, 0, 11, 8, 0, 64, 0, 64, 1, 1,
    0x11, 0, 0xff, 0xd9,
  ]);
  expect(preview("image/jpeg", frame)).toBeInstanceOf(Blob);
  frame[11] = 200;
  frame[13] = 200;
  expect(() => preview("image/jpeg", frame)).toThrow();
  expect(() => preview("image/jpeg", frame.slice(0, -2))).toThrow();
});
test("indexes cached attachment metadata with billing and duplicate hints", async () => {
  const { indexFiles } = await import("../apps/web/MailLibrary");
  const item = {
    id: "f",
    name: "invoice_123.pdf",
    type: "application/pdf",
    size: 500,
  };
  const message = {
    id: "one",
    subject: "Receipt",
    from: "vendor@example.invalid",
    date: 1,
    labels: ["INBOX"],
    attachments: [item],
  };
  const entries = indexFiles([
    message,
    { ...message, id: "two" },
    { ...message, id: "three", labels: ["SPAM"] },
    { ...message, id: "four", attachments: [{ ...item, size: 700 }] },
  ]);
  expect(entries).toHaveLength(3);
  expect(entries[0]).toMatchObject({
    invoice: true,
    receipt: true,
    category: "PDF",
    duplicate: true,
  });
  expect(entries[2].duplicate).toBe(false);
});
