export const slot = "mailora.offline.v1";
export type Letter = {
  id?: string;
  attachments?: unknown[];
  date: number;
  subject: string;
  body: string;
  from: string;
  labels: string[];
};
const enc = new TextEncoder();
export function eraseOffline() {
  try {
    localStorage.removeItem(slot);
    localStorage.removeItem(slot + ".write");
  } catch {
    /* storage blocked */
  }
}
async function derive(pass: string, salt: Uint8Array<ArrayBuffer>) {
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(pass),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", iterations: 600000, salt },
    key,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}
export async function saveOffline(
  mail: Letter[],
  pass: string,
  download = false,
) {
  if (pass.length < 14 || !navigator.serviceWorker?.controller) throw Error();
  const id = crypto.randomUUID();
  localStorage.setItem(slot + ".write", id);
  const salt = crypto.getRandomValues(new Uint8Array(16)),
    iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await derive(pass, salt);
  const messages = mail
    .filter(
      (m) =>
        m.labels.includes("INBOX") &&
        !m.labels.some((l) => ["TRASH", "DRAFT", "SPAM"].includes(l)),
    )
    .slice(0, 30)
    .map((m) => ({
      ...(download
        ? {
            id: m.id,
            unread: m.labels.includes("UNREAD"),
            starred: m.labels.includes("STARRED"),
            fileCount: m.attachments?.length || 0,
          }
        : {}),
      subject: m.subject.slice(0, 300),
      from: m.from.slice(0, 300),
      date: m.date,
      body: m.body.slice(0, 5000),
    }));
  if (!messages.length) throw Error();
  const bytes = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: "AES-GCM", iv },
      key,
      enc.encode(JSON.stringify(messages)),
    ),
  );
  let raw = "";
  for (let i = 0; i < bytes.length; i += 8192)
    raw += String.fromCharCode(...bytes.subarray(i, i + 8192));
  const cache = await caches.open("mailora-reader-v1");
  await cache.addAll(["/reader.js", "/reader"]);
  if (localStorage.getItem(slot + ".write") !== id) throw Error();
  const saved = JSON.stringify({
    salt: [...salt],
    iv: [...iv],
    cipher: btoa(raw),
  });
  localStorage.setItem(slot, saved);
  if (download) {
    const href = URL.createObjectURL(
      new Blob([saved], { type: "application/json" }),
    );
    const link = document.createElement("a");
    link.href = href;
    link.download = "mailora-encrypted.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(href), 10000);
  }
  return messages.length;
}
export async function unlock(pass: string, raw: string): Promise<Letter[]> {
  const { salt, iv, cipher } = JSON.parse(raw);
  const key = await derive(pass, new Uint8Array(salt));
  const data = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: new Uint8Array(iv) },
    key,
    Uint8Array.from(atob(cipher), (c) => c.charCodeAt(0)),
  );
  if (localStorage.getItem(slot) !== raw) throw Error();
  return JSON.parse(new TextDecoder().decode(data));
}
