# Mailora feature guide

Use this guide to choose what to test. A feature can depend on browser support, a connected account or an operator setting.

| Area | Available in the code | Limits to check |
| --- | --- | --- |
| [Mail](docs/mail.md) | Search Gmail, switch connected accounts, manage labels, archive, snooze, compose, reply and schedule delivery | Initial sync covers recent mail. Older messages can require a search. Check Sent before retrying an uncertain delivery. |
| [Assistant](docs/ai.md) | Review source excerpts, personalize drafts and use supported device models | Language and generation support vary. The local companion is for the administrator. Cloud inference requires separate configuration and consent. |
| [Follow-ups](docs/engine.md) | Track tasks, review workflows, schedule reminders and pause agents | Background work can be delayed. Pausing cannot recall a message already sent. |
| [Priority](docs/modes.md) | Review sender signals, adjust priorities and set quiet hours | A suggestion can miss an important email. Check the original conversation. |
| Contacts and calendar | Review relationships, commitments and calendar items | Optional Google services require separate permission. Calendar edits can notify guests. |
| Documents | Extract text from supported attachments, including images | Scans and complex layouts can produce errors. Drive access is limited to files available to the app. |
| [Connections](docs/personal-connections.md) | Preview imports and review suggested tasks | Live provider connections depend on registration and configuration. |
| Devices | Install the web app in supported browsers and opt into offline reading | Local copies require care on shared devices. Native mobile builds are experimental. |

## Focused workspace

The primary navigation emphasizes inbox, tasks, attention, contacts and automation. Relationship Graph is available inside Contacts; Commitments and Opportunities inside Attention Center; Analytics inside Agent Activity; and reply preferences/AI Memory inside AI Assistant. Existing bookmarks and saved records remain available. Standalone public publication search is retired because it does not help manage email and adds an unrelated external query path. Counteroffer tools appear only for mail with commercial signals; disconnected, unconfigured optional services no longer create empty integration cards.

## Release priorities

- Validate Google consent, mailbox isolation, reconnection and data deletion with dedicated test accounts.
- Verify delayed sends and recovery under quota pressure. [Notification options](docs/faster-alerts.md) depend on provider setup.
- Check accessibility, smaller screens and on-device AI quality across supported browsers.
- Keep the secondary deployment isolated until its privacy, routing and recovery checks pass.

See the [release checklist](docs/MAILORA-REMAINING-WORK.md) and [test notes](TEST_REPORT.md). These priorities carry no promised release date.
