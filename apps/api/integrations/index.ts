import { Hono } from "hono";
import { z } from "zod";
import { get, put, del, type ContextEnv, type Env } from "../shared";
const providers = z.enum([
  "GitHub",
  "Slack",
  "Notion",
  "Outlook",
  "Zoom",
  "Telegram",
  "WhatsApp",
]);
type Provider = z.infer<typeof providers>;
const credentials = z.object({
  token: z.string().regex(/^[!-~]{1,8192}$/),
  phoneId: z.string().regex(/^\d+$/).optional(),
});
type Config = z.infer<typeof credentials>;
export async function preview(
  provider: Provider,
  config: Config,
  request: typeof fetch = fetch,
) {
  const { token, phoneId } = credentials.parse(config);
  const headers: Record<string, string> = { Authorization: "Bearer " + token };
  let url: string, body: string | undefined;
  switch (provider) {
    case "GitHub":
      headers["User-Agent"] = "Mailora";
      url = "https://api.github.com/user/repos?per_page=5&sort=updated";
      break;
    case "Slack":
      url =
        "https://slack.com/api/conversations.list?types=public_channel&limit=5&exclude_archived=true";
      break;
    case "Outlook":
      url =
        "https://graph.microsoft.com/v1.0/me/mailFolders/inbox/messages?$select=subject&$top=5";
      break;
    case "Zoom":
      url =
        "https://api.zoom.us/v2/users/me/meetings?type=upcoming&page_size=5";
      break;
    case "Notion":
      url = "https://api.notion.com/v1/search";
      headers["Notion-Version"] = "2025-09-03";
      headers["Content-Type"] = "application/json";
      body = JSON.stringify({
        filter: { property: "object", value: "page" },
        page_size: 5,
      });
      break;
    case "Telegram":
      if (!/^\d+:[a-zA-Z0-9_-]+$/.test(token)) throw Error();
      delete headers.Authorization;
      url = "https://api.telegram.org/bot" + token + "/getMe";
      break;
    case "WhatsApp":
      if (!phoneId) throw Error();
      url =
        "https://graph.facebook.com/v23.0/" +
        phoneId +
        "?fields=verified_name,quality_rating";
      break;
  }
  const response = await request(url, {
    headers,
    body,
    method: body ? "POST" : "GET",
    redirect: "error",
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw Error();
  const json: any = await response.json();
  if (!json || json.error || json.ok === false) throw Error();
  let values: unknown[];
  switch (provider) {
    case "GitHub":
      values = json.slice(0, 5).map((row: any) => row.full_name);
      break;
    case "Slack":
      values = json.channels.slice(0, 5).map((row: any) => row.name);
      break;
    case "Outlook":
      values = json.value
        .slice(0, 5)
        .map((row: any) => row.subject || "(No subject)");
      break;
    case "Zoom":
      values = json.meetings.slice(0, 5).map((row: any) => row.topic);
      break;
    case "Notion":
      values = json.results
        .slice(0, 5)
        .map(
          (row: any) =>
            (Object.values(row.properties || {}) as any[]).find(
              (p) => p.type === "title",
            )?.title?.[0]?.plain_text || "Untitled page",
        );
      break;
    case "Telegram":
      values = [json.result.username];
      break;
    case "WhatsApp":
      values = [json.verified_name, json.quality_rating || "Unrated"];
      break;
  }
  return values.map((v) => z.string().parse(v).slice(0, 160));
}
function config(env: Env, name: Provider) {
  try {
    const entry = credentials.parse(
      JSON.parse(env.MAILORA_READ_ONLY || "{}")[name],
    );
    if (name === "WhatsApp" && !entry.phoneId) return null;
    if (name === "Telegram" && !/^\d+:[a-zA-Z0-9_-]+$/.test(entry.token))
      return null;
    return entry;
  } catch {
    return null;
  }
}
const app = new Hono<ContextEnv>();
export default app;
app.use("/connectors", async (c, next) => {
  if (c.env.WORKSPACE) return c.json({ error: "Owner only" }, 403);
  await next();
});
app.get("/connectors", async (c) => {
  const rows = await Promise.all(
    providers.options.map(async (name) =>
      !config(c.env, name)
        ? { name, ready: false, connected: false }
        : {
            name,
            ready: true,
            connected: !!(await get(c.env, "connectors", name)),
          },
    ),
  );
  return c.json(rows);
});
app.post("/connectors", async (c) => {
  const { name, action } = z
    .object({
      name: providers,
      action: z.enum(["connect", "read", "disconnect"]),
    })
    .parse(await c.req.json());
  if (action === "disconnect") {
    await del(c.env, "connectors", name);
    return c.json({ rows: [] });
  }
  const auth = config(c.env, name);
  if (!auth || (action === "read" && !(await get(c.env, "connectors", name))))
    return c.json({ error: "Connect this service first." }, 409);
  try {
    const rows = await preview(name, auth);
    if (action === "connect") await put(c.env, "connectors", name, true);
    return c.json({ rows });
  } catch {
    return c.json(
      { error: "Could not read this service. Check its access and try again." },
      502,
    );
  }
});
