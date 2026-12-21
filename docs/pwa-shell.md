# MailOS shell and update verification

## Build and maintenance

Use Node 24 and the root `npm run build`. Vite emits `dist/sw.js` from `scripts/pwa-worker.js` after the build. Keep the app at the root of a dedicated HTTPS origin. Loopback HTTP is suitable for development. Serve `sw.js` as JavaScript, with revalidation as specified in `apps/web/public/_headers`. Keep HTML rewriting and automatic script injection disabled. They change file digests and prevent installation. Publish all build outputs together using the coordinated release process.

The manifest provides standalone launch, shortcuts and a text-only share target. The standard 192 and 512 pixel icons, 512 pixel maskable icon, Apple touch icon and monochrome badge derive from `mark.svg`. Run `sh scripts/pwa-icons.sh` from the repo root with Inkscape if the mark changes. Recheck the maskable safe zone after artwork changes.

## Runtime contract

- Vite hashes the worker code and public resource digests. A new worker requests the public shell without credentials and atomically installs the exact build. The allowlist includes root HTML, icons, manifest, compiled scripts, styles and fonts. Browsers can evict this cache under storage pressure.
- API requests, query strings, OAuth callbacks, message content, attachments and non-GET requests never populate the shell cache. A text share uses POST to `/share` and a local fragment consumed by the editor. The owner reviews it before import. Do not use the share target for confidential material. Fragments may briefly be visible in the address bar or browser history.
- The waiting worker activates after clients close or the user accepts the update. The UI checks for unsaved drafts and dialogs before reloading the active tab. One prior generation of lazy assets remains available to other tabs. Save your work and reload older windows before applying another update.
- Notifications use fixed category labels or a generic preview. No arbitrary payload content is shown. The worker opens or focuses the app when a notification is clicked. Cloud scheduling and provider requests remain separate from the browser.

## Reproducible browser test

After installing Chromium and building, run `node scripts/pwa-test.mjs` from the repo root. The optional first argument selects another build output directory. This test starts a loopback static server with no backend, seeds a fresh encrypted vault and uses a disposable Chromium context. It exercises offline reload, API and query exclusion, a text share POST, rejection of a changed HTML response, the unsaved draft guard, two worker version changes, encrypted draft recovery and old cache cleanup. A corrupt update in this test is intentional.

Separate Linux Chromium probes verified service worker registration against local Wrangler, revalidation headers and synthetic push previews. The urgent category produced “Urgent mail”. Private and unknown categories produced “Open MailOS to review an update.” Synthetic events test the receiver only. Native installation, OS share sheets, badge appearance, external push transport and live background processing still require platform or staging validation. See [platform notes](pwa-platforms.md).

## Desktop installation probe

Run `node scripts/qa-install.mjs` after the build with a current full Chromium executable and loopback port 4179 free. This uses Chromium's experimental PWA DevTools commands in a temporary profile with a local static origin. The browser reported zero installability errors. An initial launch without a window preference did not report standalone mode. After explicitly choosing the standalone user preference, Linux Chromium 156 installed, launched and uninstalled MailOS twice. The test verifies the app title and display-mode media query. It cannot validate a user's OS launcher, browser menu, signed-in session or other operating systems.
