# Google setup and verification

This implementation targets one owner and one Google mailbox per installation. Use a fresh database for each owner. Never change the owner on a populated deployment. A separate OAuth grant per mailbox, multi-user isolation and a unified multi-account inbox are future work.

## Before connecting private data

Google developer pages returned HTTP 403 through the build environment proxy, including after retry. Current terms and upcoming changes could not be verified. Do not treat this implementation as compliance clearance. Review the [Workspace data rules](https://developers.google.com/workspace/workspace-api-user-data-developer-policy), [Gmail policy](https://developers.google.com/workspace/gmail/api/policy), [OAuth policies](https://developers.google.com/identity/protocols/oauth2/policies), [scope requirements](https://developers.google.com/workspace/gmail/api/auth/scopes), [usage tiers](https://developers.google.com/workspace/guides/quota-usage-tiers), and [personal mode eligibility](https://support.google.com/cloud/answer/15544987) before use. Check which verification, privacy disclosures and assessments are required for server-side storage and AI. Personal use alone does not waive those obligations. Keep cloud AI off unless provider usage and retention terms are acceptable, Google permits the transfer, and the owner explicitly opts in. Never train general-purpose models on Google data.

**Required owner review.** OAuth initiation and callback are blocked by default. After checking these terms and consenting to the processing, retention, third-party hosting and controls documented here and in the privacy notice, set the Worker variable `GOOGLE_POLICY_REVIEWED` to the string `true`. This records administrator acknowledgement only. It cannot verify compliance or replace Google consent. Disconnect before withdrawing consent.

1. In Google Cloud Console create a personal project without enabling billing. Enable Gmail API. Enable Calendar API, People API and Drive API only for requested extras.
2. In Google Auth Platform set branding, support email, audience and data access. For single-owner testing evaluate Personal mode if offered for the project. Otherwise use External testing with just the owner as a test user, or Internal for an eligible Workspace organization. Testing refresh tokens can expire after seven days. Check the actual console restrictions. Request only the needed scopes below.
3. Create an OAuth client of type Web application. Register the exact redirect URI formed from the configured origin followed by `/api/google/callback`. Use HTTPS in production. For local testing use the app's actual localhost origin and port. No trailing slash. Never expose the client secret to Vite.
4. Configure `ORIGIN` without a trailing slash, `OWNER_EMAIL` as the primary Gmail address and `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` in Worker settings. Use the local ignored development variables file or run `npx wrangler secret put GOOGLE_CLIENT_SECRET` for the deployed Worker. Keep the Worker encryption key stable.
5. Sign in as the owner. Start Connect, select extras explicitly, and approve in the same browser within ten minutes. OAuth uses a browser cookie, state, PKCE S256 and offline grant. The callback verifies primary mailbox and required scopes. Reconnecting replaces the requested scope set. To revoke previously granted scopes, disconnect and remove the app from Google Account permissions first.
6. Trigger Sync or wait for the scheduler. Verify an actual known subject and label. Check the last successful sync timestamp. On an authorized test mailbox only, test drafts, a reversible label edit and calendar operations. Send only after explicit recipient confirmation. Verify delivery in Sent before retrying uncertain deliveries.
7. Disconnect removes credentials, pending queued sends and AI jobs, then attempts revocation at Google. Verify revocation in Google Account settings if it fails. Already dispatched requests cannot be recalled. Cached messages, derived records, memories and audit data require separate deletion. Revoke before wiping local storage.

## Scopes and endpoints

Prefix scope names with `https://www.googleapis.com/auth/`. All routes are relative to `/api/google` and require an authenticated owner session. POST JSON from the configured origin. GET responses are JSON except callback redirects and attachment bytes.

| Scope | Routes and purpose |
| --- | --- |
| gmail.modify | POST connect with optional scopes array (calendar, contacts, drive), GET callback, GET status, POST disconnect. Read and organize, create drafts and send. No permanent delete endpoint. |
| gmail.modify | POST sync, GET messages, GET search with q and optional page, GET labels, POST labels with name, POST modify with ids and optional add and remove label arrays or trash boolean. GET attachment/:messageId/:attachmentId downloads opaque bytes. |
| gmail.modify | POST draft with to, subject, body, optional cc, bcc, threadId, draftId and attachments of name and standard base64 data. POST send with same mail fields plus UUID key and optional due in epoch milliseconds. Recipient fields use comma-separated plain addresses. Check returned state. |
| calendar.events.owned | GET calendar with ISO start and end. POST calendar with title, start, end, optional description, guests array and existing event id for edits. Primary calendar only. Edits can notify all attendees. |
| contacts.readonly | GET contacts returns names and email addresses from the first 1,000 People connections. |
| drive.file | GET drive with optional q (name prefix) and page lists metadata for files shared with this app. No Picker, upload or document indexing provided. |

## Limits and tests

- Scheduled polling uses one page per tick, up to ten message fetches per page. Initial and stale-history recovery import the newest 50 messages, then switch to Gmail history from the starting checkpoint. Older mail is retrievable by paged search. This is a bounded backfill, not a full mailbox mirror. Older cached deletions can remain after missed history. Large backlogs require additional ticks. Backoff doubles from 15 to 60 minutes. No Pub/Sub or watch subscription.
- Cache shows 150 most recently fetched records sorted by message date. Storage can grow over time. Monitor D1 usage. Plain text extraction assumes UTF-8 and truncates at 50,000 characters. HTML fallback strips tags for text display only. No remote images, rich text or inline attachment previews. Very large messages and downloads may exceed Worker limits. Outbound queued JSON must fit 1 MB. Sending keeps a separate autosaved draft.
- Label changes refresh up to ten messages immediately. Larger changes converge through later sync. Trash or restore takes at most ten messages. Calendar reads at most 1,000 occurrences per range. No recurring series editor. Changing attendee lists may replace prior attendee metadata.
- Run `npx vitest run tests/google.test.ts`. These tests mock provider HTTP and storage. No live Google credentials, external mailbox delivery, deployed callback or policy approval were verified.
