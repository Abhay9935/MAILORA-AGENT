import { expect, test } from "@playwright/test";
test("owner-only research setup rejects invalid sources and clears the secret input", async ({
  page,
  request,
  baseURL,
}) => {
  expect((await request.get("/api/connectors")).status()).toBe(401);
  const headers = { Origin: baseURL! };
  expect(
    (
      await page.request.post("/api/login", {
        headers,
        data: { password: process.env.TEST_PASSWORD },
      })
    ).ok(),
  ).toBe(true);
  const invalid = {
    action: "connect",
    target: "https://example.invalid",
    token: "invalid",
  };
  expect(
    (
      await page.request.post("/api/connectors/github", {
        headers: { Origin: "https://example.invalid" },
        data: invalid,
      })
    ).status(),
  ).toBe(403);
  await page.goto("/#Integrations");
  const section = page
    .locator("section")
    .filter({ has: page.getByRole("heading", { name: "Research sources" }) })
    .last();
  await expect(section.getByText("GitHub", { exact: true })).toBeVisible();
  const github = section.locator("details").filter({ hasText: "GitHub" });
  await github.locator("summary").click();
  await github.getByLabel("Issue or pull request").fill(invalid.target);
  const secret = github.getByLabel("Fine-grained personal access token");
  await expect(secret).toHaveAttribute("type", "password");
  await secret.fill(invalid.token);
  await github.getByText("Connect and read").click();
  await expect(github.getByRole("alert")).toContainText("resource ID format");
  await expect(secret).toHaveValue("");
  expect(await (await page.request.get("/api/connectors")).json()).toEqual([]);
  expect(
    (await page.request.post("/api/logout", { headers, data: {} })).ok(),
  ).toBe(true);
});
