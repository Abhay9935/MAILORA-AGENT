import { it, expect, vi, afterEach } from "vitest";
import { github } from "../apps/api/connectorsGithub";
import { request } from "../apps/api/connectorsHttp";
afterEach(() => {
  vi.unstubAllGlobals();
});
it("retrieves only fixed issue and review endpoints and builds its own citations", async () => {
  const f = vi.fn();
  vi.stubGlobal("fetch", f);
  for (const result of [
    { login: "octocat" },
    {
      number: 10,
      title: "Discuss",
      state: "open",
      pull_request: {},
      html_url: "https://untrusted.example",
    },
    [{ id: 1, body: "Ready" }],
    [{ id: 2, user: { login: "alex" }, state: "CHANGES_REQUESTED" }],
    [{ id: 3, body: "Check date" }],
  ])
    f.mockResolvedValueOnce(Response.json(result));
  const data = await github.read("test", "team/repo#10");
  expect(data.map((e) => e.source)).toEqual(
    ["", "#issuecomment-1", "#pullrequestreview-2", "#discussion_r3"].map(
      (anchor) => "https://github.com/team/repo/pull/10" + anchor,
    ),
  );
  expect(data[2].title).toContain("CHANGES_REQUESTED");
  expect(data[3].text).toBe("Check date");
  for (const [url, init] of f.mock.calls) {
    expect(new URL(url).origin).toBe("https://api.github.com");
    expect(init).toMatchObject({
      method: "GET",
      redirect: "error",
      headers: { Authorization: "Bearer test" },
    });
  }
  for (const invalid of [
    "a/..#1",
    "a/%2f#1",
    "https://evil.org/repo#123",
    "a/b#1?token=123",
  ])
    expect(github.target.test(invalid)).toBe(false);
});
it.each([
  [302, "Provider unavailable"],
  [401, "Reauthorization required"],
  [402, "Unavailable under current plan"],
  [403, "Permission missing"],
  [404, "Resource unavailable"],
  [429, "Rate limited"],
])(
  "rejects HTTP %i without leaking provider messages",
  async (status, state) => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(new Response("private", { status: Number(status) })),
    );
    await expect(request("https://api.github.com/user")).rejects.toThrow(
      String(state),
    );
  },
);
it("limits untrusted provider response size", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(Response.json("a".repeat(1024 * 1024))),
  );
  await expect(request("https://api.github.com/user")).rejects.toThrow(
    "Provider unavailable",
  );
});
