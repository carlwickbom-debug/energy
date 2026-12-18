import { expect, test } from "@playwright/test";

test("energy overview loads live telemetry, arrow inspector, and live REMIT UMM incidents", async ({ page }) => {
  test.setTimeout(60_000);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Energy Overview" })).toBeVisible();
  await expect(page.getByText("LIVE TELEMETRY")).toBeVisible({ timeout: 25_000 });
  await expect(page.getByText(/mock data|mock dataset/i)).toHaveCount(0);

  await page.getByRole("button", { name: "Sweden" }).first().click();
  await expect(page.getByText("Sweden view")).toBeVisible();
  await page.getByRole("button", { name: "Reset", exact: true }).click();
  await expect(page.getByText("Sweden view")).not.toBeVisible();

  // Clicking the arrow label button opens the detailed flow explanation inspector
  await page.getByRole("button", { name: /NO2 to GB interconnector/i }).click();
  const nslInspector = page.getByRole("region", { name: /interconnector details for NO2–GB/i });
  await expect(nslInspector).toBeVisible();
  await expect(nslInspector.locator(".inspector-explanation")).toContainText(/North Sea Link/i);
  await expect(nslInspector.locator(".inspector-y-axis")).toContainText(/Flow \((MW|GW)\)/);
  await expect(nslInspector.locator(".inspector-y-axis .chart-axis-ticks span")).toHaveCount(3);
  await expect(nslInspector.getByRole("progressbar", { name: /capacity utilization/i })).toBeVisible();
  await page.getByRole("button", { name: "7D history" }).click();
  await expect(page.getByRole("button", { name: "7D history" })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: /close interconnector details/i }).click();
  await expect(nslInspector).not.toBeVisible();

  // Clicking directly on the flow arrow curve opens that corridor's inspector
  await page.locator("[data-corridor-mid='SE1-SE2']").click({ force: true });
  const seInspector = page.getByRole("region", { name: /interconnector details for SE1–SE2/i });
  await expect(seInspector).toBeVisible();
  await expect(seInspector.locator(".inspector-explanation")).toContainText(/Swedish Cut 1/i);
  await page.getByRole("button", { name: /close interconnector details/i }).click();

  // Bidding zones visually display live prices, show hover tooltip, and open detailed price inspector on click
  const se3Zone = page.locator("[data-zone-id='SE3']");
  await expect(se3Zone).toBeVisible();
  await expect(se3Zone.locator(".reference-zone-price")).toContainText(/€/);
  await se3Zone.hover({ force: true });
  await expect(page.locator(".map-zone-hover-card")).toBeVisible();
  await expect(page.locator(".map-zone-hover-card")).toContainText(/€\/MWh/);
  await se3Zone.click({ force: true });
  const zoneInspector = page.getByRole("region", { name: /price details for bidding zone SE3/i });
  await expect(zoneInspector).toBeVisible();
  await expect(zoneInspector.locator(".inspector-explanation")).toContainText(/€\/MWh/);
  await expect(zoneInspector.getByRole("img", { name: /SE3 24-hour spot price curve/i })).toBeVisible({ timeout: 15_000 });
  await expect(zoneInspector.locator(".inspector-y-axis")).toContainText(/Spot \(€\/MWh\)/);
  await expect(zoneInspector.locator(".inspector-y-axis .chart-axis-ticks span")).toHaveCount(3);
  await page.getByRole("button", { name: /close zone price details/i }).click();
  await expect(zoneInspector).not.toBeVisible();

  // Overview main curve shows explicit Y-axis label and 4 gradings
  await expect(page.locator(".y-axis-col .chart-axis-title")).toContainText(/Power \((MW|GW)\)/);
  await expect(page.locator(".y-axis-col .chart-axis-ticks span")).toHaveCount(4);

  // Overview source mix items are clickable and open inline production details + deep link
  const mixButton = page.locator(".mix-list .mix-item-btn").first();
  await expect(mixButton).toBeVisible();
  await mixButton.click();
  const mixDetailCard = page.locator(".mix-detail-card");
  await expect(mixDetailCard).toBeVisible();
  await expect(mixDetailCard.getByRole("link", { name: /Inspect .* in Generation dashboard/i })).toBeVisible();

  // Map zoom controls expand/reset the regional map cleanly
  await expect(page.getByRole("button", { name: "Zoom in map" })).toBeVisible();
  await page.getByRole("button", { name: "Zoom in map" }).click();
  await expect(page.getByRole("button", { name: "Reset map zoom" })).toBeEnabled();
  await page.getByRole("button", { name: "Reset map zoom" }).click();

  const firstIncident = page.locator(".incidents-list .incident-item").first();
  await expect(firstIncident).toBeVisible({ timeout: 10_000 });
  await firstIncident.click();
  const drawer = page.locator(".incident-detail-drawer");
  await expect(drawer).toBeVisible();
  await expect(drawer.getByRole("link", { name: /open full incident report/i })).toBeVisible();
  await expect(drawer.getByText(/Production impact:/i)).toBeVisible();
  await page.getByRole("button", { name: /close incident details/i }).click();
});

