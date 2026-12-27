// REVIEW ONLY. No route imports this module. Run at the primary sign-in
// boundary after Google verification, never on ordinary workspace API calls.
export const registrySQL = `CREATE TABLE secondary_owners (
  subject_key TEXT PRIMARY KEY, owner TEXT NOT NULL CHECK(owner IN ('primary','secondary'))
)`;
const hex = (data) =>
  Array.from(new Uint8Array(data), (b) => b.toString(16).padStart(2, "0")).join(
    "",
  );
const utf8 = new TextEncoder();
const hash = async (value) =>
  hex(await crypto.subtle.digest("SHA-256", utf8.encode(value)));

export async function resolveOwner(
  db,
  verified,
  secret,
  { assignNew = false, rollback = false } = {},
) {
  if (
    !verified?.sub ||
    verified.email_verified !== true ||
    !verified.email ||
    !secret ||
    secret.length < 32
  )
    throw Error("Verified identity and routing key required");
  const key = await crypto.subtle.importKey(
    "raw",
    utf8.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const digest = await crypto.subtle.sign(
    "HMAC",
    key,
    utf8.encode("mailora-owner-v1/" + verified.sub),
  );
  const id = hex(digest);
  const subject = await hash(verified.sub);
  const address = await hash(verified.email.toLowerCase());
  const target =
    assignNew && !rollback && new Uint8Array(digest)[0] & 1
      ? "secondary"
      : "primary";
  // An invitation, disabled member or previously signed-in user stays home.
  // One atomic insert for concurrent first visits. Do not reassign on retries.
  const [_, row] = await db.batch([
    db
      .prepare(
        `INSERT OR IGNORE INTO secondary_owners
      SELECT ?,CASE WHEN EXISTS(
        SELECT 1 FROM workspaces WHERE subject_hash=? OR address_hash=?
      ) THEN 'primary' ELSE ? END`,
      )
      .bind(id, subject, address, target),
    db
      .prepare(
        `SELECT owner,EXISTS(
      SELECT 1 FROM workspaces WHERE subject_hash=? OR address_hash=?
    ) AS local FROM secondary_owners WHERE subject_key=?`,
      )
      .bind(subject, address, id),
  ]);
  const home = row.results[0];
  if (
    !home ||
    (home.owner === "secondary" && home.local) ||
    !["primary", "secondary"].includes(home.owner)
  )
    throw Error("Unresolved workspace ownership");
  if (home.owner === "secondary" && rollback) throw Error("Secondary paused");
  return home.owner;
}

// Top-level navigation only. No session, query, identity, or return path.
// Reauthenticate at destination and verify ownership before issuing a session.
export function destination(owner, secondaryOrigin, available) {
  if (!available || !["primary", "secondary"].includes(owner))
    throw Error("Workspace unavailable");
  if (owner === "primary") return "https://mailora-agent.pages.dev/";
  if (secondaryOrigin !== "https://mailora-secondary.edgeone.dev")
    throw Error("Review the assigned project origin");
  return secondaryOrigin + "/";
}
