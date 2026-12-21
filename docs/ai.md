# MailOS Assistant

## What leaves the mailbox

The Worker searches the latest 100 locally cached message records, ignoring drafts, trash and spam. Matching is lexical, with an unread filter. The answer can cite up to five matches. This is neither full-history semantic search nor a guarantee of completeness. Source numbers follow the order of the returned sources. Check claims against those emails. Model outputs are plain, untrusted text with no tools, outbound actions or authority to change settings.

In rules mode the Worker returns excerpts without model inference. In local mode the paired computer performs generation. The Worker and encrypted D1 cache still handle the question and source data. With a paired computer offline, local requests queue for up to 24 hours. Without a pairing they return excerpts. Hybrid prefers an online local device, then eligible cloud processing, then queues for the paired device or returns excerpts. Cloud-only mode falls back to excerpts. Pausing blocks new model dispatch, though it cannot retract a prompt already delivered.

Model input includes the question, up to eight saved preferences (180 characters each), and up to five subject lines, sender addresses, dates and body excerpts (640 characters each). A heuristic blocks sensitive prompts from cloud generation, but may miss sensitive material. Keep cloud processing off for private inboxes. Never use a public or remote Ollama endpoint.

### Workers AI prerequisites

Leave AI_TERMS_VERIFIED unset by default. Before enabling inference review the [Google data policy](https://developers.google.com/workspace/workspace-api-user-data-developer-policy), [Gmail policy](https://developers.google.com/workspace/gmail/api/policy), [Workers AI data usage](https://developers.cloudflare.com/workers-ai/platform/data-usage/), [model license and availability](https://developers.cloudflare.com/workers-ai/models/llama-3.1-8b-instruct-fast/) and [pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/). Confirm that your intended use, retention and transfers are permitted, and that the account is on Free without paid overages. Official pages were unreachable from the build environment, so this review remains outstanding.

Only after review, bind Workers AI as AI and set the Worker variable AI_TERMS_VERIFIED to yes. Enable cloudAI in Settings and explicitly consent on each request. The Worker reserves a maximum of 20 attempts per UTC day across this installation, with a maximum 512 generated tokens per attempt. Failed attempts count. This application limit is not a guarantee of account-wide free capacity. No automatic plan changes or payments are performed.

## Pair a local computer

Install Python 3.10+ and [Ollama](https://ollama.com/download). Configure Ollama with OLLAMA_NO_CLOUD=1 in its server environment, keep its default loopback binding and restart it. On macOS with the desktop app, run `launchctl setenv OLLAMA_NO_CLOUD 1`, then quit and reopen Ollama. Ensure this setting is applied again after login. Use a trusted physical device with disk encryption.

```sh
./local-companion/install.sh
python3 ~/.mailos/mailos.py --pair https://your-worker.workers.dev
python3 ~/.mailos/mailos.py
```

Generate a pairing code in MailOS immediately before pairing. Paste the code into the hidden terminal prompt only. Codes expire after five minutes, work once, and replace any existing device on successful pairing. The device receives any pending requests, so clear assistant history before replacing a device. For development only, use the loopback Worker origin. To use another installed local model supply MODEL to the installer and the same explicit model tag via --model during pairing.

The companion uses Python's standard library and stores its bearer credential in SQLite at ~/.mailos/device.db, protected by file permissions. It never opens a listening socket. Revoke through the app before removing that directory. Revocation prevents further access and removes pending jobs. A computer already processing a request may still see that input.

### macOS automatic startup

Enable Ollama at login and create a LaunchAgent after pairing.

```sh
mkdir -p "$HOME/Library/LaunchAgents"
python3 - <<'PY'
import pathlib, plistlib, sys
home = pathlib.Path.home()
path = home/'Library/LaunchAgents/app.mailos.companion.plist'
with path.open('xb') as f:
    plistlib.dump(dict(Label='app.mailos.companion', RunAtLoad=True,
                       KeepAlive=True, ThrottleInterval=30,
                       ProgramArguments=[sys.executable, str(home/'.mailos/mailos.py')]), f)
PY
launchctl bootstrap "gui/$(id -u)" "$HOME/Library/LaunchAgents/app.mailos.companion.plist"
```

Run only one process. Stop with `launchctl bootout "gui/$(id -u)/app.mailos.companion"` and remove the plist to disable future startup.

## API and retention

Owner requests use the application session and same-origin protection.

- GET /api/ai reports presence, configured cloud eligibility, daily reservations and latest 20 jobs from the last 24 hours.
- POST /api/ai/ask takes question, mode (rules, cloud, hybrid, local), and optional boolean consent. Returns a job with state, sources and answer when available. Query GET /api/ai for updates.
- POST /api/ai/clear deletes all requests and responses. POST /api/ai/pair issues a code. POST /api/ai/revoke removes pairing and queued or running jobs.
- POST /api/companion/pair consumes a code and returns a bearer credential. POST /api/companion/claim uses that bearer to heartbeat and lease a request. POST /api/companion/result takes id, lease and a nonempty answer of up to 6000 characters with the same authentication.

D1 ai_device stores only hashes, expiry and heartbeat. ai_budget stores daily counts. ai_job holds encrypted questions, sources, pending prompts and answers alongside clear scheduling metadata. Jobs expire after 24 hours and are removed by scheduled cleanup or the next question. A three-minute lease permits recovery after disconnect. After three unsuccessful attempts, cleanup marks the request failed. The companion polls every 30 seconds idle, backs off after errors and only reports presence if its local model is listed. A heartbeat older than 90 seconds appears offline even during long generations.

## Verification

```sh
npx vitest run tests/ai.test.ts
python3 -m venv /tmp/ai-venv
/tmp/ai-venv/bin/pip install pytest
/tmp/ai-venv/bin/python -m pytest -q local-companion
```

Tests use SQLite and mocked provider responses. Live inference, macOS login, and provider compliance need separate verification. The paired service supports chat generation, semantic search and opt-in document processing. Document analysis also runs as a separate offline command. Whisper, streaming and general-purpose workflow execution are outside this implementation.

## Preferences and voice

AI Memory lets you search, edit, delete and export the latest 100 saved preferences. Editing or deleting clears prior assistant history and pending jobs. Exports contain plain text. Protect downloaded files. Dictation appears only when the browser exposes on-device recognition. No remote speech fallback is enabled. Read-aloud uses a locally marked system voice matching the browser language. Both features require browser and operating-system support and have not been tested with physical audio hardware.

## Offline document analysis

Manually download a trusted attachment. Use the CLI from the repository or run the installed copy at ~/.mailos/document.py. It does not require pairing or an AI model. No document data is submitted to the Worker or an AI provider. Output goes to your terminal as JSON, so avoid shared terminals, session recordings and CI logs.

On macOS, install Poppler and Tesseract with `brew install poppler tesseract`. Debian or Ubuntu users can install `sudo apt install poppler-utils tesseract-ocr tesseract-ocr-eng`. UTF-8 TXT, Markdown, CSV and standard DOCX paragraphs use Python 3.10+ alone. The CLI supports macOS and Linux.

```sh
python3 local-companion/document.py ~/Downloads/assignment.pdf --search rubric
python3 local-companion/document.py ~/Downloads/scanned.pdf --ocr
python3 local-companion/document.py ~/Downloads/receipt.png --search Total
python3 local-companion/document.py ~/Downloads/instructions.docx
```

The report ranks up to three sentences by term frequency. It lists potential deadlines, assignment requirements, billing lines and optional literal search matches. Check dates and amounts against the original before creating a task. The offline CLI does not interpret or execute document instructions, follow relationships, extract ZIP files to disk or run macros. It uses local Poppler for PDF text and Tesseract for English PNG/JPEG OCR. An image-only PDF automatically takes the OCR path. Use --ocr for mixed PDFs with incomplete text layers.

Input is limited to 8 MiB, DOCX document XML to 2 MB, text analysis to 200,000 characters, PDF extraction to 20 pages and PDF OCR to the first three pages. Results may be incomplete, particularly for complex layouts or damaged scans. Native tools receive bytes on stdin with a private temporary directory, reduced environment, time and output limits and a Linux address-space limit. This is not a full OS sandbox. Keep parsers updated and do not process suspicious files on a trusted computer. No Windows support for this CLI.

The document tests exercise actual PDF text extraction and rasterized OCR of a generated PDF, DOCX reading, literal search, deadline and billing extraction, plus rejection of a mislabeled image and unsafe XML. Native tests skip when prerequisite commands are missing.

### Sender profiles and feedback

Global guidance applies across queries. When a search returns one source, the assistant prioritizes guidance for its exact sender address. A sender string is unverified and conveys no authority. Each answer offers Teach a preference to record only owner-entered text after confirmation, along with the originating job ID. Direct edits preserve this provenance. Up to 100 entries are allowed. Set a UTC end date to expire an entry. Editing, deleting or expiring any entry clears all assistant jobs to remove old preferences. Scheduled cleanup checks expiry along with the next memory read or question. Edits from the web form include the version shown when editing began. A stale edit is rejected and requires review after a refresh. Conflicting guidance is resolved manually, never by changing permissions automatically.

### Local semantic retrieval

Update the companion, run `ollama pull nomic-embed-text:latest` alongside the configured chat model, then choose Local semantic search. This queues the question and up to 24 recent subject and body snippets for the paired computer. The device sends only ranked positions back after cosine comparison. Embeddings are computed on demand and stay in memory. The Worker validates distinct in-range positions and renders the top five source excerpts without generated claims. Searches may return weak matches. If the model is missing, requests stay queued until installation or expiration. Tests mock the embedding API and check numeric ranking and authorization separately.

### Reviewing a suggested reply

Choose Draft reply beside an assistant source. This restricts context to that message and relevant preferences. Choose the acknowledgment template for deterministic processing or an eligible inference provider. The assistant refuses mismatched Reply-To addresses and sent, draft, spam and trashed messages. Sender identity remains unverified. Compare the reply against the original, edit the body and explicitly confirm saving it to Gmail drafts. This flow cannot send email. Unsaved edits are not persisted. Reopening the page and saving again may create another Gmail draft.

### Sending a trusted attachment to your computer

Install the updated companion and document tools above. Stop other copies, then run `python3 ~/.mailos/mailos.py --documents` while Ollama and the configured chat model are available. The usual LaunchAgent leaves document processing off. Only enable it if you trust your MailOS deployment and the files you select. Only companions advertising document support can claim document jobs. Without the flag, these requests remain queued until expiration. Use the offline CLI instead for untrusted deployment environments.

In AI Assistant choose Analyze a trusted attachment locally. Pick a supported cached Gmail attachment up to 256 KiB. Confirm transfer only for files whose provenance you trust. The browser downloads the file through the Worker and posts it to /api/ai/document with its source IDs and optional search term. The Worker verifies metadata, supported suffix and byte count, not file identity or authenticity. The encrypted queue stores bytes until completion, clearance or expiration. No file or extracted text is sent to a model. A paired companion processes a temporary file and returns up to 2,950 characters of findings. Review the report against the linked source. Create task from this report lets you explicitly transfer an edited title, details and an optional local-time deadline to the task list. Saved tasks persist independently of assistant history.
