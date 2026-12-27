// Only for the single-process SQLite fixture. Each caller awaits the same
// durable write. Never share promises across serverless request contexts.
export function localMeter(write) {
  let pending;
  function flush() {
    if (!pending) return;
    const group = pending;
    pending = undefined;
    try {
      group.resolve(write(group.query, group.values));
    } catch (error) {
      group.reject(error);
    }
  }
  function add(query, values) {
    if (values.length !== 6) throw Error("Unexpected meter statement");
    if (pending && (pending.query !== query || pending.values[0] !== values[0]))
      flush();
    if (!pending) {
      pending = { ...Promise.withResolvers(), query, values: [...values] };
      const current = pending;
      setImmediate(() => {
        if (pending === current) flush();
      });
    } else {
      // Sum requests, scheduled runs, reads and writes. Keep last known size.
      for (let i = 1; i <= 4; i++) pending.values[i] += values[i];
      if (values[5] > 0) pending.values[5] = values[5];
    }
    return pending.promise;
  }
  return { add, flush };
}
