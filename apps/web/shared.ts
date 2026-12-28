import { hasGmail, type GoogleStatus } from "./googleAccess";
import { isBatchPath } from "../readBatch";
import { readQueue } from "./readQueue";
import {
  refreshPeriod,
  needsSessionCheck,
  canReuseInbox,
  type MailCheck,
} from "../inboxCache";
import { eraseOffline } from "./offline/store";
import { QueryClient, useQuery } from "@tanstack/react-query";
export const client = new QueryClient({
  defaultOptions: { queries: { retry: false, refetchInterval: 30000 } },
});
let workspace: string | undefined;
let batchReads = false;
const queuedRead = readQueue(
  (path, signal) => api(path, undefined, signal),
  () => workspace,
);
let lastCheck = 0;
let evidence: MailCheck = {};
let inboxReadStarted = 0;

// One timer for the first page even when several panels use the same query.
// Manual refresh, invalidation, focus and older pages still use React Query.
export function watchInbox() {
  let round = 0;
  const timer = setInterval(() => {
    round++;
    if (document.hidden || !navigator.onLine || !workspace) return;
    // Align periodic workspace reads so single queries do not drift apart.
    const elapsed = round * refreshPeriod("/google/messages");
    if (batchReads && elapsed % 900000 === 0)
      void client.refetchQueries(
        {
          type: "active",
          predicate: (query) => {
            const path = query.queryKey[0];
            return (
              typeof path === "string" &&
              isBatchPath(path) &&
              elapsed % refreshPeriod(path) === 0
            );
          },
        },
        { cancelRefetch: false },
      );
    const key = ["/google/messages"];
    const state = client.getQueryState(key);
    if (!state || state.fetchStatus !== "idle") return;
    if (
      state.status === "success" &&
      !state.isInvalidated &&
      canReuseInbox(Date.now(), inboxReadStarted, lastCheck, evidence, round)
    )
      return;
    void client.refetchQueries(
      { queryKey: key, exact: true, type: "active" },
      { cancelRefetch: false },
    );
  }, refreshPeriod("/google/messages"));
  return () => clearInterval(timer);
}
export function verifyIdleSession() {
  if (
    !document.hidden &&
    navigator.onLine &&
    needsSessionCheck(Date.now(), lastCheck)
  )
    void client.refetchQueries({
      queryKey: ["/session"],
      exact: true,
      type: "active",
    });
}
// Only send an invalidation signal. Never send mail or identifiers to another tab.
const changes =
  typeof window !== "undefined" && "BroadcastChannel" in window
    ? new BroadcastChannel("mailora-account")
    : null;
if (
  changes &&
  ["connected", "partial", "sync", "deferred"].includes(
    new URLSearchParams(location.search).get("gmail") || "",
  )
) {
  changes.postMessage("gmail-updated");
}
if (changes)
  changes.onmessage = (event) => {
    if (!workspace) return;
    if (event.data === "gmail-updated") {
      void refreshPaths("/google/status", "/google/messages", "/google/labels");
      return;
    }
    client.clear();
    sessionStorage.clear();
    eraseOffline();
    location.reload();
  };
export async function api<T = any>(
  path: string,
  body?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  const boundary = [
    "/logout",
    "/erase",
    "/mailboxes/switch",
    "/google/disconnect",
  ].includes(path);
  if (boundary) eraseOffline();
  const headers: Record<string, string> = {};
  if (workspace) headers["X-Workspace"] = workspace;
  const started = Date.now();
  if (path === "/google/check-new") evidence = {};
  const response = await fetch(
    "/api" + path,
    body === undefined
      ? { headers, signal }
      : {
          method: "POST",
          signal,
          headers: { ...headers, "Content-Type": "application/json" },
          body: JSON.stringify(body),
        },
  ).catch(() => {
    throw Error(
      "Cannot reach Mailora. Check your connection and refresh before retrying.",
    );
  });
  if (response.status === 401 && path !== "/login" && workspace) {
    eraseOffline();
    sessionStorage.clear();
    location.replace("/");
    location.reload();
    throw Error("Please sign in again");
  }
  const result: any = await response.json().catch(() => {
    throw Error(
      "Mailora could not read the response. Refresh to check the latest status.",
    );
  });
  if (!response.ok && result.error === "Invalid request")
    throw Error("Check all required fields and try again.");
  if (
    !response.ok &&
    result.error ===
      "Operation failed. Check configuration and service availability."
  )
    throw Error(
      "Mailora could not finish that request. Check the latest status before trying again.",
    );
  if (!response.ok)
    throw new Error(
      result.error || "Request failed. Refresh to check the latest status.",
    );
  if (boundary || path === "/login") {
    lastCheck = 0;
    inboxReadStarted = 0;
    evidence = {};
    changes?.postMessage("reset");
    if (boundary && path !== "/google/disconnect") client.clear();
  }
  if (
    path === "/google/check-new" &&
    headers["X-Workspace"] &&
    headers["X-Workspace"] === workspace
  ) {
    lastCheck = started;
    evidence = result;
  }
  if (
    path === "/google/messages" &&
    workspace &&
    headers["X-Workspace"] === workspace &&
    !signal?.aborted
  )
    inboxReadStarted = started;
  if (path === "/session") {
    if (workspace && workspace !== result.workspace) {
      eraseOffline();
      sessionStorage.clear();
      location.replace("/");
      location.reload();
      throw Error("Account changed");
    }
    workspace = result.workspace || undefined;
    batchReads = !!workspace && result.batchReads === true;
    if (sessionStorage.getItem("currentWorkspace") !== workspace) {
      if (sessionStorage.getItem("currentWorkspace")) eraseOffline();
      sessionStorage.clear();
      sessionStorage.setItem("currentWorkspace", workspace || "");
    }
  }
  return result;
}
export function useData<T = any>(path: string) {
  const period = refreshPeriod(path);
  const freshness =
    period === 1800000 ? 300000 : period === 900000 ? 120000 : 60000;
  return useQuery<T>({
    queryKey: [path],
    queryFn: ({ signal }) =>
      batchReads && isBatchPath(path)
        ? (queuedRead(path, signal) as Promise<T>)
        : api<T>(path, undefined, signal),
    ...(path === "/session"
      ? {
          refetchInterval: false as const,
          staleTime: 10000,
          refetchOnWindowFocus: "always" as const,
        }
      : period > 30000
        ? {
            refetchInterval:
              path === "/google/messages" || (batchReads && isBatchPath(path))
                ? (false as const)
                : period,
            staleTime:
              path === "/google/status"
                ? // Consent can finish in another tab while this view is open.
                  (query) =>
                    hasGmail(query.state.data as GoogleStatus | undefined)
                      ? freshness
                      : 0
                : freshness,
          }
        : {}),
  });
}
// Include paginated query keys for the affected resource only.
export function refreshPaths(...paths: string[]) {
  return client.invalidateQueries({
    predicate: ({ queryKey }) =>
      paths.includes(String(queryKey[0]).split("?")[0]),
  });
}
export function refresh() {
  return client.invalidateQueries();
}

export async function attachmentBytes(path: string, signal?: AbortSignal) {
  const res = await fetch(path, {
    signal,
    headers: workspace ? { "X-Workspace": workspace } : {},
    cache: "no-store",
  });
  if (
    !res.ok ||
    !res.headers.get("content-type")?.startsWith("application/octet-stream")
  )
    throw Error("Attachment unavailable");
  return res.arrayBuffer();
}
