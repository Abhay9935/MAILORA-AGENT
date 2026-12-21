import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ExternalLink } from "lucide-react";
import { api } from "./shared";

type DrivePage = {
  files: { id: string; name: string; modifiedTime: string; mimeType: string }[];
  nextPageToken?: string;
};
export default function Drive() {
  const [name, setName] = useState("");
  const [query, setQuery] = useState("");
  const [pages, setPages] = useState([""]);
  const path =
    "/google/drive?" +
    new URLSearchParams({ q: query, page: pages[pages.length - 1] });
  const { data, error, isFetching, refetch } = useQuery({
    queryKey: [path],
    queryFn: () => api<DrivePage>(path),
    refetchInterval: false,
  });
  return (
    <section className="card">
      <h2>Google Drive</h2>
      <p>
        Only files previously shared with this app appear here. Search matches
        the beginning of a name.
      </p>
      <form
        style={{ display: "flex", gap: 8, flexWrap: "wrap" }}
        onSubmit={(event) => {
          event.preventDefault();
          if (pages.length === 1 && name.trim() === query) void refetch();
          setPages([""]);
          setQuery(name.trim());
        }}
      >
        <input
          maxLength={150}
          aria-label="Search Drive files by name"
          placeholder="File name"
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        <button className="btn" disabled={isFetching}>
          Search Drive
        </button>
      </form>
      {isFetching && <p role="status">Checking Drive…</p>}
      {error && <p role="alert">{error.message}</p>}
      {data && !data.files.length && <p>No matching files on this page.</p>}
      {data?.files.map((file) => (
        <p key={file.id} style={{ overflowWrap: "anywhere" }}>
          <a
            style={{ color: "var(--cyan)" }}
            target="_blank"
            rel="noopener noreferrer"
            href={
              "https://drive.google.com/open?id=" + encodeURIComponent(file.id)
            }
          >
            {file.name} <ExternalLink size={14} />
          </a>
          <br />
          <small>
            {file.mimeType} · {new Date(file.modifiedTime).toLocaleString()}
          </small>
        </p>
      ))}
      {pages.length > 1 && (
        <button className="btn" onClick={() => setPages(pages.slice(0, -1))}>
          Previous
        </button>
      )}
      {data?.nextPageToken && (
        <button
          className="btn"
          onClick={() => setPages([...pages, data.nextPageToken!])}
        >
          Next
        </button>
      )}
    </section>
  );
}
