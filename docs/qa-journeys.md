# Independent browser audit, workstreams 28–34

This report covers the primary UI at `5091713` before Device was integrated. See the branch release report for the combined build and final test counts. The independent run used Linux Chromium, a local Wrangler Worker, an isolated D1 database and a generated owner session. No provider account or credentials were provisioned. Widths are browser viewports.

Run `npm run build`, then `npm run e2e -- qaJourneys`. Set `CAPTURE_QA=1` on the test command to regenerate Command Center screenshots at [1440](screens/qa-1440.png), [820](screens/qa-820.png) and [390](screens/qa-390.png) pixels. The test enumerates current sidebar destinations, so the combined build also covers Device.

## Browser evidence

| ID | Scenario and expected result | Implementation and backend | Observed result | Status |
| --- | --- | --- | --- | --- |
| UX-1 | At 1440 × 900 open every workspace page, sign out and check that settings become private | Sidebar, Worker session | All 21 page headings and content rendered. First sign-out assertion timed out while the app loaded. After waiting for page data and allowing navigation to finish, the rerun completed in 26.9 s, including HTTP 401 for settings. | Passed |
| UX-2 | At 820 × 1180 use the navigation drawer for all pages, check width and sign out | Responsive UI, Worker | All 21 destinations fit with no visible alerts at inspection and access revoked after sign-out. 26.9 s total. | Passed |
| UX-3 | At 390 × 844 repeat drawer navigation, width and logout checks | Responsive UI, Worker | All 21 destinations fit and access was revoked. 19.6 s total. | Passed |
| QA-29 | On tablet, enter a USD 583.69 offer with a USD 550 ceiling, revise to the ceiling, attempt a stale close, reload and delete | Negotiations and encrypted D1 records | UI showed USD 33.69 excess and cleared review after revision. API reported 3369 cents, rejected stale revision with 409 and removed the record after confirmation. Two history entries survived reload. No Google writes were requested. 11.2 s total. | Passed |
| QA-28 | Create a deadline, activate Exam mode and ask for tomorrow's deadlines. Expect a dated answer with unchanged agent permission | Tasks, personal modes and rules-based assistant | Added a mobile regression. Independent run interrupted by machine disconnection before evidence was available. | Implemented but untested |
| QA-31 | Configure Tokyo briefing, sign out, close the page and manually invoke two local cron events. Expect one persisted snapshot | Briefing service and scheduled handler | Regression included. No completed result from this independent run. | Implemented but untested |

Times are elapsed Playwright test durations, including clicks and assertions. These runs do not establish production latency, sustained autonomy, platform installability or comprehensive control coverage.

## User experience and follow-up

- **P2, misleading state.** A fresh workspace displayed “Offline” beside Smart Inbox even when the Worker was reachable. Reported to the integration owner, who changed it to “Not linked”. Confirm this label on the combined build while Gmail is disconnected, then check that actual offline status appears separately.
- **P2, accessibility review.** The primary mobile drawer opens from the header after the drawer in DOM order. Move focus into the open drawer, keep Tab inside it and restore focus on Escape. Verify with a keyboard and screen reader on the combined build. The primary actions on desktop take one sidebar click. On mobile most destinations require opening the drawer and choosing a destination. Test the new one-tap shortcuts separately.
- **P3, onboarding.** The prominent Gmail setup button and quiet empty task counts are easy to scan on a phone. The detailed checklist appears after the metrics and briefing. Consider a direct link from the welcome card to that checklist.
- **P3, progress and errors.** The initial brand-only loading state did not explain the wait during a slow sign-out reload. Announce pending session checks and give a retry option on failure. Keep the review threshold and amount visible together, as in Negotiations, to explain decisions in other workflows.

Developer and power-user coverage also depends on the existing connector, keyboard and unified inbox tests. A rejected source and controlled fixtures cannot establish successful GitHub, Calendar or Gmail access. Nontechnical onboarding still needs a human usability session. Device installation, consent, screen-reader interaction, provider operations, live delivery, every control and production smoke testing remain separate release checks. Do not promote based on this report.

Files contributed by independent QA are `tests/qaJourneys.spec.ts`, this report and the optional screenshot captures. The checkout and Worker are shared with the integration team. No application or deployment changes were made by this workstream.
