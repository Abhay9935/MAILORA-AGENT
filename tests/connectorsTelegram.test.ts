import { it, expect, vi, afterEach } from "vitest";
import { telegram } from "../apps/api/connectorsTelegram";
afterEach(() => {
  vi.unstubAllGlobals();
});
it("reads one Telegram group and pin without consuming bot updates", async () => {
  const f = vi
    .fn()
    .mockResolvedValue(
      Response.json({
        ok: true,
        result: {
          id: -123,
          type: "supergroup",
          title: "Team",
          pinned_message: { text: "Welcome" },
        },
      }),
    );
  vi.stubGlobal("fetch", f);
  expect(await telegram.read("test", "-123")).toEqual([
    { title: "Team", text: "supergroup" },
    { title: "Pinned message", text: "Welcome" },
  ]);
  expect(f).toHaveBeenCalledTimes(1);
  expect(f.mock.calls[0][0]).toBe(
    "https://api.telegram.org/bottest/getChat?chat_id=-123",
  );
  expect(telegram.target.test("123")).toBe(false);
});
it("rejects a mismatched chat identity", async () => {
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValue(
        Response.json({
          ok: true,
          result: { id: -456, type: "channel", title: "Other" },
        }),
      ),
  );
  await expect(telegram.read("test", "-123")).rejects.toThrow(
    "Resource unavailable",
  );
});
