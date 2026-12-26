// Only these workspace reads may share a request. Keep Gmail network calls,
// session checks, message bodies and mutations on their own routes.
export const batchPaths = [
  "/settings",
  "/google/status",
  "/engine",
  "/snooze",
  "/priority",
  "/reply-style",
  "/contact-tones",
] as const;
export type BatchPath = (typeof batchPaths)[number];
export const isBatchPath = (path: string): path is BatchPath =>
  batchPaths.some((item) => item === path);

export function batchUrl(paths: BatchPath[]) {
  const params = new URLSearchParams();
  for (const path of new Set(paths)) params.append("path", path);
  return "/reads?" + params;
}
