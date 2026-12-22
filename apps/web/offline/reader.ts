import { unlock, slot, eraseOffline } from "./store";
const form = document.querySelector("form")!,
  input = document.querySelector("input")!,
  status = document.querySelector("p")!,
  list = document.querySelector("main")!,
  button = document.getElementById("lock")!;
let epoch = 0;
function lock() {
  epoch++;
  form.reset();
  list.replaceChildren();
  button.hidden = true;
  form.hidden = !localStorage.getItem(slot);
  status.textContent = form.hidden
    ? "No saved messages on this device."
    : "Enter your offline passphrase.";
}
button.onclick = lock;
window.addEventListener("storage", (e) => {
  if (!e.key || e.key === slot) lock();
});
window.addEventListener("pagehide", lock);
document.addEventListener("visibilitychange", () => {
  if (document.hidden) lock();
});
document.getElementById("remove")!.onclick = () => {
  eraseOffline();
  lock();
};
lock();
form.onsubmit = async (e) => {
  e.preventDefault();
  const attempt = ++epoch;
  const pass = input.value;
  form.reset();
  try {
    const mail = await unlock(pass, localStorage.getItem(slot)!);
    if (attempt !== epoch) return;
    form.hidden = true;
    button.hidden = false;
    status.textContent = "Read-only snapshot · " + mail.length + " messages";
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
    }
  } catch {
    if (attempt === epoch)
      status.textContent = "Unable to unlock. Check your passphrase.";
  }
};
