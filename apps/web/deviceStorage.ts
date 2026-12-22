// Device preferences may be unavailable in restricted browser profiles.
// Never use this best-effort path for drafts.
export function preference(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
export function remember(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* Keep the in-memory setting. */
  }
}
export function sessionEnded() {
  remember("mailos.signed-out", crypto.randomUUID());
  try {
    sessionStorage.clear();
  } catch {
    /* Storage is disabled. */
  }
  location.replace("/");
  location.reload();
}

// Dashboard to assistant is a same-page navigation. No plaintext browser storage.
let pendingQuestion = "";
export function passQuestion(text: string) {
  pendingQuestion = text;
}
export function takeQuestion() {
  const value = pendingQuestion;
  pendingQuestion = "";
  return value;
}
