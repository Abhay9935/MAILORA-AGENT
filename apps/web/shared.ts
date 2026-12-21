import { QueryClient, useQuery } from "@tanstack/react-query";
export const client = new QueryClient({
  defaultOptions: { queries: { retry: false, refetchInterval: 30000 } },
});
export async function api<T = any>(path: string, body?: unknown): Promise<T> {
  const response = await fetch(
    "/api" + path,
    body === undefined
      ? {}
      : {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        },
  );
  if (response.status === 401 && path != "/login")
    client.setQueryData(["/session"], { authenticated: false });
  const result: any = await response.json();
  if (!response.ok) throw new Error(result.error || "Request failed");
  return result;
}
export function useData<T = any>(path: string) {
  return useQuery({ queryKey: [path], queryFn: () => api<T>(path) });
}
export function refresh() {
  return client.invalidateQueries();
}
