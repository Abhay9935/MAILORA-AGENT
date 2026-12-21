import { it, expect, vi, afterEach } from "vitest";
import { slack } from "../apps/api/connectorsSlack";
afterEach(() => {
  vi.unstubAllGlobals();
});
it.each([
  ["missing_scope", "Permission missing"],
  ["token_revoked", "Reauthorization required"],
  ["paid_only", "Unavailable under current plan"],
  ["ratelimited", "Rate limited"],
])("handles Slack application-level %s", async (error, state) => {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(Response.json({ ok: false, error })),
  );
  await expect(slack.read("test", "C01234567")).rejects.toThrow(state);
});
it("limits history to one named channel with no DM or file access", async () => {
  const f = vi
    .fn()
    .mockResolvedValue(
      Response.json({
        ok: true,
        messages: [
          {
            ts: "1735689600.123456",
            text: "Update",
            user: "user",
            files: [{ url: "https://example.com" }],
          },
        ],
      }),
    );
  vi.stubGlobal("fetch", f);
  expect(await slack.read("test", "C01234567")).toEqual([
    { title: "user · 2025-01-01T00:00:00.123Z", text: "Update" },
  ]);
  expect(f).toHaveBeenCalledTimes(1);
  expect(f).toHaveBeenCalledWith(
    "https://slack.com/api/conversations.history?channel=C01234567&limit=10",
    expect.objectContaining({ method: "GET" }),
  );
  expect(slack.target.test("D01234567")).toBe(false);
});
