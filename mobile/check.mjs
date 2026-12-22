import assert from "node:assert/strict";
import { readCopy } from "./unlock.js";
const enc = new TextEncoder(),
  pass = "synthetic passphrase";
const mail = [{ date: 1, subject: "sample", from: "Test", body: "Hello नमस्ते" }];
const salt = crypto.getRandomValues(new Uint8Array(16)),
  iv = crypto.getRandomValues(new Uint8Array(12));
const key = await crypto.subtle.importKey(
  "raw",
  enc.encode(pass),
  "PBKDF2",
  false,
  ["deriveKey"],
);
const aes = await crypto.subtle.deriveKey(
  { name: "PBKDF2", hash: "SHA-256", iterations: 600000, salt },
  key,
  { name: "AES-GCM", length: 256 },
  false,
  ["encrypt"],
);
const bytes = await crypto.subtle.encrypt(
  { name: "AES-GCM", iv },
  aes,
  enc.encode(JSON.stringify(mail)),
);
const raw = JSON.stringify({
  salt: [...salt],
  iv: [...iv],
  cipher: Buffer.from(bytes).toString("base64"),
});
assert.deepEqual(await readCopy(raw, pass), mail);
await assert.rejects(readCopy(raw, "incorrect"));
console.log("Web Crypto snapshot opened, incorrect passphrase rejected.");
import { inbox, webMessage } from "./inbox.js";
const saved = [
  mail[0],
  { ...mail[0], date: 2, unread: true, fileCount: 2 },
  { ...mail[0], date: 3, starred: true },
];
assert.equal(inbox(saved, "HELLO", "Unread", false)[0].date, 2);
assert.equal(inbox(saved, "", "Starred", false).length, 1);
assert.equal(inbox(saved, "", "Files", false).length, 1);
assert.equal(inbox(saved, "", "All", true)[0].date, 1);
assert.equal(webMessage("https://example.org"), null);
assert.match(webMessage("a123"), /message=a123$/);
console.log("Saved inbox filters and message links passed.");
import { requests } from "./inbox.js";
assert.deepEqual(
  requests(
    "Please call.\n> Please ignore.\nOn Tuesday Sam wrote:\nPlease pay.",
  ),
  ["Please call."],
);
assert.equal(
  inbox(
    [{ body: "Could you confirm?" }, { body: "Thank you." }],
    "",
    "Requests",
    false,
  ).length,
  1,
);
console.log("Local request highlights passed.");
