export type GoogleStatus = {
  pending?: boolean;
  configured?: boolean;
  policyReviewed?: boolean;
  email?: string;
  scopes: string[];
  error?: string;
};

export function hasGmail(status?: GoogleStatus) {
  return status?.scopes?.includes("gmail") === true;
}

export function needsGmailConsent(status?: GoogleStatus) {
  return Boolean(
    (status?.email && !hasGmail(status)) ||
    /permission|authorization|reconnect/i.test(status?.error || ""),
  );
}

export function gmailIssue(status: GoogleStatus, outcome: string | null) {
  const messages: Record<string, string> = {
    denied:
      "Google returned access_denied. If you cancelled, you can start again. If Google showed Access blocked (403), Mailora needs approval before this account can connect. Syncing again cannot change that decision.",
    admin:
      "Your Google Workspace administrator must approve Mailora’s Gmail access before you can connect.",
    organization:
      "This Google app is restricted to its own organization. Contact the Mailora operator to check the app audience.",
    provider:
      "Google returned an authorization error. Contact the Mailora operator with the error name only.",
    unavailable:
      "Google authorization is temporarily unavailable. Try again later.",
    permissions:
      "Google did not grant Gmail access. Select the Gmail permission on the Google consent screen and continue.",
    offline:
      "Google did not issue permission for background access. Reconnect Gmail and approve access for the same account.",
    expired:
      "This connection link expired or was already used. Start a new connection here.",
    browser:
      "Mailora could not verify the browser that started the connection. Complete the Google steps in the same browser and profile.",
    exchange:
      "Google could not complete the authorization exchange. Start a fresh connection here.",
    identity:
      "Google could not verify the signed-in account. Try connecting again.",
    account:
      "The Google account you chose differs from your Mailora account. Reconnect using the same account.",
    profile:
      "Mailora could not open your Gmail mailbox. Check that this account has Gmail enabled.",
    save: "Mailora could not save the connection. Please retry or contact support if this repeats.",
  };
  if (outcome && Object.hasOwn(messages, outcome)) return messages[outcome];
  if (status.pending && !hasGmail(status))
    return "Mailora has not received Gmail permission from Google. If Google showed Access blocked (403), approval is needed before Gmail can connect. Otherwise, finish in the original tab and check access again.";
}
