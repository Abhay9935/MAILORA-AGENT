# Contact history and owner preferences

The contact list and graph summarize the latest 200 cached primary messages and up to 200 recent workspace items. MailOS excludes drafts, trash, spam, the owner's address and headers that do not identify one mailbox. A header can be forged. These observations never verify a person's identity.

Use **Contacts → Add contact** to create a private profile. The owner can save 300 profiles. Search covers names, addresses, organizations, relationships, communication preferences, notes and groups. Each profile can have up to 2,000 characters of notes and 12 comma-separated groups of up to 40 characters each. Group names are stored in lowercase. Only the VIP and review flags affect agent decisions. No profile gives permission to send, and these notes and groups are excluded from model prompts.

## Reviewing relationships

- The graph shows up to ten filtered contacts. Its edges represent cached threads. Select a name or use the keyboard-accessible contact list.
- The contact panel shows send and receive counts, the latest interaction, up to five linked messages with their direction, and open commitments and opportunities. Check these items in their own views for review status.
- A two-way label requires at least one sent and one received message. Repeated contact additionally requires three distinct threads. These are activity counts. No personal traits or level of trust are inferred.
- The follow-up link appears if the newest cached thread ending with your message to this address has been waiting at least 72 hours. Check the full thread for replies and other recipients first. This suggestion only opens the message.

## Preserving details

The primary profile key uses the lowercase address. Creating the same address again is rejected. To combine profiles for someone with multiple addresses, edit the destination and choose **Merge notes and groups from another profile**. Check the source address and review the combined details before saving. Only notes and groups are copied. Source profiles, message history, display names and permissions remain separate. No provider data changes. Removal is a separate manual action with confirmation. The address may appear again through cached mail.

The Worker stores profile data encrypted in the existing people records. A local profile can persist after disconnecting Gmail. Remove it explicitly in the editor. Google Contacts remains a separate read-only provider view requiring authorization. Secondary mailboxes are excluded. This design assumes one owner per installation. Do not share its database across owners.

## API and testing

GET `/api/people` returns the owner history and a version for each saved profile. POST `/api/people` creates a new profile without a version. Send the version from the original editor when updating or removing one. Older profiles use `legacy` until their first successful edit. Changed records and duplicate creations return HTTP 409. Refresh and inspect the latest profile before retrying. The database checks uniqueness, profile limits and the original encrypted record at write time. No migration is needed.

Run `npm test -- tests/people.test.ts tests/peopleStorage.test.ts tests/journeys.test.ts` for classification, concurrent edit, stale delete and policy tests. Run `npm run build` and `npm run e2e -- tests/people.spec.ts` for the isolated Chromium journey. Its two synthetic profiles are created and removed only in disposable local D1 storage. Live provider access remains a separate check.
