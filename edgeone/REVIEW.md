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

Your existing workspace stays on Cloudflare Pages and Cloudflare D1. If you create a new workspace, Mailora may assign it to Tencent Cloud EdgeOne Makers and Turso in Mumbai. We show the host before you connect Gmail. Your workspace has one home. During sign-in, Mailora uses a private identifier derived from your verified Google account to remember which host owns your workspace. We keep the assignment on Cloudflare. Your browser contacts the assigned service directly for normal requests. We do not copy mail, sessions or Google access grants between the two databases during routing.

The assigned service processes your email, settings, tasks and assistant records. It encrypts cached messages and Google credentials before database storage and can decrypt them when performing the work you request. Some identifiers, job ownership information, times and usage counts remain visible to service operators. Network traffic may pass through locations outside your country. Background sync and rules can run while the browser is closed. If your service is unavailable, access pauses until that workspace recovers.

### Before publishing this wording

Confirm hosting contracts, Google Limited Use, log redaction, backup retention and deletion across both providers, cross-border processing, breach response, user contact and export tools. Confirm a deletion policy for the routing identifier. Update Cloudflare-only references throughout the privacy, permissions, services and mobile notices. Test explicit host disclosure and erasure. No private inboxes are authorized on EdgeOne yet.

## Routing integration proposal

`routing.mjs` is a server-side decision module tested against a local registry. Production imports nothing from it. The SQL in that module is a separate future primary change and is intentionally absent from bootstrap.sql and all D1 migrations.

1. After a verified identity callback and before first provisioning, resolve ownership on the primary with an independent persistent 256-bit routing key. The keyed Google subject chooses one half of the distribution for new identities. The atomic first registration overrides this choice for existing address or subject reservations, including disabled users. Never rotate the routing key without a registry transition. Never let a client supply a trusted verification flag.
2. Only use the configured project origin. Top-level navigation drops referrers, query parameters, mail and credentials. Each destination must verify the identity again and check its assignment through an authenticated server-to-server ownership lookup at sign-in before creating a workspace. Implement this check for both sign-in and mailbox linking before rollout. Reject unassigned identities, conflicts, unavailable registry reads, and cross-host mailbox links. Existing active sessions remain on their current host. Never forward a session cookie or a Gmail grant.
3. Normal API calls are same-origin with separate cookies, keys, storage and job queues. Serve a reviewed copy of the client on the secondary first. Its current static page is only for tests. Provision just one sync owner, one scheduler and one watch subscription per mailbox. Keep task operation IDs stable through retries. Never replay an ambiguous send. Reconcile against Sent before an operator creates another delivery.
4. Rollback stops new secondary assignments. Previously assigned secondary users stay assigned, with an explicit unavailable response during a pause. Preserve both DBs and the registry. Pause background processing, disable the secondary and redeploy if necessary. A registry outage must not create a new primary workspace. Review recovery and unresolved deliveries before re-enabling.

The proposed split concerns new users. Existing primary accounts and differences in user activity can skew the request share. Public routing and data migration require their own separate approvals.
