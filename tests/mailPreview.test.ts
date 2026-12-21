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
