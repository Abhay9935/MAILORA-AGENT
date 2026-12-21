export type Draft = {
  id: string;
  revision: string;
  to: string;
  subject: string;
  body: string;
};
export type Vault = {
  drafts: Draft[];
  pending: { draft: Draft; base: string | null }[];
  synced: number;
  workspace: string;
};
export const storageKey = "mailos.drafts.v1";
const encode = (bytes: Uint8Array) => {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 8192)
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(binary);
};
const decode = (str: string) =>
  Uint8Array.from(atob(str), (c) => c.charCodeAt(0));
const utf8 = new TextEncoder();
const aad = utf8.encode(storageKey);
async function derive(password: string, salt: string) {
  const source = await crypto.subtle.importKey(
    "raw",
    utf8.encode(password),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", iterations: 600000, salt: decode(salt) },
    source,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}
export async function unlockVault(
  password: string,
  encrypted: string | null,
  workspace?: string,
) {
  const { salt, iv, data } = encrypted
    ? JSON.parse(encrypted)
    : { salt: encode(crypto.getRandomValues(new Uint8Array(16))) };
  const key = await derive(password, salt);
  if (!encrypted && !workspace) throw Error("Missing workspace");
  const state: Vault = encrypted
    ? JSON.parse(
        new TextDecoder().decode(
          await crypto.subtle.decrypt(
            { name: "AES-GCM", additionalData: aad, iv: decode(iv) },
            key,
            decode(data),
          ),
        ),
      )
    : { drafts: [], pending: [], synced: 0, workspace };
  async function persist(next: Vault) {
    const nonce = crypto.getRandomValues(new Uint8Array(12));
    const ciphertext = await crypto.subtle.encrypt(
      { name: "AES-GCM", additionalData: aad, iv: nonce },
      key,
      utf8.encode(JSON.stringify(next)),
    );
    const serialized = JSON.stringify({
      salt,
      iv: encode(nonce),
      data: encode(new Uint8Array(ciphertext)),
    });
    const write = () => {
      if (localStorage.getItem(storageKey) !== encrypted)
        throw Error(
          "Drafts changed in another tab. Copy unsaved text and reopen the drafts.",
        );
      localStorage.setItem(storageKey, serialized);
      encrypted = serialized;
    };
    if (navigator.locks) await navigator.locks.request(storageKey, write);
    else write();
  }
  if (!encrypted) await persist(state);
  return { state, persist };
}

// Preserve each unconfirmed revision. If a response was lost after the Worker
// saved it, the retry must replay that exact revision before the next edit.
export function enqueue(state: Vault, draft: Draft): Vault {
  const previous = state.drafts.find((item) => item.id === draft.id);
  return {
    ...state,
    drafts: [draft, ...state.drafts.filter((item) => item.id !== draft.id)],
    pending: [...state.pending, { draft, base: previous?.revision ?? null }],
  };
}
