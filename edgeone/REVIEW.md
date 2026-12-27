# MAILORA secondary release review

This is a proposal. The public privacy notice, signup flow, existing Google client, scheduler and D1 schema have not been changed by this branch.

## OAuth

- Existing production redirect in the repository is `https://mailora-agent.pages.dev/api/google/callback`.
- Assigned project redirect candidate is `https://mailora-secondary.edgeone.dev/api/google/callback`. This handler is deliberately closed during the private test. The redirect must exactly match the registered web client including path and scheme. Never use a preview URL or allow a wildcard.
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
