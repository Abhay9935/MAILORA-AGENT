import { refuse } from "./headers.mjs";

import { transport } from "./transport.mjs";
import { unlock } from "./vault.mjs";

export async function onRequest({ request, env }) {
  try {
    const config = await unlock(request, env);
    if (!config) return refuse(404);
    try {
      if (
        new URL(request.url).pathname === "/api/health" &&
        request.method === "GET"
      ) {
        const origin = request.headers.get("Origin");
        if (origin !== null && origin !== env.ORIGIN) return refuse(403);
        if (
          env.SELF_SIGNUP !== "false" ||
          env.GOOGLE_POLICY_REVIEWED !== "false" ||
          env.GOOGLE_CLIENT_ID ||
          env.GOOGLE_CLIENT_SECRET
        )
          return refuse(503);
        const result = await transport(config).execute({
          sql: "SELECT COUNT(*) AS n FROM attempts",
        });
        if (!Number.isInteger(result.rows[0]?.n)) return refuse(503);
        const headers = new Headers(refuse(403).headers);
        headers.set("Content-Type", "application/json");
        return new Response('{"ok":true}', { status: 200, headers });
      }
      const { backend } = await import("./backend.mjs");

      return await backend({ request, env: config }, transport);
    } catch {
      return refuse(503);
    }
  } catch {
    return refuse(403);
  }
}
