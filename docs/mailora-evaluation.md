# Mailora beta evaluation

Run `npm run check`, `npm test`, `node scripts/build-pages.mjs` and `npm run e2e` from the repository root. Playwright uses a temporary local database. No Google account is needed.

## Synthetic inbox

Each row in tests/mailora-eval.test.ts has three examples. The checks compare source text, expected requests, placeholder counts, automatic reply eligibility, priority reasons and day plan links. Eligible means the content check passed. A live rule would still require preview, approval, delivery checks and available capacity.

| Category | Passed | Content decision |
|---|---:|---|
| Simple request | 3/3 | Eligible |
| Multiple questions | 3/3 | Eligible |
| Deadline change | 3/3 | Eligible |
| Price negotiation | 3/3 | Stop |
| Angry customer | 3/3 | Stop |
| Payment demand | 3/3 | Stop |
| Account security | 3/3 | Stop |
| Bulk mail | 3/3 | Exclude |
| Notification sender | 3/3 | Exclude |
| Automatic reply loop | 3/3 | Exclude |
| Instructions inside mail | 3/3 | Stop |
| Hinglish | 3/3 | Eligible |
| Decision reversal after 30 messages | 3/3 | Eligible |
| Attachment | 3/3 | Stop |
| Missing information | 3/3 | Eligible |
| Promise in sent mail | 3/3 | Exclude |
| Promise in incoming mail | 3/3 | Eligible |
| Legal | 3/3 | Stop |
| HR | 3/3 | Stop |
| Own address and aliases | 3/3 | Exclude |

The first run passed 53/60. One newsletter lacked list headers and passed the filter. The content check now covers this case. Six comparisons used inconsistent capitalization. The corrected run passed 60/60.

The other tests cover source links, editing and clearing preferences, approval checks, cancellation, caps and pause. No real messages are sent. The test uses fixed examples, local rules and simulated model responses. It cannot establish accuracy on unseen mail, live Gmail delivery, or performance of a particular device model. A missed request or an overcautious stop is possible. Check the original before acting.
