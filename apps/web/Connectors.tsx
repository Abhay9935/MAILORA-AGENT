import { useMutation, useQuery } from "@tanstack/react-query";
import { api } from "./shared";
type Status = { name: string; ready: boolean; connected: boolean };
function Service({
  service,
  refresh,
}: {
  service: Status;
  refresh: () => Promise<unknown>;
}) {
  const change = useMutation({
    mutationFn: (action: string) =>
      api<{ rows: string[] }>("/connectors", { name: service.name, action }),
    onSuccess: async () => {
      await refresh();
    },
  });
  return (
    <section className="card">
      <h2>{service.name} · Read only</h2>
      {service.connected ? (
        <>
          <button
            disabled={change.isPending}
            onClick={() => change.mutate("read")}
          >
            Read latest
          </button>{" "}
          <button
            disabled={change.isPending}
            onClick={() => change.mutate("disconnect")}
          >
            Disconnect
          </button>
        </>
      ) : (
        <button
          disabled={change.isPending}
          onClick={() => change.mutate("connect")}
        >
          Connect and preview
        </button>
      )}
      {change.error && <p role="alert">{change.error.message}</p>}
      {service.connected &&
        change.data &&
        (change.data.rows.length ? (
          <ul>
            {change.data.rows.map((r, i) => (
              <li key={i}>{r}</li>
            ))}
          </ul>
        ) : (
          <p>No results.</p>
        ))}
    </section>
  );
}
export function Connectors() {
  const q = useQuery({
    queryKey: ["/connectors"],
    queryFn: () => api<Status[]>("/connectors"),
    refetchInterval: false,
  });
  return q.error ? (
    <p role="alert">Cannot load optional services.</p>
  ) : (
    <>
      {q.data && (
        <details className="card">
          <summary>
            Optional services · {q.data.filter((s) => s.connected).length} of{" "}
            {q.data.length} connected
          </summary>
          <p>
            Only an admin can use these read-only previews. Setup uses a private
            Cloudflare configuration. A configured service still needs a
            successful preview.
          </p>
          <ul>
            {q.data.map((s) => (
              <li key={s.name}>
                {s.name} ·{" "}
                {s.connected
                  ? "Connected"
                  : s.ready
                    ? "Ready to test"
                    : "Setup required"}
              </li>
            ))}
          </ul>
        </details>
      )}
      {q.data
        ?.filter((s) => s.ready)
        .map((s) => (
          <Service key={s.name} service={s} refresh={q.refetch} />
        ))}
    </>
  );
}
