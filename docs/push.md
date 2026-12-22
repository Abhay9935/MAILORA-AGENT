# Optional Web Push

Keep push disabled until you have a controlled device and a secure staging origin. No provider account, Worker deployment, dashboard login or database migration is part of local push setup. The Worker uses the existing encrypted D1 records and the browser's push service.

## Configure a staging key pair

Create a separate P-256 VAPID pair per environment. Use a contact address you can disclose to browser push services. With Node 24, from a private directory **outside** the checkout, set `VAPID_SUBJECT` to your contact URI (e.g. `mailto:operator@example.org`) and run the following once.

```sh
node --input-type=module <<'JS'
import { generateKeyPairSync } from "node:crypto";
import { writeFileSync } from "node:fs";
const VAPID_SUBJECT = process.env.VAPID_SUBJECT;
if (!VAPID_SUBJECT) throw new Error("Set VAPID_SUBJECT first.");
const { x, y, d } = generateKeyPairSync("ec", {
  namedCurve: "P-256"
}).privateKey.export({ format: "jwk" });
const key = Buffer.concat([Buffer.of(4), Buffer.from(x, "base64url"), Buffer.from(y, "base64url")]);
writeFileSync("push.json", JSON.stringify({
  VAPID_SUBJECT,
  VAPID_PUBLIC_KEY: key.toString("base64url"),
  VAPID_PRIVATE_KEY: d
}, null, 2), { flag: "wx", mode: 0o600 });
JS
```

Transfer all three entries securely into the target Worker's secret configuration. Local development uses the same names in private `.dev.vars`. The production configuration validator requires matching keys and a mailto or HTTPS subject if any entry is supplied. Keep keys stable. Never put them in source control, frontend build variables, logs or chat. For rotation, disable all device registrations, replace the pair and have each browser unsubscribe and opt in again.

## Preferences and data

Open **Device** on a private browser. Grant permission explicitly and enable only desired events. Signing out leaves delivery enabled. Disable notifications before uninstalling. If the device is lost, remove all registrations from another authenticated session. This stops future server delivery after completion, but cannot retract an in-flight notification or revoke an OS permission on a remote device. Erasing MailOS also removes all registrations. When disabling or resetting, MailOS asks this browser to dismiss existing alerts and clear its badge if supported. This cannot clear a different device's lock screen.

If a browser subscription has expired or belongs to an old application key, choose **Disable notifications**, then **Enable notifications**. The Worker retires expired or superseded registrations during subsequent active dispatch cycles.

All routes require an owner session. POST requests also require JSON and the configured origin.

| Route | Contract |
| --- | --- |
| GET `/api/push` | Returns the public application key or null |
| POST `/api/push` | Accepts a browser subscription, the current application server key and preferences with categories, IANA zone, optional quiet interval or null, and a previews flag. Maximum three devices. |
| POST `/api/push/status` | Accepts an endpoint and returns that device's preferences or null |
| POST `/api/push/remove` | Removes one endpoint |
| POST `/api/push/reset` | Requires `{"confirm":"DISABLE_ALL"}` and removes every registration |

Subscriptions, keys, notification preferences and progress are encrypted at rest. An endpoint hash identifies each record. Only selected HTTPS routes at FCM, Firefox, Apple and Windows push services are accepted. Redirects fail closed. The provider sees the endpoint, timing, VAPID contact and encrypted payload. Delivery uses `@block65/webcrypto-web-push` for VAPID signing and padded aes128gcm encryption. No message content, sender, link, token or attachment is included. A preview reveals at most a category. Multiple matching categories collapse to one generic alert.

## Timing and limits

The Worker checks every 15 minutes on the journeys schedule. Emergency pause, quota deferral, active mode quiet hours, Do Not Disturb and per-device quiet hours suppress dispatch. On resumption the Worker considers up to 24 hours of changes. Saving preferences starts a new window.

| Alert | Signal |
| --- | --- |
| Urgent | New open mail-derived item from a VIP or with urgent, emergency or ASAP in its title |
| Business | New opportunity with business, inquiry, client or collaboration language in its title |
| Approval | New item awaiting review or a follow-up entering review |
| Deadline | Open dated item entering its last 24 hours, including newly created items |
| Meeting | Upcoming start within 30 minutes in the owner's primary Calendar, with prior Google Calendar scope. Only start times are requested. |
| Failure | Failed or uncertain engine job, failed scheduled service or escalated journey |
| Brief | Newly published scheduled executive briefing |

Signals are bounded to the latest 200 items, 50 journeys and 50 calendar events, with simultaneous meetings grouped. This is best-effort notification of supported records. Classification misses, backfills, silent devices, stale permissions and skipped schedules can all affect delivery. Check MailOS for authoritative state. At most three Web Push requests and one Calendar listing per cycle are planned, plus token refresh when required. These are limits, not measured billing figures.

Endpoint expiry (404 or 410) removes the registration. Other delivery failures restore the prior cursor for the next cycle if the owner has not changed that registration. Check the scheduler's failed list for `push`. A timeout may result in a repeated alert. Successful handoff to a push provider does not confirm display on a device.

## Verification

Run `node_modules/.bin/vitest run tests/push.test.ts` for policy, production schema, SQLite persistence, reset, expiry, key rotation, concurrent delivery, retries and encryption checks with a simulated transport. The tests decrypt the actual Web Push body with a disposable subscriber key to check generic and opt-in previews. Real delivery requires HTTPS, a supported browser, a configured pair, notification permission and a controlled device. In staging, enable deadlines alone and create an active task due in two hours. Close the app and verify one generic notification after the next scheduled check, no repeat on the following check, correct lock-screen behavior, and no future notifications after disabling. Repeat with quiet hours and each relevant authorized data source. Record browser, OS, timestamp and outcome separately. Never use a real mailbox without permission.
