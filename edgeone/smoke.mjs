// Low-volume remote GET checks. Provide the capability through a protected process.
import assert from "node:assert/strict";
const origin = "https://mailora-secondary.edgeone.dev";
let step = "private test capability";
try {
  const token = process.env.TEST_ACCESS_TOKEN;
  if (
    !token ||
    token.length !== 44 ||
    process.argv[2] !== "--private-secondary"
  )
    throw Error();
  for (const [path, status, authenticated, foreign] of [
    ["health", 403, false],
    ["health", 200, true],
    ["session", 403, true, true],
    ["settings", 401, true],
    ["signin", 404, true],
    ["google/callback", 404, true],
    ["subscriptions", 404, true],
  ]) {
    step = path;
    const headers = { Origin: foreign ? "https://untrusted.invalid" : origin };
    if (authenticated) headers["X-Mailora-Test"] = token;
    const start = performance.now();
    const res = await fetch(origin + "/api/" + path, {
      headers,
      redirect: "error",
      signal: AbortSignal.timeout(15000),
    });
    assert.equal(res.status, status);
    assert(res.headers.get("cache-control")?.includes("no-store"));
    assert.equal(res.headers.get("x-frame-options"), "DENY");
    assert.equal(res.headers.get("x-content-type-options"), "nosniff");
    assert(!res.headers.has("access-control-allow-origin"));
    if (status === 200) assert.deepEqual(await res.json(), { ok: true });
    else await res.body?.cancel();
    console.log(path, status, Math.round(performance.now() - start), "ms");
  }
} catch {
  console.error("Private check stopped at", step);
  process.exitCode = 1;
}
