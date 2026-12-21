import { z } from "zod";
import { type Adapter, request, deny } from "./connectorsHttp";
const chat = z.object({
  id: z.number().int(),
  type: z.enum(["group", "supergroup", "channel"]),
  title: z.string(),
  description: z.string().optional(),
  pinned_message: z
    .object({ text: z.string().optional(), caption: z.string().optional() })
    .optional(),
});
export const telegram: Adapter = {
  token: /^\d{5,16}:[a-zA-Z0-9_-]{25,80}$/,
  target: /^-[1-9]\d{1,15}$/,
  async read(token, target) {
    // Telegram requires the credential in the path. Never pass that URL into errors.
    const response = await request(
      "https://api.telegram.org/bot" + token + "/getChat?chat_id=" + target,
    );
    const { result } = z
      .object({ ok: z.literal(true), result: chat })
      .parse(response);
    if (String(result.id) !== target) deny("Resource unavailable");
    const body = result.pinned_message?.text || result.pinned_message?.caption;
    const entries = [
      { title: result.title, text: result.description || result.type },
    ];
    if (body) entries.push({ title: "Pinned message", text: body });
    return entries;
  },
};
