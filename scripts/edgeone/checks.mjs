// Run with node --test scripts/edgeone/checks.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import onRequest from "./handler.mjs";
import { localMeter } from "./local-meter.mjs";

test("offline handler only passes fixture API requests", () => {
  let calls = 0;
  const localOrigin = (request) => {
    calls++;
    return request;
  };
  for (const url of [
    "https://example.com/api/session",
    "https://example.invalid/private",
    "https://example.invalid/api/../private",
  ])
    assert.throws(
      () => onRequest({ request: new Request(url), localOrigin }),
      /offline/,
    );
  const request = new Request("https://example.invalid/api/session");
  assert.equal(onRequest({ request, localOrigin }), request);
  assert.equal(calls, 1);
});
test("combine counters, preserve latest known bytes and separate UTC days", async () => {
  const writes = [];
  const m = localMeter((q, args) => writes.push(args));
  const a = m.add("sql", ["a", 1, 0, 1, 2, 1]);
  const b = m.add("sql", ["a", 0, 1, 2, 3, 123]);
  const c = m.add("sql", ["a", 1, 0, 1, 0, 0]);
  const d = m.add("sql", ["b", 1, 0, 5, 6, 0]);
  assert.equal(writes.length, 1);
  assert.deepEqual(await Promise.all([a, b, c, d]), [1, 1, 1, 2]);
  assert.deepEqual(writes, [
    ["a", 2, 1, 4, 5, 123],
    ["b", 1, 0, 5, 6, 0],
  ]);
});
test("read barriers flush pending work and all callers see a failed write", async () => {
  const m = localMeter(() => {
    throw Error("write failed");
  });
  const p = Array.from({ length: 2 }, () =>
    assert.rejects(m.add("sql", ["a", 1, 0, 0, 0, 0]), /write failed/),
  );
  m.flush();
  await Promise.all(p);
});
