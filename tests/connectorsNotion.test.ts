import { it, expect, vi, afterEach } from "vitest";
import { notion } from "../apps/api/connectorsNotion";
afterEach(() => {
  vi.unstubAllGlobals();
});
it("reads plain text on one shared Notion page without fetching linked resources", async () => {
  const page = crypto.randomUUID(),
    id = crypto.randomUUID();
  const f = vi.fn().mockResolvedValue(
    Response.json({
      object: "list",
      results: [
        {
          id,
          type: "paragraph",
          paragraph: {
            rich_text: [{ plain_text: "Context" }, { plain_text: " only" }],
          },
        },
        {
          id: crypto.randomUUID(),
          type: "file",
          file: { url: "https://untrusted.example" },
        },
      ],
    }),
  );
  vi.stubGlobal("fetch", f);
  expect(await notion.read("test", page)).toEqual([
    {
      title: "paragraph",
      text: "Context only",
      source:
        "https://www.notion.so/" +
        page.replaceAll("-", "") +
        "#" +
        id.replaceAll("-", ""),
    },
  ]);
  expect(f).toHaveBeenCalledTimes(1);
  expect(f).toHaveBeenCalledWith(
    "https://api.notion.com/v1/blocks/" +
      page.replaceAll("-", "") +
      "/children?page_size=20",
    expect.objectContaining({
      headers: expect.objectContaining({ Authorization: "Bearer test" }),
    }),
  );
  expect(notion.target.test("https://example.com")).toBe(false);
});
