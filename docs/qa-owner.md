# Owner journey verification

`tests/qaOwner.spec.ts` exercises a disposable owner account in the local Chromium suite. Run `npm run build` and `npm run e2e -- tests/qaOwner.spec.ts` with port 8787 available. Use the repository's existing Playwright configuration, which creates a fresh Wrangler persistence directory for each run and runs migrations. The tests reject other origins and persistence paths. Do not use a personal mailbox or production account.

| ID | Owner interaction | Required evidence |
|---|---|---|
| QA-O1 | Pause the agent, switch through Shadow, Assisted and Manual, decline then confirm Autonomous while paused, require task review, resume in Shadow and process due work | Disabled processing during pause. Settings read back after each mode transition. Cancel keeps Manual. Review categories persist. The prior owner permission settings are restored at the end. |
| QA-O2 | Generate a companion code, pair through a separate HTTP client, post a heartbeat, inspect attachment and semantic search empty states, revoke and withdraw a second code | D1-backed AI status transitions from paired to online to unpaired. Reuse, withdrawal and revoked credentials return 403. A subsequent assistant submission uses rules with cloud consent off. |
| QA-O3 | Ask a deterministic question, save a sender preference with a UTC expiration, search, update from another client, then try to delete and edit the stale entry | Owner sees the conflict on both stale writes. New text persists after refresh. History is cleared by the newer revision. Current deletion removes the record. |
| QA-O4 | Parse a developer automation, set owner approval and a date range, preview and save, pause, resume and cancel. Create, edit, snooze, resume and finish a private workflow | Invalid ranges block saving. Preview does not persist. Read back conditions, status, deadlines and task details from the engine. Verify completed work in History. |
| QA-O5 | Start on the dashboard with Web Storage access denied, review a question, approve scoped feedback and clear history | No new job until Ask. Rules return a workspace answer. Cancelled feedback never reaches memory. Approval references the job and sender. Clearing history preserves the preference until explicitly deleted. |

These checks use real local API responses. QA-O2 exercises the pairing protocol independently of the Python companion process. QA-O5 injects a storage denial only. No external AI inference, mailbox sync, outgoing mail, attachment analysis, or autonomous external action is covered here. Use the release report and the specific Playwright run for results.

## Review findings

- **P2, stale preference deletion.** A second tab could save a newer preference while the original tab still displayed an old copy. The prior delete handler omitted the displayed revision. QA-O3 checks the stale delete and edit paths.
- **P2, stale processing mode.** Revoking the paired companion removed local options while the form could retain the former selection internally. QA-O2 checks the outgoing request body as well as the visible selection.
- **P2, blocked browser storage.** Dashboard question handoff used session storage and could fail in restricted profiles. QA-O5 checks the in-memory handoff without enabling Web Storage.
