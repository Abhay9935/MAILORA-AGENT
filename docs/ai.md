# Mailora Assistant

Personal workspaces can use a supported browser’s on-device model for questions, summaries and suggested replies. Without that model the UI labels excerpts, highlights and reply templates. Review suggested text before sending. Cloud AI stays off in the test deployment.

In AI Assistant, leave the filter empty to search the 100 most recent cached messages. Enter a Gmail filter such as `subject:report before:2025/01/01` to search older mail. Only the filter is sent to Gmail. Mailora caches the first ten results, excludes drafts, spam and trash from evidence, then selects up to five sources. A draft request uses one source. This search does not move the sync cursor. The assistant receives only excerpts, so check the original before acting.

Without a browser model, try “Show deadlines” and “What needs my attention?”. Try “Show starred deadlines” to focus on starred messages. English keywords and date patterns rank likely dates and requests. The rules skip common quoted reply lines. Check the original message for missed context. The fallback quotes selected lines and creates editable templates. It can miss dates or select irrelevant text.

The paired companion and cloud modes below describe the admin workspace.

## Reply style and attachment review

Open AI Memory → My reply style. Enter a greeting, closing and name, or choose Suggest from sent mail. Style suggestions use up to 20 sent messages from the 100 most recently cached messages. At least three samples are needed. Only repeated phrases from a fixed list are suggested. Review the settings, then save. Reply suggestions in Smart Inbox and the on-device assistant apply these preferences, including when templates are used.

In Smart Inbox, click Preview on a supported attachment up to 3 MiB. PNG, JPEG and WebP have image previews. PDF text, UTF-8 plain text, Markdown, CSV, TSV and JSON support summaries. Preview reads up to 15 PDF pages and 30,000 characters. Browser AI uses the first 6,000 characters. Scans require OCR elsewhere.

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

Tests use SQLite and mocked provider responses. Live inference, macOS login, and provider compliance need separate verification. The paired service supports chat generation only. Document analysis is a separate offline command. Embeddings, Whisper, streaming and general-purpose workflow execution are outside this implementation.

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

The report ranks up to three sentences by term frequency. It lists potential deadlines, assignment requirements, billing lines and optional literal search matches. Check dates and amounts against the original before manually creating a task. The tool does not interpret or execute document instructions, follow relationships, extract ZIP files to disk or run macros. It uses local Poppler for PDF text and Tesseract for English PNG/JPEG OCR. An image-only PDF automatically takes the OCR path. Use --ocr for mixed PDFs with incomplete text layers.

Input is limited to 8 MiB, DOCX document XML to 2 MB, text analysis to 200,000 characters, PDF extraction to 20 pages and PDF OCR to the first three pages. Results may be incomplete, particularly for complex layouts or damaged scans. Native tools receive bytes on stdin with a private temporary directory, reduced environment, time and output limits and a Linux address-space limit. This is not a full OS sandbox. Keep parsers updated and do not process suspicious files on a trusted computer. No Windows support for this CLI.

The document tests exercise actual PDF text extraction and rasterized OCR of a generated PDF, DOCX reading, literal search, deadline and billing extraction, plus rejection of a mislabeled image and unsafe XML. Native tests skip when prerequisite commands are missing.
