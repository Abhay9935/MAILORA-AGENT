import { z } from "zod";
import { randomBytes } from "node:crypto";
export function initial(origin) {
  return schema.parse({
    ORIGIN: origin,
    ADMIN_PASSWORD: randomBytes(24).toString("base64url"),
    KEY: randomBytes(32).toString("base64"),
    GOOGLE_POLICY_REVIEWED: "false",
    MS_POLICY_REVIEWED: "false",
    AI_TERMS_VERIFIED: "no",
  });
}
export const schema = z
  .strictObject({
    ORIGIN: z.string().regex(/^https:\/\/mailos\.[a-z0-9-]+\.workers\.dev$/),
    OWNER_EMAIL: z.email().optional(),
    GOOGLE_CLIENT_ID: z
      .string()
      .endsWith(".apps.googleusercontent.com")
      .optional(),
    GOOGLE_CLIENT_SECRET: z.string().min(1).optional(),
    ADMIN_PASSWORD: z.string().min(16),
    KEY: z.base64().refine((key) => Buffer.from(key, "base64").length === 32),
    MS_CLIENT_ID: z.string().optional(),
    MS_CLIENT_SECRET: z.string().optional(),
    MS_POLICY_REVIEWED: z.enum(["true", "false"]).optional(),
    GOOGLE_POLICY_REVIEWED: z.enum(["true", "false"]),
    AI_TERMS_VERIFIED: z.enum(["yes", "no"]),
  })
  .refine((s) =>
    s.GOOGLE_POLICY_REVIEWED === "true"
      ? !!(s.OWNER_EMAIL && s.GOOGLE_CLIENT_ID && s.GOOGLE_CLIENT_SECRET)
      : !(
          s.OWNER_EMAIL ||
          s.GOOGLE_CLIENT_ID ||
          s.GOOGLE_CLIENT_SECRET ||
          s.AI_TERMS_VERIFIED === "yes"
        ),
  )
  .refine((s) =>
    s.MS_POLICY_REVIEWED === "true"
      ? !!(s.MS_CLIENT_ID && s.MS_CLIENT_SECRET)
      : !(s.MS_CLIENT_ID || s.MS_CLIENT_SECRET),
  );
