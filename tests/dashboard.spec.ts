import { expect, test } from "@playwright/test";

test("energy overview supports country filter and reset", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Energy Overview" })).toBeVisible();
  await page.getByRole("button", { name: "Sweden" }).first().click();
  await expect(page.getByText("Sweden view")).toBeVisible();
  await page.getByRole("button", { name: "Reset" }).click();
  await expect(page.getByText("Sweden view")).not.toBeVisible();
});


test("sidebar remains visible across dashboard pages", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("navigation", { name: "Dashboards" })).toBeVisible();
  await page.getByRole("link", { name: "Market" }).click();
  await expect(page.getByRole("heading", { name: "Markets & Prices" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Dashboards" })).toBeVisible();
});

test("generation, consumption and hydro dashboards remain navigable", async ({ page }) => {
  await page.goto("/dashboards/generation");
  await expect(page.getByRole("heading", { name: "Generation & Production" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Dashboards" })).toBeVisible();

  await page.goto("/dashboards/consumption");
  await expect(page.getByRole("heading", { name: "Consumption & Demand" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Dashboards" })).toBeVisible();

  await page.goto("/dashboards/hydro");
  await expect(page.getByRole("heading", { name: "Hydro & Storage" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Dashboards" })).toBeVisible();
});
