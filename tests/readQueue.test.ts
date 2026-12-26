import { test, expect, vi } from "vitest";
import { readQueue } from "../apps/web/readQueue";

test("reads share a request, ignore cancellations and isolate partial failures", async () => {
  const fetchData = vi.fn(async () => ({ "/settings": { paused: true } }));
  const read = readQueue(fetchData, () => "one");
  const aborted = new AbortController();
  const results = Promise.allSettled([
    read("/priority", aborted.signal),
    read("/settings", new AbortController().signal),
    read("/snooze", new AbortController().signal),
  ]);
  aborted.abort();
  expect(await results).toMatchObject([
    { status: "rejected" },
    { status: "fulfilled", value: { paused: true } },
    { status: "rejected" },
  ]);
  expect(fetchData).toHaveBeenCalledExactlyOnceWith(
    "/reads?path=%2Fsettings&path=%2Fsnooze",
    expect.any(AbortSignal),
  );
});
test("pending results cannot transfer to a switched account", async () => {
  let owner = "one";
  const read = readQueue(
    async () => {
      owner = "two";
      return { paused: false };
    },
    () => owner,
  );
  await expect(
    read("/settings", new AbortController().signal),
  ).rejects.toMatchObject({ name: "AbortError" });
});
