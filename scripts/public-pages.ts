// Static pages stay readable before login, with scripts disabled and no API calls.
// The renderer accepts only these checked-in strings, never request parameters.
const pages = {
  about: [
    "About MailOS",
    `
 <p class="lead">Read and organize email, turn messages into tasks and review suggested replies in one private workspace.</p>
 <h2>Who can use this workspace?</h2>
 <p>This edition of MailOS is for the owner of a dedicated installation. It does not offer public registration. Sign in with your owner password and connect a mailbox separately in Integrations.</p>
 <h2>How email is used</h2>
 <p>MailOS reads authorized messages to show conversations, find important work and suggest next steps. The owner can organize messages, create drafts, schedule delivery and approve follow-ups. Scheduled work runs on Cloudflare even after the browser closes.</p>
 <p>Rules can organize work without an AI model. The optional local companion handles supported document and model requests. Cloud inference requires separate consent. Check suggested text and recipients before sending.</p>
 <p>Review <a href="/permissions">requested permissions</a> and the <a href="/privacy">privacy policy</a> before connecting an account.</p>`,
  ],
  privacy: [
    "Privacy policy",
    `
 <p>This policy describes the single-owner MailOS installation. Its operator controls access, hosting, encryption keys and erasure. Contact the installation operator about your data or to request deletion.</p>
 <h2>Data and purpose</h2>
 <p>MailOS reads authorized Gmail headers, message text, labels and attachment metadata for inbox display, search, triage and follow-ups. Attachments are retrieved on request. Drafts and scheduled messages may include files. Optional features use calendar events, contact names and addresses or metadata for Drive files available to the app. Additional mailbox content is retrieved on demand.</p>
 <h2>Processing and transfer</h2>
 <p>Cloudflare runs the Worker and stores records in D1. The Worker can decrypt grants, message content, saved preferences, drafts, prompts and private records. Identifiers, timestamps, job states and counters may be visible to administrators. Selected work can be sent to the paired computer. Local inference still uses the hosted service for transport and storage. With explicit consent, eligible prompts, excerpts and preferences can go to Cloudflare Workers AI. MailOS does not sell this information, use it for advertising or train general-purpose models on it.</p>
 <p>Use and transfer of Google API data must adhere to the <a href="https://developers.google.com/terms/api-services-user-data-policy">Google API Services User Data Policy</a>, including Limited Use requirements. The operator must review Google Workspace and processing terms before connecting data.</p>
 <h2>Storage and removal</h2>
 <p>Sessions expire after 12 hours. Scheduled cleanup removes assistant jobs after 24 hours and audit and decision events after 90 days. Outages can delay cleanup. Primary cached mail and derived records can persist until erased. Disconnect in Integrations and remove access in <a href="https://myaccount.google.com/connections">Google Account connections</a>. Disconnection alone leaves cached data.</p>
 <p>Pause processing, wait for active work to finish, revoke other connections, export wanted records under Security and erase the workspace there. Erasure affects this entire installation. It does not erase provider mail, aggregate counters, platform backups or files already downloaded. Backup retention is controlled by the provider.</p>
 <p>Public app assets are cached. Opt-in device drafts and selected email text stay encrypted locally after sign-out. Remove local copies on each device. Exports are unencrypted. Push providers can observe delivery timing. Disable alerts separately before removing the app.</p>`,
  ],
  permissions: [
    "Google permissions",
    `
 <p>The owner password signs you in to this installation. Connecting Google separately is optional. MailOS does not request Google identity scopes for owner login.</p>
 <h2>Primary Gmail</h2>
 <p><code>gmail.modify</code> lets you read and organize messages, change labels, manage drafts and send mail. MailOS has no permanent Gmail deletion command. Disconnecting stops future use of the grant.</p>
 <h2>Optional features</h2>
 <ul>
 <li><code>calendar.events.owned</code> reads the primary calendar for conflicts and lets you create or edit events. Changes can notify guests.</li>
 <li><code>contacts.readonly</code> looks up names and addresses for contact selection.</li>
 <li><code>drive.file</code> lists metadata for files available to this app. It does not provide a complete Drive listing.</li>
 <li><code>gmail.readonly</code> supports a separate, read-only additional Gmail connection. Its messages are retrieved on demand.</li>
 </ul>
 <p>Leave extras off if you do not use them. Disconnect and remove the grant in <a href="https://myaccount.google.com/connections">Google Account connections</a> before reconnecting with fewer permissions. Removing access may affect other connections under the same Google client.</p>`,
  ],
  terms: [
    "Terms of use",
    `
 <p>This private installation is for the authorized owner. Connect only accounts you control or have permission to use. Keep your sign-in, devices and exports secure. Do not share the workspace or use it to send unsolicited messages.</p>
 <h2>Review and control</h2>
 <p>You control which actions are authorized. Verify recipients, attachments, generated text and proposed decisions. Suggestions may be inaccurate. A queued send can be cancelled before dispatch. Delivered mail cannot be recalled by MailOS. Pausing processing cannot stop requests already in flight.</p>
 <h2>Availability and leaving</h2>
 <p>Provider outages, authorization expiry and free quotas may delay processing. Keep independent backups. You can disconnect accounts and stop using the service. Read the <a href="/privacy">privacy policy</a> for retention and removal steps. Contact the installation operator for support.</p>`,
  ],
  help: [
    "Help and FAQ",
    `
 <h2>Why is my inbox empty?</h2><p>Check Integrations for the primary connection and its last sync. Check the dashboard for a pause, expired grant or a deferred job. Read-only additional accounts appear in Unified Inbox.</p>
 <h2>Can I work offline?</h2><p>Open Device while signed in. Enable offline drafts with a separate passphrase and explicitly choose any email text for offline reading. Save drafts before closing. Reconnect, unlock and wait for zero pending changes. These drafts never send automatically.</p>
 <h2>How do I stop an action?</h2><p>Use Pause to stop new processing. Check Outbox to cancel a queued delivery. If a send is uncertain, check Sent before attempting another delivery.</p>
 <h2>How do I report an issue?</h2><p>Tell the installation operator which screen, browser and steps produced the error. Exclude passwords, message content, account addresses, attachments and tokens.</p>`,
  ],
} as const;
export function publicPages() {
  const nav = Object.entries(pages)
    .map(([route, [title]]) => `<a href="/${route}">${title}</a>`)
    .join(" ");
  return Object.entries(pages).map(([route, [title, body]]) => ({
    fileName: route + ".html",
    source: `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title} · MailOS</title>
 <style>body{margin:auto;padding:clamp(18px,5vw,60px);max-width:46rem;background:#0b0d12;color:#eef1fa;font:17px/1.65 system-ui;overflow-wrap:anywhere}a{color:#88dff3;text-underline-offset:4px}header,nav{display:flex;flex-wrap:wrap;gap:1rem;align-items:center}header{justify-content:space-between}nav{padding-top:1rem;border-top:1px solid #59617d}a{padding:8px 0}main{margin:3rem 0}h1,h2{line-height:1.2}h2{font-size:1.2rem;margin-top:2rem}.lead{font-size:1.3rem}code{color:#c9bfff}@media(prefers-color-scheme:light){body{color:#181a22;background:#fafbff}a,code{color:#4735ab}}</style></head>
 <body><header><strong>MailOS</strong><a href="/">Owner sign-in</a></header><main><h1>${title}</h1>${body}</main><nav aria-label="Information">${nav}</nav></body></html>`,
  }));
}