test("sidebar, settings data health, and live market/weather routes work end-to-end", async ({ page }) => {
  test.setTimeout(60_000);
  await page.goto("/");
  await expect(page.getByRole("navigation", { name: "Dashboards" })).toBeVisible();
  // Clicking overview KPI card reveals system insight banner
  await page.locator(".kpi-grid .kpi-card-btn").first().click();
  await expect(page.getByRole("region", { name: "Overview widget details" })).toBeVisible();
  await page.getByRole("button", { name: /close overview widget details/i }).click();

  await page.getByRole("button", { name: "Settings" }).click();
  await expect(page.getByText("Data health")).toBeVisible();

  await page.getByRole("navigation", { name: "Dashboards" }).getByRole("link", { name: "Market" }).click();
  await expect(page.getByRole("heading", { name: "Markets & Prices" })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText("All bidding zones live comparison")).toBeVisible({ timeout: 20_000 });
  expect(await page.getByRole("combobox", { name: "Bidding zone" }).locator("option").count()).toBe(18);
  await page.locator(".market-kpi-card", { hasText: "Intraday swing" }).click();
  await expect(page.getByRole("region", { name: "Market insight detail" })).toBeVisible();
  await page.getByRole("button", { name: "Hourly" }).click();
  await expect(page.getByRole("button", { name: "Hourly" })).toHaveAttribute("aria-pressed", "true");

  await page.goto("/dashboards/weather");
  await expect(page.getByRole("heading", { name: "Weather & Renewable Forecasts" })).toBeVisible();
});

