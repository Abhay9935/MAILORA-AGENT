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

See the [second mobile accessibility audit](mobile-accessibility-second-pass.md) for screenshots, regression checks and the physical-device checklist.

- Compare the [feature checklist](two-mac-plan.md) with the running app. Track new evidence here as work progresses.
- Check [Google review](google-verification.md) with the project owner. Verify branding, the release scopes and a real demo before submission. Approval is unconfirmed.
- Test the [offline reader](../mobile/README.md) on a simulator and device. Android and iOS JavaScript bundles alone do not establish native functionality.
- Check [provider connections](personal-connections.md) individually. Local previews work independently of provider credentials. Live provider authorization and testing remain separate tasks.
- Keep Pub/Sub deferred and retain adaptive checks. Review [notification behavior](faster-alerts.md) and [simulated capacity](hour-capacity.md) before changing quotas. Live capacity remains unverified.
- Stay on the free plan. Limit deployment changes to Mailora. Keep personal contact details private.
