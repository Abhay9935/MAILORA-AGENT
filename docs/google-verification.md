# Mailora · Google verification guide

## While you test

The beta allows direct signup. If the OAuth project is in Testing, add each Google address under Google Auth Platform → Audience → Test users. Gmail access may need a fresh connection after seven days in Testing.

Use a test mailbox to check sign-in, sync, labels, drafts, delivery to yourself and disconnect. Use a disposable workspace to test erasure. Erasure removes Mailora data and access. It leaves Gmail intact.

## Before you submit

1. Pick a support email you check. This is the address users will see when they need help or want their data removed. A separate support inbox or monitored Google Group is useful. Make sure Google lets you select it under Branding.
2. Choose a site address you control. Verify ownership of the required domain in [Google Search Console](https://search.google.com/search-console/) with a Google account that owns or edits the production project. If Google cannot verify the shared hosting domain, use your own domain for launch. Keep the current test site working.
3. Review the test pages for [About](https://mailora-agent.pages.dev/about), [Privacy](https://mailora-agent.pages.dev/privacy) and [Terms](https://mailora-agent.pages.dev/terms). Add the contact address, correct any test-only details and check the disclosure of data use, hosting, AI, retention and deletion. Publish the final pages on the verified site. Check all three while signed out.
4. Make a separate Google Cloud project for production. Enable Gmail API. In [Google Auth Platform](https://console.cloud.google.com/auth/overview), set Branding to Mailora. Add your support and developer emails, authorized domain and the three final page links. Use the About page as the public homepage. Choose External under Audience.
5. In Clients, create a Web application. The redirect URI is the exact HTTPS site address followed by `/api/google/callback` with no final slash. The current test URI is `https://mailora-agent.pages.dev/api/google/callback`. Configure the production site's ORIGIN, client ID, encrypted client secret and scheduler destination together. Keep the test credentials separate.
6. In Data Access, add `openid`, `email` (Google may display `userinfo.email`) and `https://www.googleapis.com/auth/gmail.modify`. For a Gmail-only launch, disable the optional integrations in the release code first. If you offer Calendar, Contacts or Drive, enable the corresponding APIs, declare and demonstrate the requested scopes too. Mailora supports `calendar.events.owned`, `contacts.readonly` and `drive.file`.
7. Record the demo below. Show reviewers the current direct signup flow and the separate Gmail permission request.
8. When the production setup is ready, use Audience → Publish app in the production project. Follow Verification Centre prompts for brand and data access review. Submit the demo link and scope explanations. Check the developer email for requests. Publishing the OAuth app does not mean Google has approved it.
9. Gmail modify is a restricted permission. Mailora processes and stores mail on Cloudflare servers. Plan for an annual security assessment unless Google confirms an exception. Follow Google's instructions for the assessment and check costs before committing.

## Suggested explanation for Gmail modify

Mailora lets a user search and read their own Gmail messages, organize mail with labels, mark messages read, archive messages, create drafts and send replies. Read-only access cannot update labels or archive mail. Send-only access cannot read or organize the inbox. Mailora does not need permission to permanently delete messages. The service caches encrypted email data on Cloudflare for inbox search and follow-ups. Users can disconnect Gmail and erase their Mailora workspace.

## Short demo script

Record in English using sample mail. Hide passwords, secrets, private messages and authorization codes. Upload as an unlisted YouTube video.

- Show the public homepage, privacy link and app name. Identify the production OAuth client ID for the reviewer.
- Sign in with Google. Open Integrations and connect Gmail. Show the consent screen and each requested permission.
- Sync, search for a sample email, open it, apply a label, mark it read and archive it. Show the changes in Gmail.
- Prepare a reply, review it, save a draft and send a sample to your own test inbox. Show how the assistant uses the selected message. Demonstrate every extra permission you request.
- Show Disconnect, Google account access removal and the workspace deletion controls.

## Official references

[Brand verification](https://developers.google.com/identity/protocols/oauth2/production-readiness/brand-verification) · [Restricted scope verification](https://developers.google.com/identity/protocols/oauth2/production-readiness/restricted-scope-verification) · [Gmail permissions](https://developers.google.com/workspace/gmail/api/auth/scopes) · [Workspace user data rules](https://developers.google.com/workspace/workspace-api-user-data-developer-policy)

## Beta review checklist for the document update

The sign-in request in apps/api/identity.ts uses openid and email. The separate connection in apps/api/google.ts offers gmail.modify, calendar.events.owned, contacts.readonly and drive.file. The document, report and offline features add no scopes. Confirm the exact production consent screen before submitting. The original three scopes cover sign-in and Gmail only.

- For Calendar, demonstrate creating and editing an event on a calendar you own. Read access alone cannot save an approved edit.
- For Contacts, demonstrate looking up an existing Google contact when composing. Local contact notes and corrections stay in Mailora. Google contact edits are unnecessary.
- For Drive, demonstrate a file explicitly made available to the app. Avoid requesting unrestricted Drive access.
- Demonstrate opening a synthetic PDF, reading it locally, opting into offline reading, deleting the copy and erasing a disposable workspace. Explain the difference between disconnecting and deletion.
- Have a reviewer open the public homepage, terms and privacy policy while signed out. Confirm the production project allows reviewer sign-in. Provide a current unlisted recording of the real consent flow. The existing rehearsal alone does not prove a production grant.
- Resolve the previous branding ownership issue in Verification Centre. Search Console ownership and OAuth approval are separate. Confirm the support contact, respond to Google and confirm any independent assessment requirements and costs before proceeding.

## Current connection update

Personal connection consent is separate from Google sign-in. Local file previews and task review request no Google permissions. The mobile export includes a message identifier, unread and starred flags and attachment count. Demonstrate deletion of the exported copy separately from sign-out. The public verification script checks the live legal and ownership pages only. A real Google consent recording, project access and Google's review still require the owner.

## Review for an open sign-up beta of 300 people

The live public site passed checks for its About, Privacy, Terms and Search Console file after the routing update. Sign-up remains open. Google controls approval for restricted scopes. The number of new users over the life of an unverified project can differ from the number of active users in one day. Check [Audience](https://console.cloud.google.com/auth/audience?project=mailora-agent) and [Verification Centre](https://console.cloud.google.com/auth/verification?project=mailora-agent) with the project owner account. If branding still shows the previous ownership issue after the waiting period, check the project owner is also a verified owner in Search Console, then request a review. Keep the verification file online.

The current Integrations screen offers all three optional connections. If retaining them, confirm the following descriptions against your real recording and include the matching permissions in Google Cloud.

- openid and email identify the signed-in account and ensure that Gmail belongs to the same workspace owner.
- calendar.events.owned lets users see and schedule events on their own primary calendar. Creating an event or saving an edit requires write access.
- contacts.readonly lets users look up names and email addresses for recipients. Mailora only reads Google contacts.
- drive.file lets users search and list details of files made available to the app. Mailora does not request a full Drive listing. Confirm that a file can actually be made available and demonstrated before submitting this permission.

The Google project owner must confirm the current console status, support address and real consent recording. No application was submitted and no paid assessment was ordered.
