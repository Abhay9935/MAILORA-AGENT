import { expect, it } from "vitest";
import { seal, open, type Env } from "../apps/api/shared";
it("protects content and binds ciphertext to its record", async () => {
  const env = { KEY: btoa("x".repeat(32)) } as Env;
  const value = { body: "Private ✉".repeat(2000) };
  const data = await seal(env, "mail", "a", value);
  expect(data).not.toContain("Private");
  expect(await open(env, "mail", "a", data)).toEqual(value);
  expect(await seal(env, "mail", "a", value)).not.toEqual(data);
  await expect(open(env, "mail", "b", data)).rejects.toThrow();
});
