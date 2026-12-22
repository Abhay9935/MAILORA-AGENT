# Mailora test group

Production allows direct Google signup without a fixed Mailora account limit. Google OAuth and Cloudflare quotas still apply. Use a test mailbox while Google review is pending.

## First sign-in

1. Share https://mailora-agent.pages.dev/ directly. Admins can optionally add a tester under Integrations → Test users. No email is sent.
2. Google OAuth is in production. If it returns to Testing, also add testers in Google Auth Platform → Audience → Test users.
3. Each tester opens the site, clicks **Continue with Google**, then **Connect Gmail** and chooses the same Google account. Start with optional checkboxes off. Press **Sync now**. A test authorization can expire after seven days.
4. Check one known subject in each test mailbox. Check that your own tasks and memory appear only in your account. Try a draft before sending any mail. A reply suggestion is editable and never sends itself.
5. To remove data, pause processing, disconnect Google, then use Security to erase the workspace. Disconnect alone keeps cached mail. To temporarily suspend access, use the admin tester list. Suspension removes sessions and stops new scheduled work. It does not revoke Google consent or cancel work already in progress.

## Operations

The Pages app uses the mailos D1 database with migrations 0001–0006. The password opens the original admin workspace. Individual Gmail access does not require a deployment-wide OWNER_EMAIL. Each user has an encrypted profile and is linked to their verified Google subject on first login. Reconnecting mail checks both subject and email. A random workspace ID scopes the tables, indexes and encrypted records. The database, encryption key and infrastructure administrator are shared. Maintain existing and new workspace schemas together when changing migrations. Login throttling and usage counts are shared. Local companion pairing is admin only.

Use the Pages build in DEPLOYMENT.md. The separate mailora-agent-scheduler Worker has no public URL. Deploy with wrangler.scheduler.jsonc and set the same random SCHEDULE_TOKEN secret on that Worker and the Pages production environment. Never log it. The Worker calls the production sync endpoint every minute. Each minute it makes up to three separate calls, stopping early if the queue is empty. A due admin run uses the first slot about every 15 minutes. Each call handles one workspace. Member workspaces become eligible every four minutes, oldest first. A cycle through 60 active members takes at least 20 minutes. Gmail downloads run in groups of three. Budget checks can defer background work. Check System health for failures and usage. Service limits, pauses and authorization expiry can delay sync.

The app does not enable paid AI services. On supported browsers with an installed model, Summarize and Suggest reply run locally on demand. Other browsers show selected lines and an editable template. Assistant search uses cached mail. The system does not silently send mail to a remote AI provider.

## Release checks

Install from the sign-in page or Settings. The browser must support installation. Mailora has no native store listing. The offline notice does not cache mail or API responses.

SELF_SIGNUP is off by default. The verified Google callback can create a workspace without an invite only when SELF_SIGNUP and GOOGLE_POLICY_REVIEWED are both set to true. Both flags are enabled on the production beta. Before a public launch, complete real mailbox tests, validate device AI support, review the hosting and Google verification requirements for gmail.modify, and update the public privacy notice and support contact. Check consent branding, verified domains, revocation, retention and any required assessment. The scheduler processes up to three mailboxes per minute. Larger groups require a capacity plan and migrations. Turning off SELF_SIGNUP stops new registrations and keeps current logins working.
