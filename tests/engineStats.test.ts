import { expect, it } from "vitest";
import { responseTimes } from "../apps/web/WorkStats";
it("pairs cached replies chronologically within the same thread and skips drafts", () => {
  const msg = (mins: number, labels: string[], threadId = "a") => ({
    threadId,
    labels,
    date: mins * 60000,
  });
  expect(
    responseTimes([
      msg(30, ["SENT"]),
      msg(15, []),
      msg(10, []),
      msg(18, ["DRAFT", "SENT"]),
      msg(12, ["SENT"], "b"),
      msg(20, ["SENT"]),
    ]),
  ).toEqual({ received: 2, replies: 1, meanMinutes: 10 });
  expect(responseTimes([]).meanMinutes).toBeNull();
});
