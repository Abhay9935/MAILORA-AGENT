"""Single-user, outbound-only MailOS companion. Python 3.10+."""
import argparse
import getpass
import json
import os
from pathlib import Path
import re
import sqlite3
import time
from urllib.parse import urlsplit
import urllib.request

HOME = Path.home() / ".mailos"
OLLAMA = "http://127.0.0.1:11434/api/"


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


# Local model traffic must never pass through a network proxy.
client = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect())


def request(url, data=None, token=None, timeout=12):
    headers = {"Content-Type": "application/json"}
    if token:
        headers["Authorization"] = "Bearer " + token
    body = None if data is None else json.dumps(data).encode()
    req = urllib.request.Request(url, body, headers)
    with client.open(req, timeout=timeout) as response:
        return json.loads(response.read(1024 * 1024))


def origin(value):
    u = urlsplit(value)
    if not u.hostname or u.username is not None or u.path.strip("/") or u.query or u.fragment:
        raise ValueError("Enter the Worker origin only")
    if u.scheme != "https" and not (u.scheme == "http" and u.hostname in ("localhost", "127.0.0.1")):
        raise ValueError("HTTPS required")
    return u.scheme + "://" + u.netloc


def infer(model, messages):
    result = request(OLLAMA + "chat", {
        "model": model, "messages": messages, "stream": False,
        "options": {"temperature": 0.2, "num_predict": 512, "num_ctx": 8192},
    }, timeout=120)
    answer = result["message"]["content"]
    if not isinstance(answer, str) or not 0 < len(answer.strip()) <= 6000:
        raise ValueError("No usable response")
    return answer


def poll(url, token, model):
    models = request(OLLAMA + "tags")["models"]
    if model not in {item["name"] for item in models}:
        raise ValueError("Missing local model")
    job = request(url + "/api/companion/claim", {}, token)
    if job.get("id"):
        answer = infer(model, job["messages"])
        request(url + "/api/companion/result", {
            "id": job["id"], "lease": job["lease"], "answer": answer,
        }, token)
        return 2
    return 30


def main():
    os.umask(0o077)
    HOME.mkdir(mode=0o700, exist_ok=True)
    parser = argparse.ArgumentParser()
    parser.add_argument("--pair", metavar="ORIGIN")
    parser.add_argument("--model", default="llama3.2:3b")
    args = parser.parse_args()
    db = sqlite3.connect(HOME / "device.db")
    db.execute("CREATE TABLE IF NOT EXISTS device (url TEXT, token TEXT, model TEXT)")
    if args.pair:
        url = origin(args.pair)
        if not re.fullmatch(r"[a-zA-Z0-9_.:/-]+", args.model) or "cloud" in args.model.lower():
            parser.error("Specify a local Ollama model with an explicit tag")
        code = getpass.getpass("One-time code: ").strip()
        token = request(url + "/api/companion/pair", {"code": code})["token"]
        with db:
            db.execute("DELETE FROM device")
            db.execute("INSERT INTO device VALUES (?,?,?)", (url, token, args.model))
        print("Paired. Run mailos.py without arguments to serve jobs.")
        return
    device = db.execute("SELECT * FROM device").fetchone()
    if not device:
        parser.error("Pair with --pair first")
    delay = 5
    while True:
        try:
            wait = poll(*device)
            delay = 5
        except (OSError, ValueError, KeyError, TypeError):
            print("Companion unavailable. Check pairing, network and local model.", flush=True)
            wait = delay
            delay = min(300, delay * 2)
        time.sleep(wait)


if __name__ == "__main__":
    main()
