# Mailora security

## Security model

The [test group](docs/testers.md) shares infrastructure. The live beta permits self-registration with a verified Google identity. Workspace access requires a valid session. Gmail requires a separate grant. Keep the admin password private. Treat the entire Worker runtime, D1 administrator, paired computer, browser and deployment pipeline as trusted. Do not expose Wrangler dev on the network. Production requires HTTPS and an exact ORIGIN. Use independent high-entropy credentials and keep the 32-byte encryption key backed up privately. Never commit .dev.vars, Wrangler state, downloaded mail or pairing codes.

Login is throttled per source after ten attempts in five minutes. Session tokens are random and their digests index encrypted records. Changing the password alone does not invalidate existing sessions. To revoke admin sessions delete the admin session bucket in D1. Pause individual testers under Integrations to revoke their sessions. Rotation of the data key requires migrating encrypted data or erasing and reinitializing storage. Do not just replace KEY.

Google uses offline OAuth, state, PKCE, mailbox checks and explicit scopes. See docs/google.md before authorization. Private API responses use no-store. Treat message content and links as untrusted. The static client policy restricts script and image origins. Downloaded files remain untrusted. Keep native parsers patched and isolated. Use local document analysis only on files you can handle safely.

Do not rely on a classifier to detect every sensitive message. Review recipients, quoted text, attachment content and inferred dates. Unknown send results require checking Sent. Pause stops pending automation but cannot recall in-flight work. Use provider revocation immediately for compromised credentials. Revoke the local device after losing a computer. Keep private mail, authentication material and database dumps out of logs and screenshots.

## Review scope

Report issues against the latest main branch. Automated tests cover selected behaviors. Independent security review, recovery drills and provider compliance checks remain separate release steps.
