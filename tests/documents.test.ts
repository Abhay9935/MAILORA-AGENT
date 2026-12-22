import { it, expect, vi } from "vitest";
import { classify } from "../apps/docCategories";
import { office } from "../apps/web/documents/office";
import { zipSync, strToU8 } from "fflate";
import { report, csv } from "../apps/web/reports/report";
import { preview } from "../apps/api/integrations";
it("keeps embedded data, macros and links out of Office text", () => {
  expect(classify("flight.pdf")).toBe("Travel");
  expect(classify("invoice.XLSX")).toBe("Finance");
  expect(
    office(
      zipSync({
        "word/document.xml": strToU8(
          '<w:p><w:hyperlink r:id="secret"><w:t>Hello</w:t></w:hyperlink></w:p>',
        ),
        "word/vbaProject.bin": strToU8("unwanted"),
      }),
      true,
    ),
  ).toBe("Hello");
  expect(() =>
    office(
      zipSync({ "word/document.xml": strToU8("<!DOCTYPE invalid>") }),
      true,
    ),
  ).toThrow();
  expect(() =>
    office(zipSync({ "word/document.xml": new Uint8Array(6000001) }), true),
  ).toThrow();
});
it("filters inclusive dates and protects exported fields", () => {
  const data = report(
    {
      activity: [1, 2, 3].map((n) => ({
        at: new Date(2025, 1, n, 23).getTime(),
        agent: "=formula",
        action: 'Read "test"',
        result: "done",
        reason: "private",
      })),
      items: [],
      stats: { jobs: 2 },
    },
    "2025-02-02",
    "2025-02-02",
  );
  expect(data.activity).toHaveLength(1);
  expect(data.stats).toEqual({});
  expect(csv(data)).toContain("'=formula");
  expect(csv(data)).not.toContain("private");
});
for (const [name, value] of [
  ["GitHub", [{ full_name: "sample" }]],
  ["Slack", { channels: [{ name: "sample" }] }],
  [
    "Notion",
    {
      results: [
        {
          properties: {
            Name: { type: "title", title: [{ plain_text: "sample" }] },
          },
        },
      ],
    },
  ],
  ["Outlook", { value: [{ subject: "sample" }] }],
  ["Zoom", { meetings: [{ topic: "sample" }] }],
  ["Telegram", { result: { username: "sample" } }],
  ["WhatsApp", { verified_name: "sample" }],
] as const)
  it(
    name + " returns a minimal read-only preview and handles denial",
    async () => {
      const request = vi
        .fn()
        .mockResolvedValueOnce(Response.json(value))
        .mockResolvedValueOnce(new Response(null, { status: 403 }));
      const config = { token: "123:synthetic", phoneId: "123" };
      expect((await preview(name, config, request))[0]).toBe("sample");
      expect(request.mock.calls[0][1].redirect).toBe("error");
      await expect(preview(name, config, request)).rejects.toThrow();
    },
  );
