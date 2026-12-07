import { expect, test } from "@playwright/test";

test("energy overview supports country filter, search, and reset", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Energy Overview" })).toBeVisible();
  await page.getByRole("button", { name: "Sweden" }).first().click();
  await expect(page.getByText("Sweden view")).toBeVisible();
  await page.getByRole("button", { name: "Reset" }).click();
  await expect(page.getByText("Sweden view")).not.toBeVisible();

  await page.getByRole("textbox", { name: /search assets and events/i }).fill("DK1");
  await expect(page.getByText("Interconnector capacity reduced")).toBeVisible();
  await page.getByRole("button", { name: /interconnector capacity reduced/i }).click();
  await expect(page.getByRole("region", { name: /incident details for interconnector capacity reduced/i })).toBeVisible();
  await page.getByRole("button", { name: /inspect DK1–DE on map/i }).click();
  await expect(page.getByRole("region", { name: /interconnector details for DK1–DE/i })).toBeVisible();
  await page.getByRole("button", { name: /close interconnector details/i }).click();
  await page.getByRole("button", { name: /close incident details/i }).click();
  await page.getByRole("textbox", { name: /search assets and events/i }).fill("");

  await page.getByRole("button", { name: /NO2 to GB interconnector/i }).click();
  await expect(page.getByRole("region", { name: /interconnector details for NO2–GB/i })).toBeVisible();
  await expect(page.getByRole("progressbar", { name: /capacity utilization/i })).toBeVisible();
  await page.getByRole("button", { name: "7D history" }).click();
  await expect(page.getByRole("button", { name: "7D history" })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: /close interconnector details/i }).click();
  await expect(page.getByRole("region", { name: /interconnector details for NO2–GB/i })).not.toBeVisible();
});

test("sidebar, settings data health, and live market/weather routes work end-to-end", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("navigation", { name: "Dashboards" })).toBeVisible();
  await page.getByRole("button", { name: "Settings" }).click();
  await expect(page.getByText("Data health")).toBeVisible();

  await page.getByRole("navigation", { name: "Dashboards" }).getByRole("link", { name: "Market" }).click();
  await expect(page.getByRole("heading", { name: "Markets & Prices" })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText("SE1–SE4 live bidding zone comparison")).toBeVisible({ timeout: 15_000 });
  await page.getByRole("button", { name: "Hourly" }).click();
  await expect(page.getByRole("button", { name: "Hourly" })).toHaveAttribute("aria-pressed", "true");

  await page.goto("/dashboards/weather");
  await expect(page.getByRole("heading", { name: "Weather & Renewable Forecasts" })).toBeVisible();
});

test("all analytical dashboards navigate cleanly with granularity, severity, and drill-down controls", async ({ page }) => {
  await page.goto("/dashboards/generation");
  await expect(page.getByRole("heading", { name: "Generation & Production" })).toBeVisible();
  await page.getByRole("button", { name: "Monthly" }).click();
  await expect(page.getByRole("img", { name: /generation monthly trend/i })).toBeVisible();

  await page.goto("/dashboards/consumption");
  await expect(page.getByRole("heading", { name: "Consumption & Demand" })).toBeVisible();

  await page.goto("/dashboards/hydro");
  await expect(page.getByRole("heading", { name: "Hydro & Storage" })).toBeVisible();
  await expect(page.getByText("NO1–NO5 Fjords")).toBeVisible();

  await page.goto("/dashboards/grid");
  await expect(page.getByRole("heading", { name: "Grid & Interconnectors" })).toBeVisible();

  await page.goto("/dashboards/assets");
  await expect(page.getByRole("heading", { name: "Infrastructure & Assets" })).toBeVisible();

  await page.goto("/dashboards/incidents");
  await expect(page.getByRole("heading", { name: "Energy Incidents & System Disruptions" })).toBeVisible();
  await page.getByRole("button", { name: "S2", exact: true }).click();
  await page.getByText(/SE3 Hydro/).click();
  await expect(page.getByRole("region", { name: "Drill-down detail" })).toBeVisible();

  await page.goto("/dashboards/risk");
  await expect(page.getByRole("heading", { name: "System Analysis & Risk" })).toBeVisible();
});
