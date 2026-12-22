// Exercise the actual Python poller and Worker across HTTP. Only Ollama is
// replaced by a local protocol fixture. No mailbox or model downloads required.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { createServer } from "node:http";
import { once } from "node:events";
import { put } from "../apps/api/shared.ts";
import { runWorker } from "./qa-background-runtime.mjs";

const python = existsSync(".venv/bin/python") ? ".venv/bin/python" : "python";
const poller = `
import json, sys, urllib.error
sys.path.insert(0,"local-companion")
import mailos
url = mailos.origin(sys.argv[1])
mailos.OLLAMA = url + "/fixture/"
token = mailos.request(url + "/api/companion/pair", {"code": input()})["token"]
print("paired", flush=True)
for command in sys.stdin:
    try:
        delay = mailos.poll(url,token,"qa:local",documents=True)
        result = "completed" if delay == 2 else "idle"
    except urllib.error.HTTPError as err:
        result = "http-" + str(err.code)
    except ValueError as err:
        if str(err) != "Missing local model": raise
        result = "unavailable"
    print(result, flush=True)
`;

await runWorker(async ({ bindings, env, request, dispatchFetch, restart }) => {
  await request("/api/login", { password: bindings.ADMIN_PASSWORD });
  const { code } = await request("/api/ai/pair", {});
  let available = false,
    calls = 0;
  const errors = [];
  const server = createServer(async (req, res) => {
    try {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const body = Buffer.concat(chunks);
      if (req.url.startsWith("/fixture/")) {
        assert.equal(req.headers.authorization, undefined);
        if (req.url === "/fixture/tags") {
          res.end(
            JSON.stringify({ models: available ? [{ name: "qa:local" }] : [] }),
          );
          return;
        }
        assert.equal(req.url, "/fixture/chat");
        const input = JSON.parse(body);
        assert.equal(input.model, "qa:local");
        assert.equal(input.stream, false);
        assert.match(input.messages.at(-1).content, /observatory proposal/);
        calls++;
        res.end(
          JSON.stringify({ message: { content: "Controlled response [1]" } }),
        );
        return;
      }
      assert.match(req.url, /^\/api\/companion\/(pair|claim|result)$/);
      const headers = { "Content-Type": "application/json" };
      if (req.headers.authorization)
        headers.Authorization = req.headers.authorization;
      const response = await dispatchFetch(req.url, {
        method: "POST",
        body,
        headers,
      });
      res.writeHead(response.status, { "Content-Type": "application/json" });
      res.end(await response.text());
    } catch (error) {
      errors.push(error);
      res.writeHead(500).end();
    }
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  const child = spawn(
    python,
    ["-c", poller, "http://127.0.0.1:" + server.address().port],
    {
      stdio: ["pipe", "pipe", "inherit"],
      timeout: 90000,
    },
  );
  const lines = child.stdout[Symbol.asyncIterator]();
  async function step(expected, line = "poll") {
    child.stdin.write(line + "\n");
    const result = await lines.next();
    if (errors.length) throw errors[0];
    assert.equal(result.value?.toString().trim(), expected);
  }
  try {
    await step("paired", code);
    const doc = Buffer.from(
      "Please submit the observatory proposal. Due 2027-05-12.",
    );
    await put(env, "messages", "proposal", {
      id: "proposal",
      date: Date.now(),
      subject: "Observatory",
      from: "teacher@example.invalid",
      body: "Please review the observatory proposal",
      labels: ["INBOX"],
      attachments: [{ id: "f", name: "brief.txt", size: doc.length }],
    });
    const queued = await request("/api/ai/ask", {
      question: "observatory",
      mode: "local",
    });
    assert.equal(queued.state, "queued");
    await step("unavailable");
    assert.equal((await request("/api/ai")).jobs[0].state, "queued");
    available = true;
    await request("/api/settings", { paused: true });
    await step("idle");
    await request("/api/settings", { paused: false });
    await restart();
    await step("completed");
    const result = await request("/api/ai");
    assert.equal(result.online, true);
    assert.equal(result.jobs[0].answer, "Controlled response [1]");
    assert.equal(result.jobs[0].state, "local");
    const job = await request("/api/ai/document", {
      id: "proposal",
      attachment: "f",
      content: doc.toString("base64"),
      confirmed: true,
      search: "proposal",
    });
    await step("completed");
    const status = await request("/api/ai");
    assert.match(
      status.jobs.find((j) => j.id === job.id).answer,
      /Deadlines\nDue 2027-05-12/,
    );
    assert(!JSON.stringify(status).includes(doc.toString("base64")));
    await step("idle");
    assert.equal(calls, 1);
    await request("/api/ai/revoke", {});
    await step("http-403");
    console.log(
      "Python companion passed pairing, model absence, pause, restart, local result, document extraction, idle and revocation.",
    );
  } finally {
    child.stdin.end();
    child.kill();
    server.close();
  }
});
