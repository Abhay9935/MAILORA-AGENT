# Mailora handoff for the next Mac

Start from the latest GitHub main branch. The remote work branch has separate development history. Preserve any local work and compare changes before merging across branches.

## Local checks

Use Node 24 in the repository root. Create a fresh feature branch from main before editing.

```sh
npm ci
npm run check
npm test
node scripts/build-pages.mjs
npx playwright install chromium
npm run e2e
```

The Pages build creates dist locally. For the mobile prototype, follow [the reader setup](../mobile/README.md). Native project folders are generated locally. Keep credentials, personal messages and local databases off GitHub. See [deployment notes](../DEPLOYMENT.md) before working with Cloudflare.

## What to check next

- Compare the [feature checklist](two-mac-plan.md) with the running app. Track new evidence here as work progresses.
- Check [Google review](google-verification.md) with the project owner. Verify branding, the release scopes and a real demo before submission. Approval is unconfirmed.
- Test the [offline reader](../mobile/README.md) on a simulator and device. Android and iOS JavaScript bundles alone do not establish native functionality.
- Check [provider connections](personal-connections.md) individually. Local previews work independently of provider credentials. Live provider authorization and testing remain separate tasks.
- Keep Pub/Sub deferred and retain adaptive checks. Review [notification behavior](faster-alerts.md) and [simulated capacity](hour-capacity.md) before changing quotas. Live capacity remains unverified.
- Stay on the free plan. Limit deployment changes to Mailora. Keep personal contact details private.

## Cloud handoff · Phase 0

The [launch branch](https://github.com/Abhay9935/MAILORA-AGENT/tree/codex/mailora-launch) started at main 70bc36a in a separate Git worktree. Fetch and fast-forward pull confirmed the same tip. The earlier single-owner Worker history and pending files are preserved separately. Do not merge that tree wholesale into this Pages version. Only reviewed changes adapted to the per-workspace schema belong here.

The owner supplied Pages deployment 15f7c47c-5817-4473-aae5-f968bb05f503. The public site proxy returned CONNECT 403 and Wrangler lacked authenticated Pages access. No live deployment, account-wide usage, Search Console status or newer deployment ID has been verified in this cloud run. The ownership response is present in apps/api/pages.ts and _routes.json. No production action or billing change.

| Phase | Baseline in the Mac source | Open acceptance work |
|---|---|---|
| 1 | Device model and GGUF paths, inbox answers, reviewed style learning, research, voice | Extend writing tools and verify model availability. No real device model confirmed here |
| 2 | Separate mailboxes, backfill, HTML and plain composing, scheduled delivery and cleanup | Templates, pins, safer rendering, real Gmail cases, unified multi-account search |
| 3 | Review steps, retries, away rules, follow-up checks and pause | No arbitrary visual workflow graph. Validate real sync and approved sends in staging |
| 4 | Contact profiles, notes, graph, scores and suggestions | Groups and duplicate handling. Verify People API on an authorized test account |
| 5 | Browser OCR and PDF, image and Office previews, categories | Attachment library and duplicate cues. Verify authorized downloads and Drive visibility |
| 6 | Seven local import previews, seven admin readers, five personal OAuth adapters | Live accounts and registration required. Local files do not establish a provider connection |
| 7 | Adaptive polling, Gmail history, D1 guards and hour simulator | Repeat both workloads at all requested scales. No Pub/Sub |
| 8 | Installable web app, opt-in encrypted snapshot, Expo reader | Secure updates, offline drafts, native builds and physical devices |
| 9 | Scoped workspaces, encrypted tokens, erasure, owner controls | Portable workspace export, stale session behavior, backup restoration validation |
| 10 | Six declared scope purposes and verification pages | Compare deployed routes, brand ownership, actual consent recording, review and possible assessment |
| 11 | Dated activity CSV, task statistics, usage and dashboard | Mail response times, help, feedback and accessibility checks |
| 12 | Local tests and Pages packaging | Approved staging, full device and provider checks, release decision and production verification |

Baseline checks used Node 24 and npm ci at the root and in mobile. TypeScript, 92 Vitest cases, six Python companion tests and the Pages build passed. The first browser run timed out starting Wrangler during concurrent load work. Mobile snapshot decryption, wrong-passphrase rejection, filtering, links and highlights passed. See below for later retests.

No paid service required for local validation. Store publication or a Google-directed independent assessment may incur charges. Confirm eligibility first. No promise of unlimited storage, instant background checks for all users or sustained public capacity on free quotas.
