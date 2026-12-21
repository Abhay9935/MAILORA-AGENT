# MailOS installation and Web Push verification

Use a dedicated test account, HTTPS staging origin and disposable browser profile. Local development on a loopback origin can exercise service workers. Never enter production credentials into a test build. Browser support alone does not establish a working installation or successful delivery.

## Installation and browser limits

| Platform | How to install and launch | What to check |
|---|---|---|
| macOS | In Safari on Sonoma or newer, select File → Add to Dock, then launch from the Dock. In Chrome or Edge, use the address-bar install affordance if available. | Safari lacks the custom install prompt. Web Push requires Ventura or newer. Safari badging requires an installed app on Sonoma or newer. |
| Windows | Use the Chrome or Edge install action, then launch from Start. | Check icon, standalone window, taskbar shortcuts and badge. Browser policy can prevent installation. |
| Android | From the Chrome menu, choose Add to Home screen and Install if offered. Launch from the new icon. | Verify it launches an installed app instead of a browser shortcut. Check long-press shortcuts and sharing into a draft. Chrome Android lacks the explicit Badging API. |
| iPhone or iPad | In Safari, choose Share → Add to Home Screen. Enable Open as Web App when offered. Launch from that icon. | Push and badges require a Home Screen web app on iOS or iPadOS 16.4 or newer. Safari tabs do not qualify. No custom install prompt, manifest shortcuts or incoming Web Share Target support listed. |

These are verification instructions. Record actual device results separately. The app can detect a standalone window and some installation events. An ordinary tab cannot reliably see a separate installation. Missing prompt support does not rule out installation through a browser menu.

Compatibility evidence comes from [MDN browser-compat-data](https://github.com/mdn/browser-compat-data) version 8.1.14. Inspected the official npm dataset directly, including support notes for the following APIs. Menu labels, vendor settings and actual OS behavior still require device checks.

- [Manifest display](https://developer.mozilla.org/docs/Web/Progressive_web_apps/Manifest/Reference/display), [icons](https://developer.mozilla.org/docs/Web/Progressive_web_apps/Manifest/Reference/icons), [shortcuts](https://developer.mozilla.org/docs/Web/Progressive_web_apps/Manifest/Reference/shortcuts) and [share target](https://developer.mozilla.org/docs/Web/Progressive_web_apps/Manifest/Reference/share_target).
- [Install prompt](https://developer.mozilla.org/docs/Web/API/BeforeInstallPromptEvent) and [installed app detection limits](https://developer.mozilla.org/docs/Web/API/Navigator/getInstalledRelatedApps).
- [Notification permission](https://developer.mozilla.org/docs/Web/API/Notification/requestPermission_static), [subscription](https://developer.mozilla.org/docs/Web/API/PushManager/subscribe), [service worker notifications](https://developer.mozilla.org/docs/Web/API/ServiceWorkerRegistration/showNotification) and [badge](https://developer.mozilla.org/docs/Web/API/Navigator/setAppBadge).

## Acceptance run on each platform

Record the commit, origin, OS, browser version, date, expected and actual outcome, screenshots with no private data, and defect IDs. Record unsupported APIs separately from defects. Use the same test data for desktop and narrow layouts. Never record a subscription URL or private key.

1. In a new profile open the secure site. Look for a single installation offer or platform instructions. Dismiss any prompt, navigate and then install deliberately. Confirm icon, name, launch mode, safe areas, theme, keyboard navigation and touch targets. Follow supported shortcuts and try sharing plain text into MailOS. Nothing should send automatically.
2. Sign in, visit Device and review local storage consent. Create and edit a disposable draft offline, reload, inspect the last sync and pending count, then reconnect. Verify one saved draft and no outgoing message. Inspect Cache Storage for public application assets only. Sign out and verify no private server data appears after back navigation, offline launch or an expired session.
3. Verify no push permission prompt on page load. Without server configuration check the unavailable explanation. With staging Web Push keys, check that disabling all categories or entering equal quiet times prevents opt-in. Deny permission, then allow in browser settings and reopen. Activate notifications by an explicit click. Save changes, reload and verify browser-specific settings. Never enable on a shared device. Signing out does not unsubscribe. For a lost device or a full three-browser quota, use the recovery option under Push notifications to stop alerts on all devices and then opt in again on trusted browsers.
4. With the app closed, trigger a synthetic urgent message, deadline, business inquiry, approval, meeting, workflow failure and daily briefing on the controlled account. Confirm privacy-safe previews, no duplicates, correct quiet hours across midnight, category exclusions, optional category labels and notification click behavior. Check badges only where supported. Disable notifications, verify removal and confirm no new delivery. Test the cloud scheduler independently with the client and companion disconnected.
5. Leave a draft open in two tabs. Publish a compatible **staging** build after coordination. Confirm a waiting update, save drafts, update, and verify both tabs retain work. Check offline relaunch, old asset handling, authentication and sync after migration. Do not approve a production release based on local simulation.
6. Before removing MailOS, sync or export local work and disable push. Uninstall through OS or browser settings. Check site data separately because uninstall may retain storage or permissions. Clear the disposable profile's site data, reinstall and verify fresh launch, authentication and explicit opt-in.

The automated permission checks in `tests/pushUi.spec.ts` use the local test Worker and isolated browser permissions. They do not establish real push-service enrollment or device delivery.
