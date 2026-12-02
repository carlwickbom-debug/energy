import { expect, test } from "@playwright/test";

test("energy overview supports country filter and reset", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Energy Overview" })).toBeVisible();
  await page.getByRole("button", { name: "Sweden" }).first().click();
  await expect(page.getByText("Sweden view")).toBeVisible();
  await page.getByRole("button", { name: "Reset" }).click();
  await expect(page.getByText("Sweden view")).not.toBeVisible();
});
