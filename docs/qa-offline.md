# Offline drafts and recovery

## Device setup

Sign in on a trusted device, open Device and choose a separate passphrase of at least 12 characters. Choose **Enable offline drafts** while online. Use **Save draft** after a change. To reopen drafts after a restart, unlock them with this passphrase. Shared text requires explicit import followed by an explicit save. MailOS never sends these drafts or copies them to Gmail.

The vault holds only draft text, revision metadata and a pending queue. The passphrase derives a non-exportable AES-GCM key via PBKDF2-SHA256 with a random salt and 600,000 iterations. Browser storage holds the encrypted vault. The unlocked tab can read its contents. Browser storage eviction, site data removal and loss of the passphrase can destroy unsynced work. Wait for zero pending changes before removing a device. Browser close warnings cannot guarantee recovery of text that was never saved.

## Recovery

- Sign in, unlock the vault and reconnect to sync. Check the pending count and last draft sync time. After a failed transfer choose **Retry sync**. Replaying an acknowledged revision leaves a single record.
- After another tab updates storage, choose **Refresh device drafts** and enter the passphrase. The editor keeps unsaved changes as a new draft. Save it explicitly. **Lock drafts** locks this tab. Signing out locks all listening tabs.
- If another device changed a draft, save any outstanding editor changes, then choose **Keep both drafts**. The synced version retains its identifier. The latest local edit gets a new identifier. Both may have the same subject.
- **Remove device drafts** deletes this browser’s local copies and pending queue. Encrypted server copies remain until workspace erasure. Enable the vault again and choose **Restore missing drafts from last 20 synced** to import missing copies. This does not replace local versions. An erased workspace rejects an old device’s queued writes and restore requests. Preserve any needed text separately before resetting that device.

## Regression checks

| Check | Evidence | Expected result |
| --- | --- | --- |
| Local storage and queue | `tests/offline.test.ts` | No plaintext storage, wrong passphrase rejected, stale writer refused, edits retain order |
| Worker consistency | `tests/offline.test.ts` | SQLite compare-and-set, replay, workspace mismatch and erasure checks |
| Conflict recovery | `tests/offline.test.ts` and `tests/offline.spec.ts` | Keep both versions and retain unrelated queued changes |
| Share and device reset | `tests/offline.spec.ts` | Shared markup stays plain text, requires save, explicit restore recovers it after reset |
| Offline reload and reconnect | `tests/pwa.spec.ts` | Unlock, edit offline, reconnect, verify one synced copy and sign-out lock |

Run `npx vitest run tests/offline.test.ts` and, after a production build, `npm run e2e -- tests/offline.spec.ts tests/pwa.spec.ts`. The browser share test begins at the application fragment. Physical share-sheet handling, OS storage eviction and device-specific installation require separate platform verification. See the coordinating QA report for execution results.
