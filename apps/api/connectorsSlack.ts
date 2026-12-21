import { z } from "zod";
import {
  type Adapter,
  bearer,
  request,
  ProviderError,
  deny,
} from "./connectorsHttp";
const result = z.object({
  ok: z.boolean(),
  error: z.string().optional(),
  messages: z
    .array(
      z.object({
        user: z.string().optional(),
        text: z.string().optional(),
        ts: z.string().regex(/^\d{1,11}\.\d{1,9}$/),
      }),
    )
    .optional(),
});
export const slack: Adapter = {
  token: /^xoxb-[a-zA-Z0-9-]{20,250}$/,
  target: /^[CG][A-Z0-9]{7,15}$/,
  async read(token, channel) {
    const data = result.parse(
      await request(
        "https://slack.com/api/conversations.history?channel=" +
          channel +
          "&limit=10",
        bearer(token),
      ),
    );
    if (!data.ok) {
      switch (data.error) {
        case "missing_scope":
        case "not_in_channel":
        case "no_permission":
          deny("Permission missing");
        case "invalid_auth":
        case "token_expired":
        case "token_revoked":
        case "account_inactive":
        case "not_authed":
          deny("Reauthorization required");
        case "paid_only":
        case "feature_not_enabled":
          deny("Unavailable under current plan");
        case "ratelimited":
          throw new ProviderError("Rate limited", 60);
        case "channel_not_found":
          deny("Resource unavailable");
        default:
          deny("Provider unavailable");
      }
    }
    if (!data.messages) deny("Provider unavailable");
    return data.messages
      .slice(0, 10)
      .filter((item) => item.text)
      .map((item) => ({
        title:
          (item.user || "Channel update") +
          " · " +
          new Date(Number(item.ts) * 1000).toISOString(),
        text: item.text!,
      }));
  },
};
