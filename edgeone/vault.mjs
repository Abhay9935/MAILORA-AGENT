// Makers environment values can be read by authorized project operators.
// Store only ciphertext there. Independent 256-bit client and scheduler
// capabilities unlock separate envelopes, never available to the public UI.
const encoder = new TextEncoder();
const bytes = (value) => Uint8Array.from(atob(value), (c) => c.charCodeAt(0));
const encode = (data) => btoa(String.fromCharCode(...data));
const aad = (origin, role) =>
  encoder.encode(JSON.stringify(["mailora-secondary", 1, origin, role]));
async function key(secret, use) {
  if (!secret || secret.length !== 44 || bytes(secret).length !== 32)
    throw Error("Invalid capability");
  return crypto.subtle.importKey("raw", bytes(secret), "AES-GCM", false, [use]);
}
export async function sealConfig(env, role) {
  const {
    ORIGIN,
    KEY,
    TURSO_DATABASE_URL,
    TURSO_AUTH_TOKEN,
    ADMIN_PASSWORD,
    TEST_ACCESS_TOKEN,
    SCHEDULE_TOKEN,
  } = env;
  if (
    !["schedule", "test"].includes(role) ||
    !/^https:\/\/[a-z0-9-]+\.edgeone\.(dev|run|app)$/.test(ORIGIN) ||
    [KEY, ADMIN_PASSWORD, TEST_ACCESS_TOKEN, SCHEDULE_TOKEN].some(
      (v) => !v || bytes(v).length !== 32,
    ) ||
    new Set([KEY, ADMIN_PASSWORD, TEST_ACCESS_TOKEN, SCHEDULE_TOKEN]).size !== 4
  )
    throw Error("Check secondary credentials");
  const config = { KEY, TURSO_DATABASE_URL, TURSO_AUTH_TOKEN };
  if (role === "test") config.ADMIN_PASSWORD = ADMIN_PASSWORD;
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const k = await key(
    role === "test" ? TEST_ACCESS_TOKEN : SCHEDULE_TOKEN,
    "encrypt",
  );
  const blob = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: aad(ORIGIN, role) },
    k,
    encoder.encode(JSON.stringify(config)),
  );
  return encode(iv) + "." + encode(new Uint8Array(blob));
}

// Makers limits individual values to 1,000 bytes. Split only the
// authenticated ASCII envelope. The key never enters provider settings.
export function splitEnvelope(name, value) {
  if (
    !["TEST_CONFIG", "SCHEDULE_CONFIG"].includes(name) ||
    !/^([A-Za-z0-9+/=]+)\.([A-Za-z0-9+/=]+)$/.test(value)
  )
    throw Error("Invalid envelope");
  if (value.length <= 1000) return { [name]: value };
  if (value.length > 1997) throw Error("Envelope too large");
  return {
    [name]: "v2:" + value.slice(0, 997),
    [name + "_TAIL"]: value.slice(997),
  };
}
export async function unlock(request, env) {
  const url = new URL(request.url);
  if (url.origin !== env.ORIGIN || env.MAILORA_SECONDARY_ENABLED !== "true")
    return null;
  const scheduler = url.pathname === "/api/internal/sync";
  const role = scheduler ? "schedule" : "test";
  const secret = scheduler
    ? request.headers.get("Authorization")?.match(/^Bearer (.+)$/)?.[1]
    : request.headers.get("X-Mailora-Test");
  const name = scheduler ? "SCHEDULE_CONFIG" : "TEST_CONFIG";
  const head = env[name];
  const tail = env[name + "_TAIL"];
  const split = head.startsWith("v2:");
  if (split && (head.length !== 1000 || !tail || tail.length > 1000))
    throw Error("Incomplete settings");
  const value = split ? head.slice(3) + tail : head;
  const [iv, blob, ...extra] = value.split(".");
  if (extra.length || !blob) throw Error("Invalid settings");
  const decoded = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: bytes(iv), additionalData: aad(url.origin, role) },
    await key(secret, "decrypt"),
    bytes(blob),
  );
  const config = JSON.parse(new TextDecoder().decode(decoded));
  return {
    ...env,
    ...config,
    ...(scheduler ? { SCHEDULE_TOKEN: secret } : { TEST_ACCESS_TOKEN: secret }),
  };
}
