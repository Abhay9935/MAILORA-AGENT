import { batchUrl, type BatchPath } from "../readBatch";

type Pending = {
  path: BatchPath;
  signal: AbortSignal;
  resolve: (value: unknown) => void;
  reject: (error: unknown) => void;
};

// Group reads requested in the same render or timer callback. React Query
// still owns the individual cache keys, invalidation and cancellation.
export function readQueue(
  fetchData: (path: string, signal: AbortSignal) => Promise<unknown>,
  workspace: () => string | undefined,
) {
  let queue: Pending[] = [];
  async function flush(owner: string | undefined) {
    const reads = queue;
    queue = [];
    const live = reads.filter((read) => !read.signal.aborted);
    const controller = new AbortController();
    const cancel = () => {
      if (live.every((read) => read.signal.aborted)) controller.abort();
    };
    try {
      if (!owner || owner !== workspace()) throw Error("Account changed");
      for (const read of live) read.signal.addEventListener("abort", cancel);
      const paths = live.map((read) => read.path);
      const result =
        live.length === 0
          ? {}
          : live.length === 1
            ? { [paths[0]]: await fetchData(paths[0], controller.signal) }
            : ((await fetchData(batchUrl(paths), controller.signal)) as Record<
                string,
                unknown
              >);
      for (const read of reads) {
        if (read.signal.aborted || owner !== workspace())
          read.reject(new DOMException("Read cancelled", "AbortError"));
        else if (Object.hasOwn(result, read.path))
          read.resolve(result[read.path]);
        else
          read.reject(
            Error("Could not load workspace data. Refresh to try again."),
          );
      }
    } catch (error) {
      for (const read of reads) read.reject(error);
    } finally {
      for (const read of live) read.signal.removeEventListener("abort", cancel);
    }
  }
  return (path: BatchPath, signal: AbortSignal) =>
    new Promise<unknown>((resolve, reject) => {
      if (!queue.length) {
        const owner = workspace();
        queueMicrotask(() => void flush(owner));
      }
      queue.push({ path, signal, resolve, reject });
    });
}
