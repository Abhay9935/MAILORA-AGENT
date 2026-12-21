# Additional Gmail and Outlook inboxes

One owner can add up to eight read-only mailboxes to the primary workspace. Use Integrations → Additional mailboxes. Enter the exact primary address and authorize the account in the same browser. Registration and consent require external provider access. Do not enable integrations until current provider terms, verification and data-transfer requirements have been reviewed.

Register the exact redirect URI `https://mailos.YOUR-SUBDOMAIN.workers.dev/api/accounts/callback` for production or `http://127.0.0.1:8787/api/accounts/callback` for development, in addition to the primary Gmail callback. Use Web application redirect types.

* **Google** uses the existing Google OAuth client, policy flag and gmail.readonly. See [Google](google.md).
* **Microsoft** uses a Microsoft Entra app registration supporting the intended work, school or personal accounts. Add Microsoft Graph delegated permissions User.Read and Mail.Read and offline_access. Set MS_CLIENT_ID and MS_CLIENT_SECRET in private Worker secrets. Set MS_POLICY_REVIEWED to true only after review. Organizational administrators may restrict consent.

The API stores PKCE challenges for ten minutes and verifies returned mailbox identity. Refresh grants are encrypted individually. Additional inboxes use live requests of eight messages per page. No secondary message cache in D1, assistant retrieval, outgoing access, calendar access, background processing or shared mutable message IDs. Unread indicators reflect provider state. Search filters only the pages loaded. Refresh a mailbox after changes or reauthorize after an access failure.

Use Disconnect mailbox to remove credentials and request Google token revocation. Remove app consent at Microsoft directly. Check provider permissions even after local erasure. Erasing local records cannot revoke an external grant. Revoking Google app access may affect other grants under the same client.

GET /api/accounts lists identities without credentials. POST /api/accounts/connect accepts provider and email. The callback verifies a one-use browser challenge. GET /api/accounts/:id/inbox accepts an optional page cursor. POST /api/accounts/disconnect accepts id. Tests use controlled responses. Neither provider has been validated live.
