# Mailora mobile accessibility audit

See the [second pass](mobile-accessibility-second-pass.md) for the latest findings, screenshots and verification.

Reviewed the web workspace from main commit `787978f` in local Chromium 156 on Linux. The screenshots use synthetic mail. No personal mailbox, production data or paid service was needed.

## Smart Inbox at 320 CSS pixels

| Original | Updated |
| --- | --- |
| ![Inbox with a clipped folder strip and small checkboxes](screens/mobile/inbox-before.png) | ![Inbox with a folder picker, larger selection areas and bottom navigation](screens/mobile/inbox-after.png) |

The folder picker keeps every folder and custom label reachable without a horizontal swipe. At up to 650 CSS pixels it replaces the scrolling strip. Wider layouts retain the existing folder buttons.

## Findings and changes

| Priority | Observation | Change and verification |
| --- | --- | --- |
| High | Header icons measured 18 × 24 CSS pixels. The 17 × 17 message checkbox sat beside the action for opening mail. | Enlarged the header controls and selection labels to at least 44 × 44 on phones. Test the edge of the label with a tap and verify it selects without opening the message. |
| High | Opening the menu left the background keyboard accessible. Dismissing the menu could lose focus. | Use a native modal dialog, provide a close button, block competing shortcuts and restore the specific opener on dismissal. Focus the heading on a page change. |
| High | Opening a message hid the selected list row and removed the current focus target. | Move focus to Back to list in the single-pane reader. Returning brings the original row into view and restores focus while it remains in the list. Unread and starred states have text alternatives. |
| Medium | Five screens used color alone for Manage connections. The desktop search label differed from its accessible name. | Underline content links, align visible and accessible search text, and expose keyboard shortcuts separately. The initial axe runs reported these issues in 20 and 40 page states respectively. |
| Medium | Frequent destinations were inside the sidebar. Small type and closely spaced controls made reading and editing harder on phones. | Add bottom navigation, reserve space beneath content, use safe-area insets and hide the bottom bar below 500 CSS pixels of height. Increase mobile email body and form text to 16 CSS pixels. Improve field boundaries, password toggle state and error association. |
| Medium | The separate offline reader lacked a search label and message button roles. Filter and sort controls were small. | Label search and message actions, expose disabled state and headings, enlarge filters and sort controls to 48 layout units, and preserve the list scroll position when returning from a message. Native accessibility behavior still needs device testing. |

## Interaction views at 375 CSS pixels

| Navigation | Message | Compose |
| --- | --- | --- |
| ![Navigation dialog with close control](screens/mobile/drawer.png) | ![Reader with Back to list above message actions](screens/mobile/reading.png) | ![Scrollable compose dialog with labeled fields](screens/mobile/compose.png) |

## Local results

| Main revision with the UI patch | Checks passed |
| --- | --- |
| `787978f` | 180 unit tests and the full 37-test Chromium suite |
| `56616a3` | Fresh install, TypeScript, Pages build, 184 unit tests and all four accessibility browser tests |

The second run used a separate local port and a fresh database. The 80 workspace page states had no document-level horizontal overflow or axe violations under the selected rules. Keyboard testing also caught a menu focus restoration issue that the scanner missed. The regression test passed after explicitly returning focus to the opener.

## Repeatable checks

Run from the repository root with Node 24. The browser suite uses a disposable local Worker and D1 store. It uses a local admin account and intercepts Google requests for connected-mail tests.

```sh
npm ci
npm run check
npm test -- --maxWorkers=2
node scripts/build-pages.mjs
npx playwright install chromium
npm run e2e -- tests/mobileAccessibility.spec.ts
npm run e2e
```

The accessibility suite checks all 20 workspace routes at 320 and 1280 CSS pixels in both themes. It checks document overflow and axe-core WCAG A and AA rules through 2.2. The route sweep covers a workspace without linked Google accounts. Separate synthetic inbox tests exercise folder changes, selection, reading, returning to a message, composing and landscape layout. Manual screenshot comparisons also covered 375, 390 and 1440 CSS pixels.

For the separate Expo reader, run the following from the repository root.

```sh
cd mobile
npm ci --prefer-offline --no-audit --no-fund
node check.mjs
EXPO_NO_TELEMETRY=1 EXPO_OFFLINE=1 npm run bundle
```

The reader fixture checks and Android and iOS JavaScript exports passed. Metro warned that it used file-based resolution for `@noble/hashes/crypto.js`. Exercise the encrypted-copy flow in both installed builds before release.

## Device checks still required

Automated checks cover only the rendered states and tested interactions. Full WCAG conformance requires manual evaluation.

- On iOS Safari and the installed web app, use VoiceOver and larger text. Open the menu, switch folders, read a message and return. Confirm the active page, unread state, focus position and message actions are announced.
- On Android Chrome, repeat with TalkBack. Check target spacing, system back behavior, notch and gesture areas, landscape, the software keyboard and the last line of a long draft.
- In each native reader build, import an encrypted test export, filter by unread, open a message near the end, return to the list and background the app. Check scroll recovery and automatic locking.
- With a separately authorized test account, review long user labels, calendar events, attachment controls and provider error states. Check enlarged text and keyboard-only operation across the connected screens.