test("all analytical dashboards load live feeds with Y-axis labels and zero mock labels", async ({ page }) => {
  test.setTimeout(60_000);
  await page.goto("/dashboards/generation");
  await expect(page.getByRole("heading", { name: "Generation & Production" })).toBeVisible();
  await expect(page.locator(".telemetry-banner > span")).toHaveText("Live telemetry", { timeout: 15_000 });
  await expect(page.locator(".chart-y-axis .chart-axis-title")).toContainText(/Power \((MW|GW)\)/);
  await expect(page.locator(".chart-y-axis .chart-axis-ticks span")).toHaveCount(4);
  await expect(page.getByText(/mock/i)).toHaveCount(0);

  await page.goto("/dashboards/consumption");
  await expect(page.getByRole("heading", { name: "Consumption & Demand" })).toBeVisible();
  await expect(page.locator(".telemetry-banner > span")).toHaveText("Live telemetry", { timeout: 15_000 });
  await expect(page.locator(".chart-y-axis .chart-axis-title")).toContainText(/Demand \((MW|GW)\)/);
  await expect(page.locator(".chart-y-axis .chart-axis-ticks span")).toHaveCount(4);
  await expect(page.getByText(/mock/i)).toHaveCount(0);

  await page.goto("/dashboards/hydro");
  await expect(page.getByRole("heading", { name: "Hydro & Storage" })).toBeVisible();
  await expect(page.locator(".telemetry-banner > span")).toHaveText("Live NVE & Statnett", { timeout: 15_000 });
  await expect(page.getByText(/NO1 · Østlandet/)).toBeVisible({ timeout: 15_000 });
  await expect(page.locator(".chart-y-axis .chart-axis-title")).toBeVisible();
  await expect(page.locator(".chart-y-axis .chart-axis-ticks span")).toHaveCount(4);
  await expect(page.getByText(/mock/i)).toHaveCount(0);

  await page.goto("/dashboards/grid");
  await expect(page.getByRole("heading", { name: "Grid & Interconnectors" })).toBeVisible();
  await expect(page.locator(".telemetry-banner > span")).toHaveText("Live telemetry", { timeout: 15_000 });
  await expect(page.locator(".chart-y-axis .chart-axis-title")).toBeVisible();
  await expect(page.locator(".chart-y-axis .chart-axis-ticks span")).toHaveCount(4);
  await expect(page.getByText(/mock/i)).toHaveCount(0);

  await page.goto("/dashboards/assets");
  await expect(page.getByRole("heading", { name: "Infrastructure & Assets" })).toBeVisible();
  await expect(page.locator(".telemetry-banner > span")).toHaveText("Live telemetry", { timeout: 15_000 });
  await expect(page.locator(".chart-y-axis .chart-axis-title")).toBeVisible();
  await expect(page.locator(".chart-y-axis .chart-axis-ticks span")).toHaveCount(4);
  await expect(page.getByText(/mock/i)).toHaveCount(0);

  await page.goto("/dashboards/incidents");
  await expect(page.getByRole("heading", { name: "Energy Incidents & System Disruptions" })).toBeVisible();
  await expect(page.locator(".telemetry-banner > span")).toHaveText("Live telemetry", { timeout: 15_000 });
  await expect(page.locator(".inc-y-axis .chart-axis-title")).toContainText(/Unavail\. \((MW|GW)\)/);
  await expect(page.locator(".inc-y-axis .chart-axis-ticks span")).toHaveCount(4);
  await expect(page.getByText(/mock/i)).toHaveCount(0);

  await page.goto("/dashboards/risk");
  await expect(page.getByRole("heading", { name: "System Analysis & Risk" })).toBeVisible();
  await expect(page.locator(".telemetry-banner > span")).toHaveText("Live telemetry", { timeout: 15_000 });
  await expect(page.locator(".chart-y-axis .chart-axis-title")).toBeVisible();
  await expect(page.locator(".chart-y-axis .chart-axis-ticks span")).toHaveCount(4);
  await expect(page.getByText(/mock/i)).toHaveCount(0);
});

test("live grid security ticker displays urgent telemetry across routes with controls", async ({ page }) => {
  await page.goto("/");
  const ticker = page.getByRole("region", { name: "Live grid security notices" });
  await expect(ticker).toBeVisible();
  await expect(ticker.getByText("GRID SECURITY", { exact: true })).toBeVisible();
  await expect(ticker.locator(".ticker-freq")).toContainText(/Hz/i, { timeout: 15_000 });

  const noticeButton = ticker.locator(".ticker-item").first();
  if ((await noticeButton.count()) > 0) {
    const pauseBtn = ticker.getByRole("button", { name: /pause notice ticker/i });
    if ((await pauseBtn.count()) > 0) {
      await pauseBtn.click();
      await expect(ticker.getByRole("button", { name: /resume notice ticker/i })).toBeVisible();
    }
    await ticker.locator(".ticker-item").first().click();
    await expect(ticker.locator(".ticker-drawer")).toBeVisible();
    await ticker.getByRole("button", { name: /close notice details/i }).click();
    await expect(ticker.locator(".ticker-drawer")).not.toBeVisible();
  }

  await page.goto("/dashboards/markets");
  await expect(page.getByRole("region", { name: "Live grid security notices" })).toBeVisible();
});

