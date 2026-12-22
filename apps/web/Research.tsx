import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { api } from "./shared";
type Paper = {
  title: string;
  publisher: string;
  year?: number;
  url: string;
  abstract?: string;
};
export default function Research() {
  const [topic, edit] = useState("");
  const search = useMutation({
    mutationFn: (query: string) =>
      api<Paper[]>("/research", { query, approved: true }),
  });
  return (
    <details className="card">
      <summary>Research a public topic</summary>
      <p>
        Search Crossref for up to five publications. Enter only public terms. No
        email text is added. Check the original studies before relying on a
        claim.
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (confirm("Share only these words with Crossref?\n" + topic.trim()))
            search.mutate(topic.trim());
        }}
      >
        <label>
          Public research topic
          <input
            required
            maxLength={140}
            value={topic}
            onChange={(e) => {
              edit(e.target.value);
              search.reset();
            }}
          />
        </label>
        <button className="btn" disabled={!topic.trim() || search.isPending}>
          Review search
        </button>
      </form>
      {search.error && <p role="alert">{search.error.message}</p>}
      {search.data?.length === 0 && <p>No matching publications found.</p>}
      {search.data?.map((paper, i) => (
        <article className="my-3" key={paper.url + i}>
          <a href={paper.url} target="_blank" rel="noreferrer">
            [{i + 1}] {paper.title}
          </a>
          <p>
            {paper.publisher} · {paper.year || "Undated"}
          </p>
          {paper.abstract && <p>{paper.abstract}</p>}
        </article>
      ))}
    </details>
  );
}
