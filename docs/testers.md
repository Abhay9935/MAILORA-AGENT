# Try the Mailora beta

Production allows direct Google signup without a fixed Mailora account limit. Google OAuth and Cloudflare quotas still apply. Use a test mailbox while Google review is pending.

## First sign-in

1. Share https://mailora-agent.pages.dev/ directly. Admins can optionally add a tester under Integrations → Test users. No email is sent.
2. Google OAuth is in production. If it returns to Testing, also add testers in Google Auth Platform → Audience → Test users.
3. Each tester opens the site, clicks **Continue with Google**, then **Connect Gmail** and chooses the same Google account. Start with optional checkboxes off. Press **Sync now**. A test authorization can expire after seven days.
4. Check one known subject in each test mailbox. Check that your own tasks and memory appear only in your account. Try a draft before sending any mail. A reply suggestion is editable and never sends itself.
5. To remove data, pause processing, disconnect Google, then use Security to erase the workspace. Disconnect alone keeps cached mail. To temporarily suspend access, use the admin tester list. Suspension removes sessions and stops new scheduled work. It does not revoke Google consent or cancel work already in progress.

## Operations

Apply all current D1 migrations to the intended database before enabling access. The password opens the original admin workspace. Individual Gmail access does not require a deployment-wide OWNER_EMAIL. Each user has an encrypted profile and is linked to their verified Google subject on first login. Reconnecting mail checks both subject and email. A random workspace ID scopes the tables, indexes and encrypted records. The database, encryption key and infrastructure administrator are shared. Maintain existing and new workspace schemas together when changing migrations. Login throttling and usage counts are shared. Local companion pairing is admin only.

See [deployment](../DEPLOYMENT.md) for scheduler setup. Budget checks can defer background work. Check System health for failures and usage. Service limits, pauses and authorization expiry can delay sync.

## Release checks

Install from the sign-in page or Settings. The browser must support installation. Mailora has no native store listing. Offline reading requires a separate opt-in. Use a trusted device.

SELF_SIGNUP is off by default. The verified Google callback can create a workspace without an invite only when SELF_SIGNUP and GOOGLE_POLICY_REVIEWED are both set to true. Both flags are enabled on the production beta. Before a public launch, complete real mailbox tests, validate device AI support, review the hosting and Google verification requirements for gmail.modify, and update the public privacy notice and support contact. Check consent branding, verified domains, revocation, retention and any required assessment. The scheduler processes up to three mailboxes per minute. Larger groups require a capacity plan and migrations. Turning off SELF_SIGNUP stops new registrations and keeps current logins working.
