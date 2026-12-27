const headers = {
  "Cache-Control": "private, no-store",
  "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "no-referrer",
  "Strict-Transport-Security": "max-age=31536000",
  "Cross-Origin-Resource-Policy": "same-origin",
};
export function secure(response) {
  // A provider may expose an empty stream even for a no-content response.
  const body = [204, 205, 304].includes(response.status) ? null : response.body;
  const result = new Response(body, {
    status: response.status,
    headers: new Headers(response.headers),
  });
  for (const [name, value] of Object.entries(headers))
    result.headers.set(name, value);
  return result;
}

export const refuse = (status) => new Response(null, { status, headers });
