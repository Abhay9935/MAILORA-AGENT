import { expect, test } from "vitest";
import { inFolder, matchesTerm } from "../apps/web/mailList";

test("snoozed mail stays in all mail and its custom labels but leaves the inbox", () => {
  const labels = ["INBOX", "Project"];
  expect(inFolder(labels, "INBOX", true)).toBe(false);
  expect(inFolder(labels, "INBOX", false)).toBe(true);
  for (const folder of ["ALL", "Project", "SNOOZED"])
    expect(inFolder(labels, folder, true)).toBe(true);
  expect(inFolder(labels, "SNOOZED", false)).toBe(false);
});

test("archive excludes active, sent, draft, spam and trashed messages", () => {
  for (const label of ["INBOX", "SENT", "DRAFT", "SPAM", "TRASH"])
    expect(inFolder(["STARRED", label], "ARCHIVE", false)).toBe(false);
  expect(inFolder(["STARRED"], "ARCHIVE", false)).toBe(true);
});

test("local filtering includes attachment names and copied recipients", () => {
  const message = {
    id: "x",
    threadId: "t",
    labels: [],
    date: 1,
    subject: "",
    from: "",
    to: "",
    cc: "Pat@example.org",
    body: "",
    attachments: [{ id: "a", name: "Proposal.PDF" }],
  };
  expect(matchesTerm(message, "proposal.pdf")).toBe(true);
  expect(matchesTerm(message, "pat")).toBe(true);
  expect(matchesTerm(message, "missing")).toBe(false);
});
