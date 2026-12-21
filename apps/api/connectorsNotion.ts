import { z } from "zod";
import { type Adapter, bearer, request } from "./connectorsHttp";
const block = z
  .object({ id: z.uuid(), type: z.string() })
  .catchall(z.unknown());
const text = z.object({
  rich_text: z.array(z.object({ plain_text: z.string() })).optional(),
  title: z.string().optional(),
});
export const notion: Adapter = {
  token: /^(ntn_|secret_)[A-Za-z0-9_-]{20,255}$/,
  target: /^(?:[a-f\d]{32}|[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12})$/i,
  async read(token, target) {
    const id = target.replaceAll("-", "");
    const data = await request(
      "https://api.notion.com/v1/blocks/" + id + "/children?page_size=20",
      {
        ...bearer(token),
        "Notion-Version": "2025-09-03",
      },
    );
    const { results } = z
      .object({ object: z.literal("list"), results: z.array(block) })
      .parse(data);
    return results.slice(0, 20).flatMap((b) => {
      const item = text.safeParse(b[b.type]);
      if (!item.success) return [];
      const content =
        item.data.title ||
        item.data.rich_text?.map((t) => t.plain_text).join("");
      return content
        ? [
            {
              title: b.type.replaceAll("_", " "),
              text: content,
              source:
                "https://www.notion.so/" + id + "#" + b.id.replaceAll("-", ""),
            },
          ]
        : [];
    });
  },
};
