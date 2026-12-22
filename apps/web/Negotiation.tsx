import { useState } from "react";
export function counterOffer(
  selling: boolean,
  limit: number,
  target: number,
  offer: number,
  currency: string,
) {
  if (
    ![limit, target, offer].every(
      (v) => Number.isFinite(v) && v > 0 && v <= 1e10,
    ) ||
    !/^[A-Z]{3}$/.test(currency)
  )
    throw Error("Check the three amounts and currency.");
  if (selling ? target < limit : target > limit)
    throw Error("Your target falls outside your limit.");
  const fmt = (n: number) => currency + " " + n.toFixed(2);
  const better = selling ? offer >= target : offer <= target;
  const inside = selling ? offer >= limit : offer <= limit;
  return {
    reason: better
      ? "The offer meets your target. Confirm the terms before agreeing."
      : inside
        ? "The offer is within your limit. You can still ask for your target."
        : "The offer is outside your limit. This draft asks for your target.",
    body: better
      ? "Thank you for offering " +
        fmt(offer) +
        ". Could you confirm the full terms and timing in writing before I decide?"
      : "Thanks for the offer. Would you consider " +
        fmt(target) +
        " instead? Please let me know which terms are flexible.",
  };
}
export default function Negotiation({ draft }: { draft: (s: string) => void }) {
  const [result, set] = useState<ReturnType<typeof counterOffer>>();
  const [error, fail] = useState("");
  return (
    <details>
      <summary>Prepare a counteroffer</summary>
      <p>
        Enter all amounts in one currency. Your private limit stays in this tab.
        Nothing is sent here.
      </p>
      <form
        onChange={() => set(undefined)}
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          fail("");
          try {
            set(
              counterOffer(
                f.get("role") === "sell",
                Number(f.get("limit")),
                Number(f.get("target")),
                Number(f.get("offer")),
                String(f.get("currency")).toUpperCase(),
              ),
            );
          } catch (e) {
            fail((e as Error).message);
          }
        }}
      >
        <label>
          Role
          <select name="role">
            <option value="sell">Seller · minimum price</option>
            <option value="buy">Buyer · maximum price</option>
          </select>
        </label>
        <label>
          Currency
          <input name="currency" defaultValue="INR" required maxLength={3} />
        </label>
        {["offer", "target", "limit"].map((k) => (
          <label className="block" key={k}>
            {k === "limit"
              ? "Private limit"
              : k === "target"
                ? "Target price"
                : "Their offer"}
            <input type="number" step="0.01" min="0.01" name={k} required />
          </label>
        ))}
        <button className="btn">Check terms</button>
      </form>
      {error && <p role="alert">{error}</p>}
      {result && (
        <>
          <p>{result.reason}</p>
          <p>{result.body}</p>
          <button onClick={() => draft(result.body)}>Review in Compose</button>
        </>
      )}
    </details>
  );
}
