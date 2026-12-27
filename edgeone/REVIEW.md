# MAILORA secondary release review

This proposal documents the checks required before enabling any public routing.

## Read-only Google review on 27 December 2026

The existing external project is in production. Branding and data access are unverified. The console showed one user against the 100-user cap for unapproved permissions. The separate daily grant limit does not lift that cap. No Cloud billing account was linked. Project checkup flagged the number of owners or editors. Review recovery contacts privately without granting anyone new access automatically.

The previous branding review flagged ownership of the primary homepage. Search Console now identifies the same signed-in account as a verified owner of the primary HTTPS URL prefix using a successful HTML file check. The live verification file matched exactly. The homepage, privacy and terms paths returned HTTP 200 without redirects. The homepage links to both policy pages. Search Console ownership history records successful verification on 21 December 2026. The same account has the Owner role on the Cloud project. The requested 24-hour wait has elapsed. The branding console still flags homepage ownership. Request manual review of this discrepancy using the verified root URL prefix and the existing homepage path. Do not change the callback or buy a domain to address this finding. Obtain approval before retrying branding and separately before submitting data access. Never mark either step complete based on Search Console alone.

One web client was visible with only the primary callback. The only authorized domain was the primary host. No JavaScript origins were listed. The secondary callback and domain remain unregistered. The Data Access screen showed openid, userinfo.email and gmail.modify. Calendar, Contacts and Drive permissions supported by the code were absent. Keep optional permissions outside the Gmail review unless separately reviewed and approved. Do not enable real secondary access under the current disclosures.

See [Google branding troubleshooting](https://support.google.com/cloud/answer/13807376?hl=en) and [the existing verification guide](../docs/google-verification.md). No console settings changed and no review was submitted.

## Branding appeal status

The ownership appeal was prepared on 27 December 2026. It was **not submitted**. The console routed the additional-review option to a combined verification form. Confirm remained disabled after the appeal reason and explanation were filled in. The form identified a missing demo video for Gmail. No new scopes or credentials were added.

Follow [Google’s demo requirements](https://support.google.com/cloud/answer/13804565?hl=en) and the [recording checklist](../docs/google-verification.md#short-demo-script). Use a dedicated test account and synthetic inbox. Capture both real consent flows and actual Gmail actions. Exclude passwords, one-time codes, callback codes, private messages and secrets. Do not publish a recording or submit a combined scope review under the branding-only authorization. If Google’s verification team sent an existing support email, its reply channel may allow the ownership question to be addressed separately.

## OAuth

- Follow the [Google setup guide](../docs/google.md) for the exact callback path on each approved origin. The secondary handler is deliberately closed during the private test. The redirect must exactly match the registered web client including path and scheme. Never use a preview URL or allow a wildcard.
- Identity currently uses `openid email`. Connecting Gmail requests `gmail.modify`. Optional integrations use `calendar.events.owned`, `contacts.readonly` and `drive.file`. Add no new scopes. Keep explicit, separate opt-in for extras.
- Verify the actual client, origins, redirects, consent branding, audience, verification and ownership for both hosting domains. The provider subdomain might be ineligible for domain ownership verification. If verification is unavailable for free, keep production OAuth on hold. Do not work around verification or order a domain.
- Google classifies gmail.modify as restricted. Prepare an updated data-flow diagram, purpose for each scope, current recording, user controls, deletion and revocation procedures and a review of server-side security assessment requirements. An assessment may cost money. Do not order one. Obtain explicit approval separately for production OAuth edits and for submission.
- [Google scope classifications](https://developers.google.com/workspace/gmail/api/auth/scopes), [domain ownership](https://developers.google.com/identity/verification/authentication-verification), [Google user data policy](https://developers.google.com/terms/api-services-user-data-policy), [Workspace data rules](https://developers.google.com/workspace/workspace-api-user-data-developer-policy).

## Proposed replacement for “Where data goes”

Your existing workspace stays on Cloudflare Pages and Cloudflare D1. If you create a new workspace, Mailora may assign it to Tencent Cloud EdgeOne Makers and Turso in Mumbai. We show the host before you connect Gmail. Your workspace has one home. During sign-in, Mailora uses hashes and keyed identifiers derived from your verified Google account and email address to remember which host owns your workspace. These identifiers remain personal data. We also use a five-minute single-use code and a second Google identity check when opening a new EdgeOne session. We keep the assignment on Cloudflare. Your browser contacts the assigned service directly for normal requests. We do not copy mail, sessions or Google access grants between the two databases during routing.

The assigned service processes your email, settings, tasks and assistant records. It encrypts cached messages and Google credentials before database storage and can decrypt them when performing the work you request. Some identifiers, job ownership information, times and usage counts remain visible to service operators. Network traffic may pass through locations outside your country. Background sync and rules can run while the browser is closed. If your service is unavailable, access pauses until that workspace recovers.

### Before publishing this wording

Confirm hosting contracts, Google Limited Use, log redaction, backup retention and deletion across both providers, cross-border processing, breach response, user contact and export tools. Confirm a deletion policy for the routing identifier. Update Cloudflare-only references throughout the privacy, permissions, services and mobile notices. Test explicit host disclosure and erasure. No private inboxes are authorized on EdgeOne yet.

## Routing implementation

See [the integration and rollback runbook](INTEGRATION.md). The primary entry remains unchanged. Production rollout, OAuth changes and data migration each require separate approval.
