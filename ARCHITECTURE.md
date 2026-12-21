# MailOS architecture plan
A single-owner Cloudflare Worker serves a React SPA and same-origin Hono API. D1 holds encrypted mailbox data and durable jobs. Gmail sync feeds classification, policy, review and audited execution. Cron drives scheduled work independently of browsers. Optional outbound-only Python companion runs Ollama. Default to manual control and no cloud inference.
