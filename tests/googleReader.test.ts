import { expect, it } from "vitest";
import { encode, readBody } from "../apps/api/googleMime";
import { readableHtml } from "../apps/api/googleReader";
import { mailLink, mailSections } from "../apps/api/mailFormatting";

it("keeps newsletter structure and strips scripts, comments and remote images", () => {
  const html = `<html><head><title>Title</title><style>body{display:none}</style></head>
  <!--[if mso]><table>tracking</table><![endif]-->
  <span style="font-size:0; display: none !important;">preheader</span>
  <p>Review <b>pull request</b> #42 &amp; updates</p>
  <script>window.open("https://tracking.example.org")</script>
  <table><tr><td>Change</td><td>Today</td></tr></table>
  <ul><li>Link <a href="https://example.org/review?a=1&amp;b=2">Open</a></li>
  <li><img src="https://tracking.example.org" alt="Avatar"> Reviewer</li></ul>
  <blockquote>Previous text<br />Another line</blockquote>
  <div hidden><p>Private</p></div>
  <p>Reply</p></html>`;
  expect(readableHtml(html)).toBe(
    [
      "Review pull request #42 & updates",
      "Change Today",
      "• Link Open <https://example.org/review?a=1&b=2>",
      "• Avatar Reviewer",
      "> Previous text",
      "> Another line",
      "Reply",
    ].join("\n"),
  );
});

it("renders inert text and falls back from empty plain MIME alternatives", () => {
  const parts = [
    { mimeType: "text/plain", body: { data: encode("  ") } },
    {
      mimeType: "text/html",
      body: {
        data: encode('<a href="javascript:evil()">Text</a> &lt;svg&gt;'),
      },
    },
  ];
  expect(readBody({ mimeType: "multipart/alternative", parts }).body).toEqual(
    "Text <svg>",
  );
  parts[0].body.data = encode("Plain text");
  expect(readBody({ mimeType: "multipart/alternative", parts }).body).toEqual(
    "Plain text",
  );
  expect(readableHtml("x".repeat(100000))).toHaveLength(50000);
});

it("never turns relative, scripted, misleading or credentialed addresses into links", () => {
  for (const raw of [
    "javascript:alert(1)",
    "http://example.org",
    "data:text/plain,hello",
    "https://example.org@bad.example",
    "https://bad.example\\@good.example",
    "https://bad.example\u202e",
    "//example.org",
    "https://localhost/admin",
    "https://192.168.1.1/",
    "https://[::1]/",
    "https://example.org/\nother",
    "https://example.org/" + "a".repeat(2048),
  ])
    expect(mailLink(raw)).toBeUndefined();
  expect(mailLink("https://EXAMPLE.org/")).toBe("https://example.org/");
});

it("folds old replies and preserves interleaved responses", () => {
  const sections = mailSections(
    "Latest\r\nOn Thursday Jo wrote:\n> One\nMy reply\n>> Two\nFinal answer",
  );
  expect(sections.filter((s) => !s.quoted).flatMap((s) => s.lines)).toEqual([
    "Latest",
    "My reply",
    "Final answer",
  ]);
  expect(sections.filter((s) => s.quoted)).toHaveLength(2);
  expect(
    mailSections("New\n-----Original Message-----\nPrevious")[1].quoted,
  ).toBe(true);
});

it("flags repeated Message-IDs only within the same sender", async () => {
  const { possibleDuplicates } = await import("../apps/api/mailFormatting");
  const item = {
    id: "1",
    from: "example@example.test",
    messageId: "<event@example.test>",
  };
  expect([
    ...possibleDuplicates([
      item,
      { ...item, id: "2" },
      { ...item, id: "3", from: "elsewhere@test.example" },
      { ...item, id: "4", messageId: "" },
    ]),
  ]).toEqual(["1", "2"]);
});
