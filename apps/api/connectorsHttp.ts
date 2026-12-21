// Only provider-specific functions construct endpoints. Never follow server-provided URLs.
export type Evidence = { title: string; text: string; source?: string };
export type Failure =
  | "Reauthorization required"
  | "Permission missing"
  | "Unavailable under current plan"
  | "Rate limited"
  | "Resource unavailable"
  | "Provider unavailable";
export class ProviderError extends Error {
  constructor(
    readonly state: Failure,
    readonly wait = 0,
  ) {
    super(state);
  }
}
export function deny(state: Failure): never {
  throw new ProviderError(state);
}

export interface Adapter {
  token: RegExp;
  target: RegExp;
  read(token: string, target: string): Promise<Evidence[]>;
}

export async function request(
  url: string,
  headers: Record<string, string> = {},
) {
  const response = await fetch(url, {
    method: "GET",
    headers,
    redirect: "error",
    signal: AbortSignal.timeout(8000),
  });
  if (
    response.status === 429 ||
    (response.status === 403 &&
      response.headers.get("x-ratelimit-remaining") === "0")
  ) {
    const expiry =
      Number(response.headers.get("x-ratelimit-reset")) - Date.now() / 1000;
    const wait = Number(response.headers.get("retry-after")) || expiry;
    throw new ProviderError(
      "Rate limited",
      Math.min(86400, Math.max(60, Math.ceil(wait) || 60)),
    );
  }
  if (response.status === 401) deny("Reauthorization required");
  if (response.status === 402) deny("Unavailable under current plan");
  if (response.status === 403) deny("Permission missing");
  if ([400, 404].includes(response.status)) deny("Resource unavailable");
  if (!response.ok || !response.body) deny("Provider unavailable");
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let size = 0,
    text = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if ((size += value.byteLength) > 1024 * 1024) {
      await reader.cancel();
      deny("Provider unavailable");
    }
    text += decoder.decode(value, { stream: true });
  }
  return JSON.parse(text + decoder.decode()) as unknown;
}

export const bearer = (token: string) => ({ Authorization: "Bearer " + token });
