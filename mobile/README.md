# Mailora Reader

This Android and iOS prototype reads an encrypted snapshot you select. It supports search, an offline filter and highlights for possible requests, plain text and automatic locking when the app leaves the foreground. Live Gmail, web account settings, attachments and sending stay in the browser. The reader never asks for a Google password or OAuth token.

## Local check

Use Node 24 in this directory. Run `npm ci`, then `node check.mjs` and `npm run bundle`. The last command exports Android and iOS JavaScript bundles. Local Android builds need Android Studio, the Android SDK and a compatible JDK. Run `npm run android` with an emulator. Local iOS builds need a Mac with Xcode, CocoaPods and a simulator. Run `npm run ios` there. No Expo cloud build or store account is used by the bundle check.

## Test with sample mail

1. Open Smart Inbox → Offline reading in a private browser. Use a disposable test mailbox.
2. Choose the encrypted download option, enter a separate passphrase of at least 14 characters and save. Store the JSON file privately.
3. Choose the file in the reader. First test an incorrect passphrase. Then use the correct one and check a sender, subject, non-English text and search.
4. Switch apps and return. Confirm the passphrase is required again. Check operating system screenshots and file cache behavior on a physical device before using personal mail.
5. Delete the exported file on every device. Browser sign-out only removes the copy in browser storage.

The prototype has no passphrase recovery. Device tests, native installers, signing and store publication are pending.

The reader now supports unread, starred and attachment filters on new encrypted exports, date sorting and a link back to the selected message in the web inbox. The link requires a signed-in browser with the right mailbox and a cached message. Older exports only support All. Run npx expo prebuild --no-install to regenerate native project files. Native builds need their platform tools. The source archive is not an installer.
