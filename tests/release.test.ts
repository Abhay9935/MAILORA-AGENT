import { it, expect } from "vitest";
import { initial, schema } from "../scripts/production.mjs";
it("isolates first release credentials and fails closed on incomplete settings", () => {
  const first = initial("https://mailos.test.workers.dev");
  expect(first.KEY).not.toBe(initial(first.ORIGIN).KEY);
  expect(first.GOOGLE_POLICY_REVIEWED).toBe("false");
  expect(first.AI_TERMS_VERIFIED).toBe("no");
  for (const patch of [
    { ORIGIN: "http://example.org" },
    { AI_TERMS_VERIFIED: "yes" },
    { GOOGLE_POLICY_REVIEWED: "true" },
    { MS_POLICY_REVIEWED: "true" },
    { ADMIN_PASSWORD: "" },
  ])
    expect(schema.safeParse({ ...first, ...patch }).success).toBe(false);
});
