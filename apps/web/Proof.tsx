import type { Source } from "../decision";
export function Proof({ m }: { m: Source }) {
  return (
    <button
      type="button"
      className="underline"
      onClick={() => {
        const node = document.getElementById(
          "original-" + m.id,
        ) as HTMLDetailsElement | null;
        if (node) {
          node.open = true;
          node.querySelector("summary")?.focus();
          node.scrollIntoView({ block: "start" });
        }
      }}
    >
      Show original · {m.from} · {new Date(m.date).toLocaleString()}
    </button>
  );
}
