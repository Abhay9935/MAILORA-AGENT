// All provider calls terminate inside this function. No OAuth or mail leaves the test.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Response } from "miniflare";
import { get, put, list } from "../apps/api/shared.ts";
import { runWorker } from "./qa-background-runtime.mjs";

const owner = "owner@example.org";
const grant = {
  email: owner,
  expires: 0,
  token: randomUUID(),
  connection: randomUUID(),
  refresh: randomUUID(),
  scopes: ["gmail"],
};
const access = randomUUID();
const counts = {
  refresh: 0,
  history: 0,
  download: 0,
  dispatch: 0,
  reconcile: 0,
  unexpected: 0,
};
let messageId;
async function transport(req) {
  const url = new URL(req.url);
  if (
    url.href === "https://oauth2.googleapis.com/token" &&
    req.method === "POST"
  ) {
    counts.refresh++;
    return counts.refresh === 1
      ? Response.json({ error: "invalid_grant" }, { status: 400 })
      : Response.json({ access_token: access, expires_in: 3600 });
  }
  const prefix = "/gmail/v1/users/me/";
  if (
    url.origin === "https://gmail.googleapis.com" &&
    url.pathname.startsWith(prefix) &&
    req.headers.get("Authorization") === "Bearer " + access
  ) {
    const key = url.pathname.slice(prefix.length);
    if (key === "history") {
      counts.history++;
      const message = { id: "assignment" };
      return Response.json({
        historyId: "42",
        history: [
          { messagesAdded: [{ message }, { message }], messages: [message] },
        ],
      });
    }
    if (key === "messages/assignment") {
      counts.download++;
      return Response.json({
        id: "assignment",
        threadId: "class",
        internalDate: String(Date.now()),
        labelIds: ["INBOX"],
        payload: {
          headers: [
            { name: "Subject", value: "Assignment due tomorrow" },
            { name: "From", value: "professor@example.org" },
          ],
          mimeType: "text/plain",
          body: {
            data: Buffer.from("Please submit coursework.").toString(
              "base64url",
            ),
          },
        },
      });
    }
    if (key === "messages/send" && req.method === "POST") {
      counts.dispatch++;
      const mime = Buffer.from((await req.json()).raw, "base64url").toString();
      messageId = mime.match(/^Message-ID: (\S+)/m)?.[1];
      return Response.json(
        { error: "response lost after acceptance" },
        { status: 503 },
      );
    }
    if (
      key === "messages" &&
      messageId &&
      url.searchParams.get("q") ===
        "in:sent rfc822msgid:" + messageId.slice(1, -1)
    ) {
      counts.reconcile++;
      return Response.json({ messages: [{ id: "accepted" }] });
    }
    if (key === "messages/accepted")
      return Response.json({
        labelIds: ["SENT"],
        payload: { headers: [{ name: "Message-ID", value: messageId }] },
      });
  }
  counts.unexpected++;
  return Response.json({ error: "unexpected operation" }, { status: 500 });
}

await runWorker(
  async ({ bindings, env, request, schedule, restart, start }) => {
    const delivery = "6,21,36,51 * * * *",
      engine = "3,18,33,48 * * * *";
    const send = "/api/google/send";
    const mail = {
      to: "student@example.org",
      subject: "Coursework",
      body: "Test only",
      key: randomUUID(),
    };
    await request(send, mail, 401);
    await request("/api/login", { password: bindings.ADMIN_PASSWORD });
    await put(env, "google", "grant", grant);
    await put(env, "google", "cursor", { history: "41" });
    await request("/api/google/sync", {}, 502);
    assert((await get(env, "google", "retry")).after > Date.now());
    await schedule("*/15 * * * *");
    assert.equal(counts.refresh, 1);
    await request("/api/google/sync", {});
    assert.equal(await get(env, "google", "retry"), null);
    assert.equal(await get(env, "google", "error"), null);
    assert.equal(counts.download, 1);
    await schedule(engine);
    await request("/api/google/sync", {});
    await schedule(engine);
    assert.equal(
      (await list(env, "items")).filter((t) => t.source === "assignment")
        .length,
      1,
    );
    await request("/api/settings", { paused: true });
    await request(send, mail, 409);
    assert.equal(counts.dispatch, 0);
    await request("/api/settings", { paused: false });
    await Promise.all([request(send, mail), request(send, mail)]);
    assert.equal((await request(send, mail)).state, "uncertain");
    assert.equal(counts.dispatch, 1);
    assert.match(messageId, /^<mailos\./);
    await request("/api/logout", {});
    await restart();
    await env.DB.prepare(
      "UPDATE engine_jobs SET lease=0 WHERE kind='send'",
    ).run();
    await schedule(delivery);
    await schedule(delivery);
    assert.equal(
      await env.DB.prepare(
        "SELECT state FROM engine_jobs WHERE kind='send'",
      ).first("state"),
      "sent",
    );
    assert.deepEqual(counts, {
      refresh: 2,
      history: 2,
      download: 2,
      dispatch: 1,
      reconcile: 1,
      unexpected: 0,
    });
    console.log(
      JSON.stringify({ elapsedMs: Date.now() - start, fixtureCalls: counts }),
    );
  },
  { bindings: { OWNER_EMAIL: owner }, transport },
);
