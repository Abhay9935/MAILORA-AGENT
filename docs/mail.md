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

Open **Preview** for supported files up to 2 MB. UTF-8 text, CSV, Markdown and JSON previews support line search over the first 100,000 characters. PNG files are limited to eight megapixels. HTML, SVG, PDF and office documents never render inside the reader. Use the companion's document tools separately. **Create task** saves a reviewed title, details, optional deadline and source reference. It does not copy the attachment.

Forwarding files or reopening a draft supports up to three simple filenames totaling 720 KB before encoding. The final send limit is 1 MB including JSON and encoded data. The reader caps message bodies at 50,000 characters. Verify forwarded content before sending. Draft editing looks up the first 500 Gmail draft identifiers, loads the extracted text and replaces the original only after explicit save confirmation. Review recipients, formatting and files. Changes made elsewhere while the editor is open can be overwritten. Automatic draft cleanup after delivery is unavailable.
