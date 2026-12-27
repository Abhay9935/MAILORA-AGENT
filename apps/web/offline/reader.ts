import { unlock, slot, eraseOffline } from "./store";
const form = document.querySelector("form")!,
  input = document.querySelector("input")!,
  status = document.querySelector("p")!,
  list = document.querySelector("main")!,
  remove = document.getElementById("remove")!,
  submit = form.querySelector("button")!,
  button = document.getElementById("lock")!;
let epoch = 0;
function lock() {
  epoch++;
  form.reset();
  list.replaceChildren();
  button.hidden = true;
  submit.disabled = false;
  input.disabled = false;
  input.removeAttribute("aria-invalid");
  form.hidden = remove.hidden = true;
  try {
    if (localStorage.getItem(slot)) form.hidden = remove.hidden = false;
    status.textContent = form.hidden
      ? "No saved messages on this device."
      : "Unlock your read-only copy. Switching apps or tabs locks it again.";
  } catch {
    status.textContent =
      "Browser storage is unavailable. Check your privacy settings.";
  }
}
button.onclick = () => {
  lock();
  input.focus();
};
window.addEventListener("storage", (e) => {
  if (!e.key || e.key === slot) lock();
});
window.addEventListener("pagehide", lock);
document.addEventListener("visibilitychange", () => {
  if (document.hidden) lock();
});
remove.onclick = () => {
  if (
    !confirm(
      "Remove the saved copy from this browser? This leaves Gmail and downloaded files unchanged.",
    )
  )
    return;
  eraseOffline();
  lock();
  if (!remove.hidden)
    status.textContent = "Could not remove the copy. Check browser storage.";
  else document.querySelector("a")?.focus();
};
lock();
form.onsubmit = async (e) => {
  e.preventDefault();
  if (submit.disabled) return;
  submit.disabled = input.disabled = true;
  status.textContent = "Unlocking saved messages…";
  const attempt = ++epoch;
  const pass = input.value;
  form.reset();
  try {
    const mail = await unlock(pass, localStorage.getItem(slot)!);
    if (attempt !== epoch) return;
    form.hidden = true;
    button.hidden = false;
    button.focus();
    const search = document.createElement("input");
    search.type = "search";
    search.setAttribute("aria-label", "Search saved messages");
    search.placeholder = "Search saved messages";
    search.autocomplete = "off";
    list.appendChild(search);
    const entries: HTMLDetailsElement[] = [];
    function filterSaved() {
      const term = search.value.trim().toLowerCase();
      let matches = 0;
      for (const entry of entries) {
        entry.hidden = !entry.textContent.toLowerCase().includes(term);
        if (!entry.hidden) matches++;
      }
      status.textContent = term
        ? matches + " of " + entries.length + " saved messages"
        : "Read-only snapshot · " +
          entries.length +
          (entries.length === 1 ? " message" : " messages");
    }
    for (const m of mail) {
      const item = document.createElement("details"),
        title = document.createElement("summary"),
        body = document.createElement("p");
      title.textContent = m.subject || "(No subject)";
      body.textContent =
        m.from + " · " + new Date(m.date).toLocaleString() + "\n\n" + m.body;
      item.appendChild(title);
      item.appendChild(body);
      list.appendChild(item);
      entries.push(item);
    }
    search.oninput = filterSaved;
    filterSaved();
  } catch {
    if (attempt === epoch) {
      lock();
      status.textContent = "Unable to unlock. Check your passphrase.";
      input.setAttribute("aria-invalid", "true");
      input.focus();
    }
  }
};
