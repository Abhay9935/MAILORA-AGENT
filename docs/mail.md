# Mail controls

Compose a message with **C**. Authorize Google Contacts in Integrations for address suggestions. Expand Signature to edit, save, insert or remove a plain text signature. Insertion is explicit and becomes part of the editable message. An empty saved signature removes it. Gmail keeps autosaved drafts separately after sending.

Set a delay in whole minutes or pick a date and time using the device clock. Zero minutes requests immediate delivery. A specific date overrides the delay. The Cloudflare cron checks every 15 minutes. Pauses, budget limits, outages or backlog can delay processing. Use the confirmation link or Smart Inbox → Outbox to cancel queued deliveries before processing begins. Verify ambiguous outcomes in Gmail Sent before recreating a message.

Open a single inbox message and choose **Snooze in MailOS**. MailOS hides it from the recent Inbox for one hour, day or week. Snoozed lists active messages still in the recent cache. Use Unsnooze to restore visibility early. Gmail labels, search results, other folders and background agents remain unchanged. Expired snoozes automatically stop filtering on refresh. They cannot guarantee an older message remains in the recent cache.

## Owner endpoints

- GET /api/signature returns the encrypted-at-rest signature as a text field. POST accepts the same shape with up to 1,500 characters.
- GET /api/snooze returns an object keyed by cached Gmail message ID with expiration in epoch milliseconds. POST accepts id and until. Use a future timestamp up to 365 days away or null to clear. D1 records use the snooze bucket, message ID and expiration in the at column. Expired metadata is pruned during the next snooze.

## Reading and organizing mail

The inbox starts with up to 150 recently refreshed messages. Load older cached mail to start paging through D1 in 50-message increments. Desktop list scrolling fetches further pages near the end. A manual load button is available on all screen sizes. Rapid synchronization can shift page boundaries. The text box searches Gmail with its native query operators and includes spam and trash. Search pagination uses the provider's cursor. Local priority filters only inspect loaded messages.

Choose a message to retrieve its Gmail conversation. Use **J** and **K** to change the selection, **R** to reply, or **Escape** to return. The latest ten messages and selected message appear first. Expand earlier replies as needed. Highlights extract important sentences from the latest four messages and show recorded agent activity. Suggested replies use the paired local companion or a labeled template. Check the sender and any differing Reply-To header before sending. Subscriptions can open a prefilled draft. Review the recipient before sending. No automatic unsubscribe request occurs.

Select up to ten messages for label, archive or trash changes. Undo applies the inverse to the subset whose original cached labels differed. This reverses one action while the inbox stays open. An intervening Gmail edit or stale cached state can change the outcome. Untrashing restores a message according to Gmail rules, which can differ from its original label set. Confirm results in Gmail after a partial failure.

## Formatting, files and draft limits

Select text and choose bold, italic, inline code or strikethrough. MailOS previews a small single-line Markdown subset with no nested styles. Rich mode produces escaped HTML from a fixed tag list and a plain-text MIME alternative. Switching to plain text sends formatting punctuation literally. Received mail is rendered as text.

Open **Preview** for supported files up to 2 MB. UTF-8 text, CSV, Markdown and JSON previews support line search over the first 100,000 characters. PNG and JPEG files are limited to eight megapixels. HTML, SVG, PDF and office documents never render inside the reader. Use the attachment library for companion text reports. **Create task** saves a reviewed title, details, optional deadline and source reference. It does not copy the attachment.

Forwarding files or reopening a draft supports up to three simple filenames totaling 720 KB before encoding. The final send limit is 1 MB including JSON and encoded data. The reader caps message bodies at 50,000 characters. Verify forwarded content before sending. Draft editing looks up the first 500 Gmail draft identifiers, loads the extracted text and replaces the original only after explicit save confirmation. Review recipients, formatting and files. Changes made elsewhere while the editor is open can be overwritten. Automatic draft cleanup after delivery is unavailable.

