// Local model of the EdgeOne onRequest interface. The injected origin is
// Mailora's in-process test API, never an actual EdgeOne or Cloudflare service.
export default function onRequest({ request, localOrigin }) {
  const url = new URL(request.url);
  if (
    url.origin !== "https://example.invalid" ||
    !url.pathname.startsWith("/api/") ||
    typeof localOrigin !== "function"
  )
    throw new Error("Only the offline Mailora fixture is supported");
  return localOrigin(request);
}
