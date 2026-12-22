import { useMutation } from "@tanstack/react-query";
import { useData, api, refresh } from "./shared";
export default function Away() {
  const { data, error } = useData("/away");
  const action = useMutation({
    mutationFn: (rule: unknown) => api("/away", { rule }),
    onSuccess: async () => {
      await refresh();
    },
  });
  return (
    <section className="card">
      <h2>Automatic replies</h2>
      <p>
        Send your exact text once to each approved address during this period.
        Only new, direct, unread mail that passes sender and loop checks
        qualifies. Excludes replies and lists. No AI-generated messages.
      </p>
      {data?.until ? (
        <>
          <p>
            Active until {new Date(data.until).toLocaleString()} for{" "}
            {data.addresses.join(", ")}
          </p>
          <p>{data.text}</p>
          <button className="btn" onClick={() => action.mutate(null)}>
            Stop automatic replies
          </button>
        </>
      ) : (
        <details>
          <summary>Set up automatic replies</summary>
          <form
            className="grid gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              const addresses = String(f.get("addresses"))
                  .split(",")
                  .map((x) => x.trim()),
                text = String(f.get("text")).trim(),
                days = Number(f.get("days"));
              if (
                confirm(
                  "Send this message automatically once per address over " +
                    days +
                    " day(s)?\n" +
                    addresses.join(", ") +
                    "\n\n" +
                    text,
                )
              )
                action.mutate({ addresses, text, days });
            }}
          >
            <label>
              Approved email addresses (1–5, separated by commas)
              <input required multiple type="email" name="addresses" />
            </label>
            <label>
              Message
              <textarea required name="text" maxLength={500} />
            </label>
            <label>
              Days
              <input
                required
                type="number"
                defaultValue={1}
                min={1}
                max={7}
                name="days"
              />
            </label>
            <button className="btn" disabled={action.isPending}>
              Review and enable
            </button>
          </form>
        </details>
      )}
      {(error || action.error) && (
        <p role="alert">{(error || action.error)?.message}</p>
      )}
    </section>
  );
}