## Reader, pins and templates

The primary Gmail reader prefers a non-empty plain-text MIME part. For HTML-only mail it extracts visible text, paragraph breaks, list bullets, image descriptions and quoted lines. It ignores comments, scripts, styles and common hidden preheaders. It parses up to 512,000 HTML characters with a 128-level nesting guard and displays at most 50,000 text characters. It never injects the source HTML or downloads remote images. Complex layouts, unusual character encodings and CSS-dependent text can look different from Gmail. Old cached previews may need a refresh.

Absolute HTTPS links show the canonical address. An ordinary click asks for confirmation and opens a separate tab without a referrer. A link can still lead to phishing, a redirect or a tracker. Other schemes and ambiguous links stay as text. Expand **Quoted text** to review prior replies. This folding uses line markers and English reply headers. Forwarding retains the extracted text, including quotes.

Use **Pin in MailOS** to move a message to the top of its loaded folder. Pins are separate from Gmail stars. Up to 100 primary Gmail IDs are stored as owner-scoped metadata. Pins stop appearing when the cached message expires. The next pin operation prunes orphaned IDs. The pinned filter only considers loaded messages. The possible duplicates filter checks the sender and RFC Message-ID on loaded messages. Review each match independently. The sender controls these headers, and matches never hide or merge mail.

Expand **Message templates** in Compose. A template saves your chosen subject, body and text mode in encrypted owner storage. Check for personal information and signatures before saving. A template excludes recipients, attachments and delivery times. Reusing it leaves those fields unchanged and requests confirmation before replacing written content. Remove a saved template from its expanded preview. Limits are 20 templates, 64 characters per name, 180 per subject and 8,000 per body. Templates persist across Gmail disconnection. Remove them individually or through workspace erasure.

The owner-authenticated endpoints are GET and POST on `/api/google/pins` and `/api/google/templates`. Pin requests accept a cached message ID in `id` and a boolean `pinned`. Template requests accept `name`, `subject`, `body` and `rich` or a template UUID in `remove`. These local operations require no additional Google scope. Searches and Gmail label edits preserve the historical flag on cached messages. Unchanged hits skip writes outside a scan. Changed hits with the same sort key update the encrypted value and freshness metadata in a single D1 batch.

## Attachment library

Open **Smart Inbox → Attachments**. Search loaded primary mail by filename, sender or subject. Load older mail first to expand coverage. The library excludes spam, trash and drafts, shows 20 results at a time, and groups files by declared type. It flags possible invoices and receipts by words in filenames or subjects. Possible duplicate files share a non-empty byte size and case-insensitive filename. These are review hints only. Files are never fetched automatically for these checks.

Use **Preview** for supported text, PNG and JPEG attachments. The browser caps reads at 2 MB and checks image dimensions before decoding. It revokes temporary object URLs when the preview closes. For trusted PDF or DOCX files up to 256 KiB, **Request local text preview** explicitly transfers the file through encrypted MailOS storage to the paired companion. Run the companion with `--documents`, then choose **Check text preview** or review the result in AI Assistant. The report extracts text, deadline and billing clues. It cannot preserve page layout, and spreadsheet, presentation and macro-enabled documents have no inline preview. See [local companion setup](ai.md) for device, model and parser prerequisites. Never open an unexpected download just to preview it.

## Local evidence

Run `npm test -- tests/googleReader tests/googleStorage tests/google.test tests/mail` and `npm run build && npm run e2e -- qaMail.spec mail.spec`. The qaMail journeys use Chromium, workerd, a disposable migrated D1 database, fake Gmail and Calendar services, and local Python DOCX extraction. They cover rich draft autosave, signatures, attachments, delayed delivery cancellation, filtering, snoozing, bulk label undo, conflict resolution, invitations, tracking prevention, quote expansion, pinning and template consent. They also check that searching attachments and declining a transfer fetch no file. Live Gmail, live Calendar and hardware-specific mobile behavior remain unverified.
