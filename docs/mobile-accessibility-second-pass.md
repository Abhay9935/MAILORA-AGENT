# Mailora mobile accessibility, second pass

Baseline `4b6a60a` includes GitHub main `56616a3`. The audit used a local Worker, disposable D1 data and synthetic provider responses. No real email was sent, and no production services were updated.

## Highest priority finding

After selecting one message and opening another, the reader showed the new conversation while mailbox actions still targeted the earlier selection. This could archive, star or move the wrong email to Trash.

Opening a conversation now clears the selection. Selecting messages exits reading mode. The action handler uses the open message ID or the checked IDs still present in the filtered list. A browser test checks one row, opens another, uses **Mark as read** and inspects the intercepted request to verify the sole target is the open message.

## Phone layout comparisons

These screenshots show a 320 × 640 CSS pixel viewport. Calendar and Compose use regular text. The last row uses double-size text.

| Before | After |
| --- | --- |
| ![Next date control wraps below Previous](screens/mobile/second-pass/calendar-before.png) | ![Calendar arrows flank the date, with time zone and event creation below](screens/mobile/second-pass/calendar-after.png) |
| ![Cc and Bcc take up most of the initial form](screens/mobile/second-pass/compose-before.png) | ![Optional recipients collapse so the body is visible](screens/mobile/second-pass/compose-after.png) |
| ![Assistant text extends off screen and navigation labels overlap](screens/mobile/second-pass/assistant-enlarged-before.png) | ![Assistant content wraps within the screen and enlarged navigation labels have separate targets](screens/mobile/second-pass/assistant-enlarged.png) |

## Interaction changes

- **Inbox** supports browser Back and the Inbox shortcut for returning to the list. The reader uses a generic history entry and keeps the selected message ID in memory. Keyboard focus returns to the row when it remains available.
- **Compose and dialogs** keep Close reachable as the form scrolls. Closing returns focus to the opener. Cc and Bcc start expanded for prefilled recipients. A collapsed disclosure indicates when recipients were added. Save feedback is announced.
- **Calendar** groups the date controls, shortens empty days and stacks the date separately at large text sizes. Calendar editors keep the close control visible when navigating lower fields.
- **People** provides 44-pixel graph controls, accessible names containing the visible person's name and a return path from the contact detail to the selected graph node or list entry.
- **Navigation** displays an empty search result and keeps enlarged labels separate. On narrow screens at large text sizes the bottom bar scrolls horizontally. The top menu still lists all pages.
- **Offline web reader** supports local search within an unlocked snapshot and confirmation before removal. Locking clears the search and message elements. The passphrase form announces errors, returns focus after locking, and handles unavailable browser storage.
- **Expo reader** handles Android Back from a message, adjusts scrolling for the keyboard, supports submitting the passphrase from the keyboard and announces errors closer to the relevant controls. The native changes still need physical-device checks.

## Results on main `56616a3` with the UI changes

| Check | Result |
| --- | --- |
| TypeScript and local Pages build | Passed |
| Vitest | 184 passed across 20 files |
| Chromium Playwright suite | 39 passed in the final clean run |
| Workspace accessibility and reflow | No reported axe violations or document overflow in 80 route, theme and width combinations |
| Doubled text at 320 CSS pixels | All 20 routes passed the document width and navigation label checks |
| Python companion | 6 passed |
| Separate Expo reader | Fixture checks passed and Android and iOS JavaScript bundles exported |

The first browser run exposed a timing race in a polling test and a mobile sign-out test that assumed the desktop sidebar was visible. After correcting those tests, all four affected checks passed in isolation. The full run then passed with a fresh local database.

## Verification method

Chromium 156 on Linux ran Playwright against the locally built application. The accessibility tests use axe-core WCAG A and AA tags through WCAG 2.2. The route matrix covers 20 workspace pages in light and dark themes at 320 and 1280 CSS pixels. A separate 320-pixel check doubles computed text sizes on those 20 pages and checks document width and navigation label bounds. This is a layout stress test. It does not reproduce every operating system's text scaling behavior.

The browser suite also covers synthetic connected mail, calendar and contacts, six public or offline routes, focus restoration, portrait and landscape compose, selection targeting and encrypted offline use. The polling tests wait for the intercepted check to finish before advancing virtual time. The offline test opens the mobile menu to sign out.

Run from the repository root with Node 24 and Chromium available. The local fixture uses the existing Playwright configuration.

```sh
npm ci
npm run check
npm test -- --maxWorkers=2
node scripts/build-pages.mjs
npm run e2e
python3 -m pytest -q local-companion
cd mobile
npm ci --prefer-offline --no-audit --no-fund
node check.mjs
EXPO_NO_TELEMETRY=1 EXPO_OFFLINE=1 npm run bundle
```

## Manual checks still needed

- Verify iPhone and Android in portrait and landscape with the software keyboard, increased system text size, gesture navigation, VoiceOver and TalkBack. Include long contact names, a long reply and an interrupted offline unlock.
- Test the installed Expo reader on both platforms. Metro logged a file-based resolution fallback for `@noble/hashes/crypto.js`. Check encrypted file import, failed unlock, return to list, background lock and reopening.
- Check Safari behavior on Apple hardware. This environment received HTTP 403 from the Playwright WebKit download on both attempts.
- Use a separately authorized test mailbox to validate live provider states. Automated scans and synthetic data alone cannot establish WCAG conformance.

See the [first-pass findings](mobile-accessibility.md) for the earlier inbox comparison.
