# Personal data and retention

See the [hosted beta privacy policy](https://mailora-agent.pages.dev/privacy). This guide explains how storage and deletion work for operators.

## Server and device processing

The Worker processes Gmail metadata and message text for display, search, triage and review. It retrieves attachments on request. Drafts and outgoing messages can include file data. Calendar, contacts and Drive metadata are optional. The Google grant, cache, derived work, audit details, memory and assistant records use application-layer encryption in D1. The Worker can decrypt them. Identifiers, account ownership on jobs, times, counts and operational metadata may be readable to database administrators. Hosting and provider backups follow their own retention policies.

Model requests can include sender information, subject, dates, up to five excerpts and up to eight preferences. Rules mode returns extracts. Local generation still uses Cloudflare for storage and transport. Hybrid and cloud processing require explicit consent and operator review. Mailora does not train general-purpose models. See docs/ai.md for transfer boundaries. Treat voice playback as audible disclosure. Browser and operating-system voice capabilities vary.

## Retention and deletion

If you enabled offline reading, remove saved snapshots from each device. Check downloaded attachments separately.

Cron clears assistant jobs after 24 hours, audit and decision events after 90 days, and expired sessions. A stopped scheduler delays cleanup. Mail and derived data may remain until erased. Disconnect removes local authorization and attempts Google revocation. Confirm independently with Google. Pause, disconnect, wait for active work to finish and use Security → Erase workspace to delete workspace records. Aggregate usage, login throttles, provider mail, backups, browser preferences and locally saved files remain. Revoke devices, clear browser site data and remove the local companion database and downloads separately. Never repurpose a populated installation for another owner.