test("overview, generation, consumption, and hydro granularities update real metrics and axis labels", async ({ page }) => {
  test.setTimeout(60_000);
  // 1. Overview (/) — 1H, 24H, 7D, 30D
  await page.goto("/");
  await expect(page.getByText("LIVE TELEMETRY")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole("heading", { name: "Generation & consumption · 24H" })).toBeVisible();

  await page.getByRole("button", { name: "1H", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Generation & consumption · 1H" })).toBeVisible({ timeout: 15_000 });
  await page.getByRole("button", { name: "7D", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Generation & consumption · 7D" })).toBeVisible({ timeout: 20_000 });
  await expect(page.locator(".x-labels span").first()).not.toHaveText("Syncing");
  await page.getByRole("button", { name: "30D", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Generation & consumption · 30D" })).toBeVisible({ timeout: 25_000 });

  // 2. Generation & Consumption — 7D, Daily, Monthly
  for (const route of ["/dashboards/generation", "/dashboards/consumption"]) {
    await page.goto(route);
    await expect(page.locator(".telemetry-banner > span")).toHaveText("Live telemetry", { timeout: 15_000 });
    await page.getByRole("button", { name: "7D", exact: true }).click();
    await expect(page.getByRole("button", { name: "Daily", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator(".analytical-axis span").first()).toContainText(/\d{2}-\d{2}/, { timeout: 20_000 });

    await page.getByRole("button", { name: "Monthly", exact: true }).click();
    await expect(page.getByRole("button", { name: "Monthly", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator(".analytical-axis span").first()).toContainText(/[A-Z][a-z]{2}\s\d{2}/, { timeout: 25_000 });
  }

  // 3. Hydro — Daily & Monthly
  await page.goto("/dashboards/hydro");
  await expect(page.locator(".telemetry-banner > span")).toHaveText("Live NVE & Statnett", { timeout: 15_000 });
  await page.getByRole("button", { name: "Daily", exact: true }).click();
  await expect(page.getByRole("button", { name: "Daily", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".analytical-axis span").first()).toBeVisible({ timeout: 20_000 });
  await page.getByRole("button", { name: "Monthly", exact: true }).click();
  await expect(page.locator(".analytical-axis span").first()).toContainText(/[A-Z][a-z]{2}\s\d{2}/, { timeout: 20_000 });
});

test("grid, assets, incidents, and risk granularities update metrics and axis labels", async ({ page }) => {
  test.setTimeout(60_000);
  for (const route of ["/dashboards/grid", "/dashboards/assets", "/dashboards/incidents", "/dashboards/risk"]) {
    await page.goto(route);
    await expect(page.locator(".telemetry-banner > span")).toHaveText("Live telemetry", { timeout: 15_000 });
    await page.getByRole("button", { name: "1H", exact: true }).click();
    await expect(page.getByRole("button", { name: "1H", exact: true })).toHaveAttribute("aria-pressed", "true");
    await page.getByRole("button", { name: "Daily", exact: true }).click();
    await expect(page.getByRole("button", { name: "Daily", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator(".analytical-axis span").first()).toContainText(/\d{2}-\d{2}/, { timeout: 20_000 });
    await page.getByRole("button", { name: "Monthly", exact: true }).click();
    await expect(page.locator(".analytical-axis span").first()).toContainText(/[A-Z][a-z]{2}\s\d{2}/, { timeout: 25_000 });
  }
});

test("markets, weather, and custom date picker granularities work cleanly", async ({ page }) => {
  test.setTimeout(60_000);
  // Markets — 15-min, Hourly, Daily, 18 zones, region filters & clickable KPI/corridor widgets
  await page.goto("/dashboards/markets");
  await expect(page.getByText("All bidding zones live comparison")).toBeVisible({ timeout: 20_000 });
  await expect(page.locator(".price-y-axis .chart-axis-title")).toHaveText("Spot (€/MWh)");
  await expect(page.locator(".price-y-axis .price-y-ticks span")).toHaveCount(3);
  expect(await page.locator(".price-bars i").count()).toBeGreaterThanOrEqual(48);
  await page.locator(".market-kpi-card", { hasText: "18-zone regional spread" }).click();
  await expect(page.getByRole("region", { name: "Market insight detail" })).toBeVisible();
  await page.getByRole("button", { name: "Norway (NO1–5)", exact: true }).click();
  await expect(page.locator("[aria-label='All 18 bidding zones comparison'] button", { hasText: "NO2" }).first()).toBeVisible();
  await page.getByRole("button", { name: "All Zones", exact: true }).click();

  await page.getByRole("button", { name: "Hourly", exact: true }).click();
  await expect(page.getByText("DAY-AHEAD / HOURLY AVERAGE")).toBeVisible();
  expect(await page.locator(".price-bars i").count()).toBeLessThanOrEqual(24);
  await page.getByRole("button", { name: "Daily", exact: true }).click();
  await expect(page.getByText("DAY-AHEAD / 7-DAY DAILY AVERAGE")).toBeVisible({ timeout: 20_000 });
  expect(await page.locator(".price-bars i").count()).toBeGreaterThanOrEqual(3);

  // Switch zone selector to NO2 and verify live price loads for non-Swedish zone
  await page.getByRole("combobox", { name: "Bidding zone" }).selectOption("NO2");
  await expect(page.locator(".telemetry-banner > b")).toContainText("NO2 · Norway", { timeout: 15_000 });

  // Weather — 24H, 7D, 30D, 72H + all clickable widgets, historical/future split, and energy impacts
  await page.goto("/dashboards/weather");
  await expect(page.getByRole("heading", { name: "Weather & Renewable Forecasts" })).toBeVisible();
  await expect(page.locator(".analytical-chart svg path").first()).toBeVisible({ timeout: 15_000 });
  await expect(page.locator(".weather-yaxis-title").first()).toBeVisible();
  await expect(page.locator(".weather-yaxis .chart-axis-ticks span").first()).toBeVisible();
  await expect(page.locator(".weather-kpi-grid button")).toHaveCount(5);
  await expect(page.locator(".weather-energy-grid button")).toHaveCount(4);
  await expect(page.locator(".weather-readout-grid strong")).toHaveCount(8);

  // Clicking meteorological and energy production impact widgets updates chart & history/future breakdown
  await page.locator(".weather-kpi-grid button", { hasText: "Wind Speed" }).click();
  await expect(page.getByRole("heading", { name: /Wind Speed \(10 m\) — Historical & Future Values/i })).toBeVisible();
  await expect(page.locator(".weather-timeline-table td.phase-past").first()).toBeVisible();
  await expect(page.locator(".weather-timeline-table td.phase-future").first()).toBeVisible();

  await page.locator(".weather-energy-grid button", { hasText: "Solar PV Yield Potential" }).click();
  await expect(page.getByRole("heading", { name: /Solar PV Yield Potential — Historical & Future Values/i })).toBeVisible();

  await page.locator(".weather-energy-grid button", { hasText: "Rain & Hydro Runoff Potential" }).click();
  await expect(page.getByRole("heading", { name: /Rain & Hydro Runoff Potential — Historical & Future Values/i })).toBeVisible();
  await expect(page.locator(".analytical-chart svg rect").first()).toBeVisible();

  for (const horizon of ["24H", "7D", "30D", "72H"] as const) {
    await page.getByRole("button", { name: horizon, exact: true }).click();
    await expect(page.getByRole("button", { name: horizon, exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator(".analytical-chart svg path").first()).toBeVisible({ timeout: 15_000 });
  }

  // Custom date range & clickable widgets on Generation, Consumption, Hydro & Grid
  await page.goto("/dashboards/generation");
  await expect(page.locator(".telemetry-banner > span")).toHaveText("Live telemetry", { timeout: 15_000 });
  await page.locator(".analytical-kpis .analytical-kpi-btn").first().click();
  await expect(page.getByRole("region", { name: "Generation widget details" })).toBeVisible();
  const endInput = page.getByLabel("End date");
  const endVal = await endInput.inputValue();
  const startDateObj = new Date(`${endVal}T00:00:00Z`);
  startDateObj.setUTCDate(startDateObj.getUTCDate() - 4);
  await page.getByLabel("Start date").fill(startDateObj.toISOString().slice(0, 10));
  await expect(page.locator(".telemetry-banner > b")).toContainText(/Custom/i);
  await expect(page.locator(".telemetry-banner > span")).toHaveText("Live telemetry", { timeout: 15_000 });

  await page.goto("/dashboards/hydro");
  await expect(page.locator(".telemetry-banner > span")).toHaveText("Live NVE & Statnett", { timeout: 15_000 });
  await page.locator(".analytical-kpis .analytical-kpi-btn").first().click();
  await expect(page.getByRole("region", { name: "Hydrology widget details" })).toBeVisible();
});

test("incidents dashboard shows production/distribution KPIs, contextual chart, map pins, and dedicated detail pages", async ({ page }) => {
  await page.goto("/dashboards/incidents");
  await expect(page.getByRole("heading", { name: "Energy Incidents & System Disruptions" })).toBeVisible();
  await expect(page.locator(".telemetry-banner > span")).toHaveText("Live telemetry", { timeout: 15_000 });

  // 6 KPI cards covering production, distribution, forced share, live output impact & peak zone
  await expect(page.locator(".incidents-kpi-grid .inc-kpi-card")).toHaveCount(6);
  await expect(page.getByText("Production capacity offline")).toBeVisible();
  await expect(page.getByText("Distribution & grid limits")).toBeVisible();

  // Explanatory chart context & interactive series/unit controls
  await expect(page.locator(".incidents-chart-context p")).toContainText(/REMIT UMM unavailable capacity/i);
  await expect(page.locator(".incidents-chart-panel svg path").first()).toBeVisible();
  await page.getByRole("button", { name: "Production", exact: true }).click();
  await expect(page.getByRole("button", { name: "Production", exact: true })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Combined", exact: true }).click();

  // Map locator and active incident selection
  await expect(page.getByRole("region", { name: "Nordic and Baltic incident map" })).toBeVisible();
  const rows = page.locator(".inc-feed-row");
  const rowCount = await rows.count();
  if (rowCount > 0) {
    if (rowCount > 1) {
      await rows.nth(1).locator(".inc-row-select").click();
      await expect(rows.nth(1)).toHaveClass(/active/);
    }
    await expect(page.locator(".inc-impact-panel")).toBeVisible();
    await expect(page.getByText("Effect on Energy Production")).toBeVisible();
    await expect(page.getByText("Effect on Grid Distribution")).toBeVisible();

    // Navigate via the incident row link to its dedicated detail page
    const firstHref = await rows.first().getByRole("link", { name: /More details/i }).getAttribute("href");
    expect(firstHref).toMatch(/^\/dashboards\/incidents\//);
    await rows.first().getByRole("link", { name: /More details/i }).click();
    await expect(page.getByRole("link", { name: /Back to Incidents & Disruptions/i })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText("Energy Production Impact")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText("Official REMIT UMM Metadata")).toBeVisible();
    await expect(page.getByRole("region", { name: "Nordic and Baltic incident map" })).toBeVisible();
  }
});

test("price & consumption correlations dashboard displays historical/predicted charts and time-scaled 18-zone map", async ({ page }) => {
  test.setTimeout(60_000);
  await page.goto("/");
  await page.getByRole("navigation", { name: "Dashboards" }).getByRole("link", { name: "Correlations" }).click();

  await expect(page.getByRole("heading", { name: "Price & Load Correlations" })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText("LIVE TELEMETRY")).toBeVisible({ timeout: 30_000 });

  // Historical + Predicted timeline graph + scatter toggle + KPI click + Y/X axis labels
  await expect(page.getByRole("application", { name: /Interactive historical and predicted spot price vs consumption chart/i })).toBeVisible();
  await expect(page.locator(".weather-yaxis-title").first()).toHaveText("Spot (€/MWh)");
  await expect(page.locator(".weather-yaxis.is-right .weather-yaxis-title")).toContainText(/Load \((MW|GW)\)/);
  await expect(page.locator(".weather-yaxis .chart-axis-ticks span")).toHaveCount(8);
  await expect(page.locator(".corr-kpi-grid .market-kpi-card")).toHaveCount(4);
  await page.locator(".corr-kpi-grid .market-kpi-card").first().click();
  await expect(page.getByRole("region", { name: "Correlation metric insight" })).toBeVisible();

  await page.getByRole("button", { name: /Elasticity Scatter/i }).click();
  await expect(page.locator(".corr-scatter-dot").first()).toBeVisible();
  await expect(page.locator(".corr-scatter-stage .weather-yaxis-title")).toHaveText("Spot (€/MWh)");
  await expect(page.locator(".corr-scatter-xtitle")).toContainText(/Consumption \((MW|GW)\)/);
  await page.getByRole("button", { name: /Timeline \(Historical \+ Predicted\)/i }).click();

  // 18-zone correlation map + choropleth regions + stepping backward & forward on the time scale
  await expect(page.locator("[data-corr-zone='SE3']")).toBeVisible();
  await expect(page.locator("[data-corr-zone='GB']")).toBeVisible();
  await expect(page.locator("[data-corr-region='SE3']")).toBeVisible();
  await expect(page.locator("[data-corr-region='DK1']")).toBeVisible();
  await expect(page.getByTestId("corr-slice-phase")).toHaveText("Current (Now)");

  await page.getByRole("button", { name: "Step time scale backward" }).click();
  await expect(page.getByTestId("corr-slice-phase")).toHaveText("Historical Window");
  await expect(page.locator(".corr-legend-slice")).toBeVisible();

  const rangeSlider = page.getByRole("slider", { name: "Correlation map time scale" });
  const maxVal = await rangeSlider.getAttribute("max");
  expect(Number(maxVal)).toBeGreaterThan(2);
  await rangeSlider.fill(String(maxVal));
  await expect(page.getByTestId("corr-slice-phase")).toHaveText("Predicted Horizon");

  // Click another zone on the map and confirm chart updates
  await page.locator("[data-corr-zone='NO2']").click({ force: true });
  await expect(page.getByRole("heading", { name: /NO2 · .* Spot Price vs\. Consumption/i })).toBeVisible();

  // Switch longer time spans (7D and 30D) and ensure graph remains populated across zones
  await page.getByRole("button", { name: "7D", exact: true }).click();
  await expect(page.getByRole("button", { name: "7D", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".corr-sync-banner")).toHaveCount(0, { timeout: 30_000 });
  await expect(page.getByRole("application", { name: /Interactive historical and predicted spot price vs consumption chart/i })).toBeVisible();

  await page.getByRole("button", { name: "30D", exact: true }).click();
  await expect(page.getByRole("button", { name: "30D", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".corr-sync-banner")).toHaveCount(0, { timeout: 30_000 });
  await expect(page.getByRole("application", { name: /Interactive historical and predicted spot price vs consumption chart/i })).toBeVisible();

  // Verify GB & DK1 retain populated chart curves on 30D
  await page.getByRole("combobox", { name: "Correlation bidding zone" }).selectOption("GB");
  await expect(page.locator(".corr-empty-chart")).toHaveCount(0);
  await page.getByRole("combobox", { name: "Correlation bidding zone" }).selectOption("DK1");
  await expect(page.locator(".corr-empty-chart")).toHaveCount(0);
});

test("top banner notices match incidents feed and Overview source mix navigates to generation fuel detail", async ({ page, request }) => {
  test.setTimeout(60_000);
  // 1. API parity: every notice ID in /api/energy/notices appears in /api/energy/incidents
  const [noticesRes, incidentsRes] = await Promise.all([
    request.get("/api/energy/notices"),
    request.get("/api/energy/incidents"),
  ]);
  expect(noticesRes.ok()).toBe(true);
  expect(incidentsRes.ok()).toBe(true);
  const noticesBody = (await noticesRes.json()) as { notices: Array<{ id: string }> };
  const incidentsBody = (await incidentsRes.json()) as { incidents: Array<{ id: string }> };
  const incidentIds = new Set(incidentsBody.incidents.map((item) => item.id));
  for (const notice of noticesBody.notices) {
    expect(incidentIds.has(notice.id)).toBe(true);
  }

  // 2. Overview source mix drilldown -> Generation dashboard pre-selected fuel
  await page.goto("/");
  await expect(page.getByText("LIVE TELEMETRY")).toBeVisible({ timeout: 20_000 });
  const firstMixBtn = page.locator(".mix-list .mix-item-btn").first();
  await expect(firstMixBtn).toBeVisible();
  const mixText = (await firstMixBtn.locator("span").innerText()).trim();
  await firstMixBtn.click();
  const detailCard = page.locator(".mix-detail-card");
  await expect(detailCard).toBeVisible();
  await detailCard.getByRole("link", { name: /Inspect .* in Generation dashboard/i }).click();
  await expect(page.getByRole("heading", { name: "Generation & Production" })).toBeVisible({ timeout: 15_000 });
  await expect(page.locator(".analytical-insight-drawer h3")).toContainText(mixText, { timeout: 15_000 });
});




