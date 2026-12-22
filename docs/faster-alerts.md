# Mailora alerts on the free plan

## Use the current site

1. Open Integrations and connect Gmail. Finish the initial mailbox sync.
2. Choose Enable browser alerts and approve the browser prompt. Each mailbox supports one push subscription.
3. Choose Enable faster alerts. While the app is visible and online, checks start about 30 seconds apart. Five unchanged checks switch to a two-minute interval. A change restores the faster interval. Use Sync to check manually. Tabs share a server limit. In the background, the scheduler rotates among connected accounts. It can process three mailboxes per minute, then two or one when the daily budget is tight. Large groups can wait hours for a background update. The administrator has a separate schedule.
4. Try a new, unread inbox message from a test account. The alert contains no message details. Quiet hours, a paused workspace, provider delays and usage limits can delay or suppress alerts.
5. Choose Use scheduled alerts only to stop faster checks. Turn off alerts removes the browser subscription from Mailora. Browser notifications may arrive after sign-out while alerts are enabled.

## Google event delivery

Leave this off unless the owner can guarantee zero cost. Google Pub/Sub has usage-based pricing. A free allowance alone does not cap costs. Do not add billing, activate a trial or upgrade a plan to run this test.

The optional route requires an existing Google Cloud Pub/Sub setup in the OAuth project. It uses the existing Gmail modify grant. Reference the [Gmail watch guide](https://developers.google.com/workspace/gmail/api/guides/push), [authenticated push guide](https://cloud.google.com/pubsub/docs/authenticate-push-subscriptions) and [pricing](https://cloud.google.com/pubsub/pricing).

| Pages variable | Existing resource required |
|---|---|
| GMAIL_TOPIC | Full projects/PROJECT/topics/TOPIC name. The Gmail publisher gmail-api-push@system.gserviceaccount.com needs publisher access on this topic only. |
| GMAIL_SUBSCRIPTION | Full projects/PROJECT/subscriptions/SUBSCRIPTION name. Use wrapped push delivery with authentication. |
| GMAIL_PUSH_IDENTITY | Exact dedicated Google service account email used to sign push deliveries. No service account key file is needed. |

Endpoint and OIDC audience must both equal `https://mailora-agent.pages.dev/api/internal/gmail`. For staging use that deployment's configured origin. Google must be able to mint OIDC tokens for the selected account. Configure a single dedicated subscription and identity. Avoid logging request bodies and authorization headers.

After configuration, opt in with a test mailbox. A successful watch registration shows Gmail push registered. Confirm a new message triggers an alert while the browser tab is closed, verify delivery status in Pub/Sub, then disable and repeat. The app refreshes active watches on scheduled sync about once per day. Unregister is best effort. If the provider cannot stop a watch immediately, Mailora ignores events after opt-out and the watch expires. Scheduled sync recovers missed events.

## Remaining release checks

The seven external services are separate from Gmail. Open Integrations in the owner workspace to see configuration status. See the provider table in release-review.md for read permissions. A provider must pass a live preview with a free eligible account before being treated as available.

Run `python scripts/verify-public.py` to check signed-out legal pages and Search Console verification content. In Google Auth Platform, confirm branding ownership and published status, provide a real consent recording and submit the requested scopes for review. The site checks cannot prove approval. Include the optional alerts and offline export in disclosures. Follow google-verification.md for the full checklist.
