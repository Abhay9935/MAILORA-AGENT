import { expect, it } from "vitest";
import { readRows } from "../apps/web/integrations/files";
it("extracts seven common export formats as plain text", () => {
  expect(
    readRows("GitHub", "issues.json", '[{"number":5,"title":"Review"}]'),
  ).toEqual(["#5 · Review"]);
  expect(
    readRows("Slack", "day.json", '[{"user":"A","text":"<b>Meet</b>"}]'),
  ).toEqual(["A · <b>Meet</b>"]);
  expect(
    readRows(
      "Outlook",
      "calendar.ics",
      "BEGIN:VEVENT\nSUMMARY:Project\n  update\nEND:VEVENT",
    ),
  ).toEqual(["Project update"]);
  expect(
    readRows("Outlook", "messages.csv", 'Subject,Body\r\n"Hello, team",secret'),
  ).toEqual(["Hello, team"]);
  expect(
    readRows("Zoom", "meetings.csv", "Meeting Topic,ID\nStandup,123"),
  ).toEqual(["Standup"]);
  expect(readRows("Notion", "page.md", "# Title\n- Fix")).toEqual([
    "Title",
    "Fix",
  ]);
  expect(readRows("Notion", "export.csv", "ID,Name\n1,Task")).toEqual(["Task"]);
  expect(
    readRows(
      "WhatsApp",
      "_chat.txt",
      "[12/12/24, 12:30:44] Mo: Hello\nthere\n12/12/24, 12:31 - Jo: Hi",
    ),
  ).toEqual(["Mo · Hello there", "Jo · Hi"]);
  expect(
    readRows(
      "Telegram",
      "result.json",
      JSON.stringify({
        messages: [
          { type: "message", from: "Sam", text: ["Hi ", { text: "Alex" }] },
        ],
      }),
    ),
  ).toEqual(["Sam · Hi Alex"]);
});
it("rejects empty, mismatched and oversized exports and limits previews", () => {
  expect(() => readRows("Slack", "bad.json", "null")).toThrow();
  expect(() =>
    readRows("Outlook", "test.csv", "Email,Password\na,b"),
  ).toThrow();
  expect(() => readRows("Notion", "large.md", "x".repeat(2100000))).toThrow();
  expect(readRows("Notion", "many.md", "one\n".repeat(501))).toHaveLength(500);
});
