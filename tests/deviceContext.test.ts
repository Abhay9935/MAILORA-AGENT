import { test, expect, vi, beforeEach } from "vitest";
import { deviceContext } from "../apps/web/deviceContext";
import { retrieve } from "../apps/api/aiPolicy";
const { api, state } = vi.hoisted(() => ({ api: vi.fn(), state: vi.fn() }));
vi.mock("../apps/web/shared", () => ({
  api,
  client: { getQueryState: state },
}));
const message = {
  id: "1",
  date: 123,
  subject: "Plan",
  from: "test@example.org",
  body: "Review the plan.",
  labels: ["INBOX"],
};
const question = "Summarize the plan";
beforeEach(() => {
  vi.resetAllMocks();
  state.mockReturnValue({
    status: "success",
    fetchStatus: "idle",
    data: [message],
    dataUpdatedAt: Date.now(),
  });
});
test("recent mail is ranked locally using only current IDs and the server pause state", async () => {
  api.mockResolvedValue({ ids: ["1"], paused: true });
  const evidence = retrieve(question, [message]);
  expect(evidence).toHaveLength(1);
  expect(await deviceContext(question, "")).toEqual({ evidence, paused: true });
  expect(api).toHaveBeenCalledExactlyOnceWith("/ai/context-index");
});
test("a missing message uses server retrieval instead of incomplete results", async () => {
  api
    .mockResolvedValueOnce({ ids: ["2"], paused: false })
    .mockResolvedValueOnce({ evidence: [], paused: true });
  expect(await deviceContext(question, "")).toEqual({
    evidence: [],
    paused: true,
  });
  expect(api).toHaveBeenLastCalledWith("/ai/context", {
    question,
    gmailQuery: undefined,
  });
});
test("Gmail queries and expired or invalidated snapshots bypass the local path", async () => {
  await deviceContext(question, "from:pat");
  state.mockReturnValueOnce({ ...state(), dataUpdatedAt: Date.now() - 65000 });
  await deviceContext(question, "");
  state.mockReturnValueOnce({ ...state(), isInvalidated: true });
  await deviceContext(question, "");
  expect(api.mock.calls.map((c) => c[0])).toEqual(Array(3).fill("/ai/context"));
});
