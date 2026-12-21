import { it, expect } from "vitest";
import { alternatives } from "../apps/api/mailFormatting";
import { mime, decode64, encode } from "../apps/api/googleMime";
it("renders rich text with fixed tags and escaped literals", () => {
  const body = "**<img src=x>**\n_hello_ ~~strike~~ `&`";
  const parts = alternatives(body);
  expect(parts).toEqual({
    plain: "<img src=x>\nhello strike &",
    html: "<strong>&lt;img src=x&gt;</strong><br><em>hello</em> <s>strike</s> <code>&amp;</code>",
  });
  const payload = {
    to: "recipient@example.org",
    subject: "Subject",
    body,
    attachments: [{ name: "example.txt", data: encode("attachment") }],
  };
  const render = (rich: boolean) =>
    new TextDecoder()
      .decode(decode64(mime({ ...payload, rich }, "me@example.org").raw))
      .replaceAll("\r\n", "");
  expect(render(false)).not.toContain("text/html");
  const rich = render(true);
  expect(rich).toContain("multipart/alternative");
  expect(rich).toContain(encode(parts.html));
  expect(rich).toContain(encode(parts.plain));
  expect(rich).toContain("example.txt");
});
it("preserves delivery references and rejects arbitrary header text", () => {
  const render = (id: string) =>
    new TextDecoder().decode(
      decode64(
        mime(
          { to: "recipient@example.org", subject: "Hello", body: "OK" },
          "me@example.org",
          undefined,
          id,
        ).raw,
      ),
    );
  expect(render("<mailos.abc-123@mailos.invalid>")).toContain(
    "Message-ID: <mailos.abc-123@mailos.invalid>\r\n",
  );
  expect(() =>
    render("<mailos.abc-123@mailos.invalid>\r\nCc: fake@example.org"),
  ).toThrow();
});
