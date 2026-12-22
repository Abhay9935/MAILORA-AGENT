import { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { categories, classify } from "../../docCategories";
import { api, client } from "../shared";
async function hash(s: string) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Array.from(new Uint8Array(b), (n) =>
    n.toString(16).padStart(2, "0"),
  ).join("");
}
export function Category({
  message,
  file,
}: {
  message: string;
  file: { id: string; name: string };
}) {
  const [[path, key], setPath] = useState(["", ""]);
  useEffect(() => {
    let live = true;
    Promise.all([hash(message), hash(file.id)]).then(([m, f]) => {
      if (live) setPath(["/file-category/" + m, f]);
    });
    return () => {
      live = false;
    };
  }, [message, file.id]);
  const q = useQuery({
    queryKey: [path],
    enabled: !!path,
    queryFn: () => api<Record<string, string>>(path),
    refetchInterval: false,
    staleTime: 60000,
  });
  const save = useMutation({
    scope: { id: path },
    mutationFn: (value: string) => api(path, { value, file: key }),
    onSuccess: (result) => client.setQueryData([path], result),
  });
  return (
    <label className="text-sm">
      Category{" "}
      <select
        aria-label={"Category for " + file.name}
        disabled={!q.data || save.isPending}
        value={q.data?.[key] || ""}
        onChange={(e) => save.mutate(e.target.value)}
      >
        <option value="">Auto · {classify(file.name)}</option>
        {categories.map((v) => (
          <option key={v}>{v}</option>
        ))}
      </select>
      {(save.error || q.error) && (
        <small role="alert">Category unavailable. Refresh and retry.</small>
      )}
    </label>
  );
}
