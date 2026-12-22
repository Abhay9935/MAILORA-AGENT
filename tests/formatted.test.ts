import { it, expect } from "vitest";
import { formattedMail, asHTML } from "../apps/formattedMail";
import { mime, decode64 } from "../apps/api/googleMime";
const utf = (s: string) => new TextDecoder().decode(decode64(s));
it("uses the same restricted formatting for previews and sends", () => {
  const rich = formattedMail(
    '<div style="color:red">A &amp; B <strong>plan</strong></div><script>hidden</script><img src="https://example.org/pixel"><ol><li>One</li><li>Two</li></ol><a href="https://example.org/">Read</a>',
  );
  expect(rich.html).toBe(
    '<div>A &amp; B <strong>plan</strong></div><ol><li>One</li><li>Two</li></ol><a href="https://example.org/">Read</a>',
  );
  expect(rich.plain).toBe(
    "A & B plan\n1. One\n2. Two\nRead (https://example.org/)",
  );
  expect(formattedMail(asHTML("Hello <Ravi>\nRead & review")).plain).toBe(
    "Hello <Ravi>\nRead & review",
  );
});
it("keeps multipart alternatives inside the attachment envelope for Gmail", () => {
  const rich = mime(
    {
      to: "alex@example.org",
      subject: "Test",
      body: "wrong",
      html: "<b>Updated</b> ✓",
      threadId: "thread",
      attachments: [{ name: "note.txt", data: btoa("File") }],
    },
    "test@example.org",
    "<test@example.org>",
  );
  const raw = utf(rich.raw);
  expect(raw).toContain("In-Reply-To: <test@example.org>");
  expect(rich.threadId).toBe("thread");
  const outer = raw.match(/mixed; boundary="([^"]+)"/)![1],
    inner = raw.match(/alternative; boundary="([^"]+)"/)![1];
  const parts = raw.split("--" + outer);
  expect(parts[1].split("--" + inner)).toHaveLength(4);
  const bodies = Array.from(raw.matchAll(/base64\r\n\r\n([^\r]+)/g), (m) =>
    utf(m[1]),
  );
  expect(bodies).toEqual(["Updated ✓", "<b>Updated</b> ✓", "File"]);
  expect(parts[2]).toContain('filename="note.txt"');
});
