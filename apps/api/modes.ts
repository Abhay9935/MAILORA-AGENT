import { Hono } from "hono";
import { z } from "zod";
import { audit, get, put, list, type ContextEnv } from "./shared";
import type { Item } from "./enginePolicy";

const names = [
  "Personal",
  "Exam",
  "Developer",
  "Business",
  "Vacation",
  "Do Not Disturb",
  "Focus",
  "Custom",
] as const;
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
export const preference = z.strictObject({
  name: z.enum(names),
  keywords: z.string().trim().max(250),
  hours: z.number().int().min(0).max(168),
  zone: z
    .string()
    .max(80)
    .refine((zone) => {
      try {
        new Intl.DateTimeFormat("en", { timeZone: zone });
        return true;
      } catch {
        return false;
      }
    }),
  start: time,
  end: time,
  quiet: z.boolean(),
});
export type Profile = z.infer<typeof preference>;
export type ModesResponse = {
  active: Profile["name"];
  profiles: Profile[];
  quiet: boolean;
  alerts: Array<Pick<Item, "title" | "id" | "due">>;
};
const defaults: Record<Profile["name"], [number, string]> = {
  Personal: [24, "urgent, appointment"],
  Exam: [72, "exam, assignment, homework, semester"],
  Developer: [24, "github, review, pull request, deployment"],
  Business: [48, "client, contract, meeting"],
  Vacation: [0, "emergency"],
  "Do Not Disturb": [0, ""],
  Focus: [2, "urgent"],
  Custom: [24, ""],
};
export function preset(name: Profile["name"]): Profile {
  const [hours, keywords] = defaults[name];
  return {
    name,
    keywords,
    hours,
    zone: "Asia/Kolkata",
    quiet: false,
    start: "22:00",
    end: "07:00",
  };
}

export function prioritize(p: Profile, items: Item[], at = Date.now()) {
  const now = new Intl.DateTimeFormat("en-GB", {
    timeZone: p.zone,
    hourCycle: "h23",
    hour: "2-digit",
    minute: "2-digit",
  }).format(at);
  const quiet =
    p.name === "Do Not Disturb" ||
    (p.quiet &&
      (p.start < p.end
        ? now >= p.start && now < p.end
        : now >= p.start || now < p.end));
  const words = p.keywords
    .toLowerCase()
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const alerts = quiet
    ? []
    : items
        .filter(
          (i) =>
            i.kind === "task" &&
            i.state === "active" &&
            ((p.hours > 0 &&
              i.due !== null &&
              i.due <= at + p.hours * 3600000) ||
              words.some((word) =>
                (i.title + " " + i.detail).toLowerCase().includes(word),
              )),
        )
        .sort(
          (a, b) =>
            (a.due ?? Infinity) - (b.due ?? Infinity) || b.created - a.created,
        )
        .slice(0, 5)
        .map(({ title, id, due }) => ({ title, id, due }));
  return { quiet, alerts };
}

const app = new Hono<ContextEnv>();
app.get("/modes", async (c) => {
  const active =
    (await get<Profile["name"]>(c.env, "modes", "active")) ?? "Personal";
  const profiles = await Promise.all(
    names.map(
      async (name) =>
        (await get<Profile>(c.env, "modes", name)) ?? preset(name),
    ),
  );
  const current = profiles.find((p) => p.name === active)!;
  const items = await list<Item>(c.env, "items", 200);
  return c.json({
    active,
    profiles,
    ...prioritize(current, items),
  } satisfies ModesResponse);
});
app.post("/modes", async (c) => {
  const p = preference.parse(await c.req.json());
  await put(c.env, "modes", p.name, p);
  await put(c.env, "modes", "active", p.name);
  await audit(c.env, "Priority notifications", "Updated dashboard preferences");
  return c.json({ ok: true });
});
export default app;
