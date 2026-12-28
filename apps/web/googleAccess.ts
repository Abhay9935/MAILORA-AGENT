export type GoogleStatus = {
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
