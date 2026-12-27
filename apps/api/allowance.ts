// Provider counters are supplied by an operator from the matching current
// billing windows. Do not infer billed CPU or row scans from wall time.
export const ceiling = {
  primary: {
    requests: 100000,
    reads: 5000000,
    writes: 100000,
    bytes: 500000000,
    accountBytes: 5000000000,
    cpuPerRequestMs: 10,
  },
  secondary: {
    requests: 3000000,
    cpuMs: 3000000,
    reads: 500000000,
    writes: 10000000,
    bytes: 5000000000,
  },
};
export function spare(
  provider: keyof typeof ceiling,
  raw?: string,
  now = Date.now(),
) {
  try {
    const snapshot = JSON.parse(raw || "");
    const { at, reserve = 0.2 } = snapshot;
    if (
      !Number.isSafeInteger(at) ||
      at > now ||
      now - at > 3600000 ||
      !Number.isFinite(reserve) ||
      reserve < 0.1 ||
      reserve > 0.9
    )
      return false;
    return Object.entries(ceiling[provider]).every(([k, limit]) => {
      const used = snapshot[k];
      return Number.isFinite(used) && used >= 0 && used < limit * (1 - reserve);
    });
  } catch {
    return false;
  }
}
