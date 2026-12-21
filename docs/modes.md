# Personal modes

Under Settings choose a mode, edit its preferences and select **Save and activate**. Each profile remembers its own keywords, deadline horizon and quiet hours. Switching profiles before saving discards unsaved changes.

The Command Center shows up to five matching active tasks from the 200 most recent work records. Matching uses case-insensitive phrases in task titles or details, or an approaching deadline including overdue work. A zero-hour horizon disables date matching. Earlier due dates appear first. Quiet hours follow the selected time zone, include their start and exclude their end. Equal endpoints mute all day. Do Not Disturb always mutes this panel.

These in-app reminders do not send push notifications, change agent permissions, pause work or suppress sensitive review requests. Dates on task links follow the browser clock. The underlying task list remains accessible.

Authenticated GET `/api/modes` returns the active name, eight profiles, quiet status and alerts. POST the complete selected profile to the same endpoint to save and activate it. Profile fields are `name`, `keywords` (comma-separated), `hours` (0–168), `zone` (IANA), `quiet` (boolean), `start` and `end` (24-hour HH:mm). The owner’s encrypted records store preferences. The audit entry omits keywords.

Run `npx vitest run --root . tests/modes.test.ts` for quiet-hour boundaries, task selection and input validation.
