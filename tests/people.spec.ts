import { expect, test } from "@playwright/test";

test("contact search and merging preserve each address and review policy", async ({
  page,
  baseURL,
}) => {
  test.setTimeout(90000);
  expect(baseURL).toBe("http://127.0.0.1:8787");
  expect(process.env.TEST_STORE).toMatch(/^\.wrangler\/e2e-/);
  await page.setViewportSize({ width: 390, height: 844 });
  const login = await page.request.post("/api/login", {
    headers: { Origin: baseURL! },
    data: { password: process.env.TEST_PASSWORD },
  });
  expect(login.ok()).toBe(true);
  await page.goto("/#Contacts");
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const choice = page.getByLabel("Contact history");
  const notes = page.getByLabel("Private notes");
  const groups = page.getByLabel("Groups (comma separated)");
  const save = async (email: string) => {
    const updated = page.waitForResponse(
      (r) => r.url().endsWith("/api/people") && r.request().method() === "POST",
    );
    await button("Save contact").click();
    expect((await updated).ok()).toBe(true);
    await expect(choice).toHaveValue(email, { timeout: 15000 });
  };
  for (const [email, tag, note] of [
    ["office@example.org", "College", "Wed mornings"],
    ["home@example.org", "Study", "Thurs afternoons"],
  ]) {
    await button("Add contact").click();
    await page.getByLabel("email", { exact: true }).fill(email);
    await groups.fill(tag);
    await notes.fill(note);
    if (tag === "College")
      await page.getByLabel("Require review of new task proposals").check();
    await save(email);
    await expect(
      page.getByRole("article").filter({ hasText: email }),
    ).toContainText(note);
  }
  const search = page.getByLabel("Search communication history");
  await search.fill("wed mornings");
  await expect(choice.locator("option")).toHaveCount(2);
  await expect(choice).toContainText("office@example.org");
  await search.fill("");
  await page.getByLabel("Filter contact group").selectOption("study");
  await expect(choice.locator("option")).toHaveCount(2);
  await choice.selectOption("home@example.org");
  await button("Edit preferences").click();
  await page.getByText("Merge notes and groups from another profile").click();
  await page.getByLabel("Source profile").selectOption("office@example.org");
  await button("Combine details").click();
  await expect(notes).toHaveValue("Thurs afternoons\n\nWed mornings");
  await expect(groups).toHaveValue("study, college");
  await expect(
    page.getByLabel("Require review of new task proposals"),
  ).not.toBeChecked();
  await save("home@example.org");
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
  await page.goto("/#Relationship%20Graph");
  await page.getByRole("button", { name: /office@example.org/ }).press("Enter");
  await button("Edit preferences").click();
  await expect(notes).toHaveValue("Wed mornings");
  await expect(
    page.getByLabel("Require review of new task proposals"),
  ).toBeChecked();
  for (const email of ["office@example.org", "home@example.org"]) {
    if (email.startsWith("home")) {
      await choice.selectOption(email);
      await button("Edit preferences").click();
    }
    page.once("dialog", (d) => d.accept());
    await button("Remove profile").click();
    await expect(choice).not.toContainText(email, { timeout: 15000 });
  }
});
