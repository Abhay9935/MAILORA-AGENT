import { gcm } from "@noble/ciphers/aes";
import { pbkdf2Async } from "@noble/hashes/pbkdf2";
import { sha256 } from "@noble/hashes/sha256";
import { toByteArray } from "base64-js";

export async function readCopy(raw, password) {
  if (!raw || raw.length > 2000000 || !password) throw Error();
  const { salt, iv, cipher } = JSON.parse(raw);
  const bytes = (a, n) =>
    Array.isArray(a) &&
    a.length === n &&
    a.every((i) => Number.isInteger(i) && i >= 0 && i <= 255);
  if (!bytes(salt, 16) || !bytes(iv, 12) || typeof cipher !== "string")
    throw Error();
  const key = await pbkdf2Async(sha256, password, Uint8Array.from(salt), {
    c: 600000,
    dkLen: 32,
    asyncTick: 12,
  });
  try {
    const plain = gcm(key, Uint8Array.from(iv)).decrypt(toByteArray(cipher));
    const mail = JSON.parse(new TextDecoder().decode(plain));
    if (
      !Array.isArray(mail) ||
      mail.length > 30 ||
      !mail.every(
        (m) =>
          Number.isFinite(m?.date) &&
          [m.from, m.subject, m.body].every((v) => typeof v === "string"),
      )
    )
      throw Error();
    return mail;
  } finally {
    key.fill(0);
  }
}
