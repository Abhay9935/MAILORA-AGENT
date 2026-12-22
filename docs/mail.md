# Mail controls

Compose a message with **C**. Authorize Google Contacts in Integrations for address suggestions. Expand Signature to edit, save, insert or remove a plain text signature. Insertion is explicit and becomes part of the editable message. An empty saved signature removes it. Gmail keeps autosaved drafts separately after sending.

In Compose choose **Format text**. Select text and choose bold, italic, underline, a list or a web link. Paste inserts plain text. Use **Preview message** before saving. Switching back to plain text removes formatting. Mailora includes a plain-text alternative for recipients. Formatted content is limited to 200,000 markup characters and 100,000 plain text characters. Existing delivery size limits still apply.

Set a delay in whole minutes or pick a date and time using the device clock. Zero minutes requests immediate delivery. A specific date overrides the delay. The scheduler checks due work during background sync. Pauses, budget limits, outages or backlog can delay processing. Use the confirmation link or Smart Inbox → Outbox to cancel queued deliveries before processing begins. Verify ambiguous outcomes in Gmail Sent before recreating a message.

Open a single inbox message and choose **Snooze in MailOS**. MailOS hides it from the recent Inbox for one hour, day or week. Snoozed lists active messages still in the recent cache. Use Unsnooze to restore visibility early. Gmail labels, search results, other folders and background agents remain unchanged. Expired snoozes automatically stop filtering on refresh. They cannot guarantee an older message remains in the recent cache.

## Owner endpoints

- GET /api/signature returns the encrypted-at-rest signature as a text field. POST accepts the same shape with up to 1,500 characters.
- GET /api/snooze returns an object keyed by cached Gmail message ID with expiration in epoch milliseconds. POST accepts id and until. Use a future timestamp up to 365 days away or null to clear. D1 records use the snooze bucket, message ID and expiration in the at column. Expired metadata is pruned during the next snooze.
