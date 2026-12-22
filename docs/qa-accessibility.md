# Independent accessibility audit

The browser target is WCAG 2.2 level AA. Automated scans cover detectable A and AA rules from 2.0 through 2.2. They cannot certify conformance.

## Reproduction

Run `npm ci`, `npm run build`, then `AXE_REPORT=1 npm run e2e -- qaAccessibility`. Playwright starts Wrangler with an isolated D1 database, generated credentials and no provider accounts. The tests use a clean Chromium context per viewport. They use the rendered app and the real local Worker, without mocked responses or suppressed rules.

The test enumerates the sidebar destinations and checks the heading for each route, waits for API activity and fonts, and attaches JSON results by page and theme. It fails if no rules pass or if any violation is reported. It also checks Tab from the password field, Space to show and conceal the password, and Enter to sign in. Run the existing `pwa.spec.ts` for drawer focus and keyboard escape coverage.

## Initial findings

The baseline dark-theme run of axe-core 4.14.1 found 38 violations across the sign-in screen and 22 workspace screens at 1440 × 900 and 390 × 900. Counts include repeated instances in the shared shell.

| ID | Finding | Correction |
| --- | --- | --- |
| A11Y-1 · P2 | In both viewports the 18 × 18 password reveal button had insufficient space from the input. | Increased its target to 44 × 44 and reserved space for it inside the field. |
| A11Y-2 · P2 | All 22 desktop search controls showed “Go to…” but announced “Search pages”, making speech input unreliable. | The shell owner synchronized label and visible text and exposed the keyboard shortcuts separately. |
| A11Y-3 · P2 | Fourteen inline links relied on color alone. Relative contrast with surrounding text was only 1.03–1.63 to 1. | Added persistent underlines for inline links including connection and account management. |

Manual palette review also found low-contrast input boundaries and light-theme errors. Against the panel background, field border contrast increased from 1.36 to 4.42 in dark mode and 1.37 to 3.66 in light mode. The light-theme error text against white improved from 2.84 to 7.06. These calculations use relative luminance of CSS colors. Placeholders now use the muted text color. The mobile sign-in heading remains available to assistive technology even when visually hidden.

## Retest evidence

An intermediate desktop build cleared the target-size and inline-link failures. The search control still failed because its keyboard hint remained visible. A focused Chromium reproduction of the search control produced one mismatch for “Search pages” and zero for “Search pages ⌘ K”. The shell owner applied the latter. Use the integration team's combined-build test results for the complete rerun. The regression suite now scans sign-in once and 22 routes in both themes per viewport, for 90 checks across both viewport sizes.

Axe returned incomplete color-contrast checks where gradients appear on the login screen and welcome panel. The scan reports these separately for human review.

## Scope

The QA workstream owns `tests/qaAccessibility.spec.ts`, the pinned development dependency, changes to `apps/web/base.css` and `apps/web/Mail.css`, and this report. The route inventory follows the application so new sidebar destinations join the scan automatically.

A human reviewer should still check reading order and announcements with VoiceOver, TalkBack and a desktop screen reader, visible focus at zoom, contrast over gradients, high-contrast mode, keyboard-only completion, text scaling, and all data-dependent states. Empty local accounts cannot exercise every provider, picker, modal, notification, attachment and error state.
