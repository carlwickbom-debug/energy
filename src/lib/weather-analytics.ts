import type { ValidatedWeatherPoint } from "@/lib/providers/envelope-validation";
import { formatIsoDateTime } from "@/lib/timestamp-format";

export type WeatherHorizon = "24H" | "72H" | "7D" | "30D";

export type WeatherMetricKey =
  | "temperature"
  | "wind-speed"
  | "solar-radiation"
  | "precipitation"
  | "cloud-cover"
  | "wind-power"
  | "solar-power"
  | "hydro-inflow"
  | "heating-demand";

export type WeatherPhase = "historical" | "forecast";

export interface WeatherTimelinePoint {
  key: string;
  label: string;
  fullLabel: string;
  timestamp: string;
  phase: WeatherPhase;
  temperature: number;
  windSpeed: number;
  windHubMs: number;
  solarRadiation: number;
  solarPeakWm2: number;
  precipitation: number;
  cloudCover: number;
  windPowerPct: number;
  windRegime: string;
  solarPowerPct: number;
  solarThermalDeltaPct: number;
  solarRegime: string;
  hydroRunoffMm: number;
  snowpackMm: number;
  hydroRegime: string;
  heatingLoadPct: number;
  heatingDegrees: number;
  heatingRegime: string;
}

export interface MetricDescriptor {
  key: WeatherMetricKey;
  category: "weather" | "energy";
  title: string;
  shortLabel: string;
  unit: string;
  chartType: "line" | "bar";
  aggregationMode: "mean" | "sum";
  accentColor: string;
  fillTopColor: string;
  overlayKey: WeatherMetricKey;
  overlayLabel: string;
  overlayUnit: string;
  overlayColor: string;
  chartExplanation: string;
  energyImpactExplanation: string;
}

export interface PhaseStats {
  count: number;
  avg: number | null;
  total: number | null;
  min: number | null;
  max: number | null;
  minLabel: string | null;
  maxLabel: string | null;
}

export interface MetricSummaryView {
  descriptor: MetricDescriptor;
  currentValue: number | null;
  currentPhase: WeatherPhase | null;
  historical: PhaseStats;
  forecast: PhaseStats;
  deltaAvg: number | null;
  deltaTotal: number | null;
  pivotIndex: number;
}

export const METRIC_DESCRIPTORS: Record<WeatherMetricKey, MetricDescriptor> = {
  temperature: {
    key: "temperature",
    category: "weather",
    title: "Air Temperature (2 m)",
    shortLabel: "Temperature",
    unit: "°C",
    chartType: "line",
    aggregationMode: "mean",
    accentColor: "#77bdf4",
    fillTopColor: "rgba(119, 189, 244, 0.28)",
    overlayKey: "heating-demand",
    overlayLabel: "Heating Load Index",
    overlayUnit: "%",
    overlayColor: "#f1b866",
    chartExplanation:
      "Ambient 2 m air temperature (°C) across observed history and upcoming forecast hours, overlaid with electric heating load pressure (%).",
    energyImpactExplanation:
      "Colder air below 17 °C sharply raises Nordic space-heating demand, while sub-zero periods lock precipitation as snow rather than immediate hydro runoff.",
  },
  "wind-speed": {
    key: "wind-speed",
    category: "weather",
    title: "Wind Speed (10 m)",
    shortLabel: "Wind Speed",
    unit: "km/h",
    chartType: "line",
    aggregationMode: "mean",
    accentColor: "#78d6a3",
    fillTopColor: "rgba(120, 214, 163, 0.26)",
    overlayKey: "wind-power",
    overlayLabel: "Est. Wind Power CF",
    overlayUnit: "%",
    overlayColor: "#77bdf4",
    chartExplanation:
      "10 m wind speed (km/h) paired with estimated 100 m turbine capacity factor (%). Wind output scales cubically once hub winds pass cut-in (~11 km/h).",
    energyImpactExplanation:
      "Because power scales with the cube of wind speed (P ∝ v³), moderate shifts between 15 and 35 km/h drive large swings in Nordic wind generation.",
  },
  "solar-radiation": {
    key: "solar-radiation",
    category: "weather",
    title: "Shortwave Solar Radiation",
    shortLabel: "Solar Radiation",
    unit: "W/m²",
    chartType: "line",
    aggregationMode: "mean",
    accentColor: "#f3c16c",
    fillTopColor: "rgba(243, 193, 108, 0.28)",
    overlayKey: "solar-power",
    overlayLabel: "Est. Solar PV Yield",
    overlayUnit: "%",
    overlayColor: "#78d6a3",
    chartExplanation:
      "Horizontal shortwave irradiance (W/m²) shown with temperature-adjusted solar PV yield (%). Peaks indicate midday generation windows.",
    energyImpactExplanation:
      "Higher irradiance boosts photovoltaic generation proportionally, while cool Nordic air temperatures improve crystalline PV cell conversion efficiency.",
  },
  precipitation: {
    key: "precipitation",
    category: "weather",
    title: "Precipitation (Rain & Snow)",
    shortLabel: "Precipitation",
    unit: "mm",
    chartType: "bar",
    aggregationMode: "sum",
    accentColor: "#66b6ec",
    fillTopColor: "rgba(102, 182, 236, 0.35)",
    overlayKey: "hydro-inflow",
    overlayLabel: "Liquid Hydro Runoff",
    overlayUnit: "mm",
    overlayColor: "#78d6a3",
    chartExplanation:
      "Hourly or daily accumulated precipitation (mm) compared against estimated liquid hydro runoff (mm) after accounting for freezing temperatures.",
    energyImpactExplanation:
      "Above +1.5 °C rain feeds run-of-river hydro and reservoirs immediately; below −1.0 °C precipitation accumulates as snowpack for spring thaw.",
  },
  "cloud-cover": {
    key: "cloud-cover",
    category: "weather",
    title: "Total Cloud Cover",
    shortLabel: "Cloud Cover",
    unit: "%",
    chartType: "line",
    aggregationMode: "mean",
    accentColor: "#9fb5c9",
    fillTopColor: "rgba(159, 181, 201, 0.24)",
    overlayKey: "solar-radiation",
    overlayLabel: "Solar Radiation",
    overlayUnit: "W/m²",
    overlayColor: "#f3c16c",
    chartExplanation:
      "Sky cloud cover fraction (%) shown with downwelling solar radiation (W/m²). Dense overcast periods suppress daytime PV output.",
    energyImpactExplanation:
      "Persistent low cloud decks reduce direct solar irradiance by 60–85% while dampening nighttime radiative cooling.",
  },
  "wind-power": {
    key: "wind-power",
    category: "energy",
    title: "Wind Production Potential",
    shortLabel: "Wind Yield",
    unit: "%",
    chartType: "line",
    aggregationMode: "mean",
    accentColor: "#78d6a3",
    fillTopColor: "rgba(120, 214, 163, 0.28)",
    overlayKey: "wind-speed",
    overlayLabel: "10 m Wind Speed",
    overlayUnit: "km/h",
    overlayColor: "#77bdf4",
    chartExplanation:
      "Estimated wind fleet capacity factor (0–100%) extrapolated to ~100 m hub height using a standard IEC turbine power curve (3 m/s cut-in, 12 m/s rated, 25 m/s cut-out).",
    energyImpactExplanation:
      "Captures non-linear turbine sensitivity: calm (<11 km/h surface) yields 0%, 25–43 km/h delivers steep ramping output, and >90 km/h triggers storm cut-out protection.",
  },
  "solar-power": {
    key: "solar-power",
    category: "energy",
    title: "Solar PV Yield Potential",
    shortLabel: "Solar Yield",
    unit: "%",
    chartType: "line",
    aggregationMode: "mean",
    accentColor: "#f3c16c",
    fillTopColor: "rgba(243, 193, 108, 0.3)",
    overlayKey: "cloud-cover",
    overlayLabel: "Cloud Cover",
    overlayUnit: "%",
    overlayColor: "#9fb5c9",
    chartExplanation:
      "Estimated solar PV output (% of STC nameplate) from shortwave irradiance and cell temperature derating, overlaid against cloud cover (%).",
    energyImpactExplanation:
      "Combines surface irradiance with ambient cooling: clear, cold air gives PV panels up to +8% extra voltage efficiency over hot summer conditions.",
  },
  "hydro-inflow": {
    key: "hydro-inflow",
    category: "energy",
    title: "Rain & Hydro Runoff Potential",
    shortLabel: "Hydro Inflow",
    unit: "mm",
    chartType: "bar",
    aggregationMode: "sum",
    accentColor: "#54c5b7",
    fillTopColor: "rgba(84, 197, 183, 0.34)",
    overlayKey: "temperature",
    overlayLabel: "Air Temperature",
    overlayUnit: "°C",
    overlayColor: "#77bdf4",
    chartExplanation:
      "Effective liquid water equivalent (mm) reaching rivers and reservoirs immediately, contrasted with ambient temperature (°C) governing freeze/melt phase.",
    energyImpactExplanation:
      "Separates immediate rain inflow from frozen snowpack storage so hydro operators can see whether wet weather lifts near-term dispatch or spring reserves.",
  },
  "heating-demand": {
    key: "heating-demand",
    category: "energy",
    title: "Thermal Heating Load Pressure",
    shortLabel: "Heating Load",
    unit: "%",
    chartType: "line",
    aggregationMode: "mean",
    accentColor: "#ef8a6c",
    fillTopColor: "rgba(239, 138, 108, 0.28)",
    overlayKey: "temperature",
    overlayLabel: "Air Temperature",
    overlayUnit: "°C",
    overlayColor: "#77bdf4",
    chartExplanation:
      "Weather-driven electric and district heating demand index (%) computed from 17 °C heating degree deficit plus wind-chill convection.",
    energyImpactExplanation:
      "Low temperatures combined with wind chill increase building heat loss and grid peak demand, tightening reserve margins during calm dark spells.",
  },
};

export function getStockholmIsoHour(now = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Stockholm",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);

  const map = new Map(parts.map((p) => [p.type, p.value]));
  const y = map.get("year") ?? "2026";
  const m = map.get("month") ?? "01";
  const d = map.get("day") ?? "01";
  const h = map.get("hour") ?? "00";
  return `${y}-${m}-${d}T${h}:00`;
}

export function computeWindPowerImpact(windSpeedKmh: number): {
  surfaceMs: number;
  hubMs: number;
  capacityFactorPct: number;
  regime: string;
} {
  const safeKmh = Math.max(0, Number.isFinite(windSpeedKmh) ? windSpeedKmh : 0);
  const surfaceMs = safeKmh / 3.6;
  const hubMs = Number((surfaceMs * 1.39).toFixed(1));
  if (hubMs < 3.0) {
    return { surfaceMs, hubMs, capacityFactorPct: 0, regime: "Below cut-in" };
  }
  if (hubMs >= 25.0) {
    return { surfaceMs, hubMs, capacityFactorPct: 0, regime: "Storm cut-out risk" };
  }
  if (hubMs >= 12.0) {
    return { surfaceMs, hubMs, capacityFactorPct: 100, regime: "Rated wind output" };
  }
  const ratio = (hubMs - 3.0) / (12.0 - 3.0);
  const capacityFactorPct = Number((Math.pow(ratio, 3) * 100).toFixed(1));
  return {
    surfaceMs,
    hubMs,
    capacityFactorPct,
    regime: hubMs >= 8.0 ? "Strong wind ramp" : "Ramping wind",
  };
}

export function computeSolarPowerImpact(
  radiationWm2: number,
  temperatureC: number,
  cloudCoverPct: number,
): {
  capacityFactorPct: number;
  thermalDeltaPct: number;
  regime: string;
} {
  const safeRad = Math.max(0, Number.isFinite(radiationWm2) ? radiationWm2 : 0);
  const irradianceRatio = Math.min(1.1, safeRad / 1000);
  const cellTempC = temperatureC + 0.025 * safeRad;
  const thermalFactor = Math.max(0.75, Math.min(1.12, 1 - 0.004 * (cellTempC - 25)));
  const capacityFactorPct = Number(Math.min(100, irradianceRatio * thermalFactor * 100).toFixed(1));
  const thermalDeltaPct = Number(((thermalFactor - 1) * 100).toFixed(1));

  let regime = "Moderate diffuse light";
  if (safeRad < 20) regime = "Night / Minimal sun";
  else if (cloudCoverPct >= 75) regime = "Heavy cloud attenuation";
  else if (safeRad >= 400) regime = "High solar yield";

  return { capacityFactorPct, thermalDeltaPct, regime };
}

export function computeHydroInflowImpact(
  precipitationMm: number,
  temperatureC: number,
): {
  liquidRunoffMm: number;
  snowpackMm: number;
  regime: string;
} {
  const precip = Math.max(0, Number.isFinite(precipitationMm) ? precipitationMm : 0);
  if (temperatureC >= 1.5) {
    return {
      liquidRunoffMm: Number(precip.toFixed(2)),
      snowpackMm: 0,
      regime: precip > 0.2 ? "Direct hydro inflow" : "Liquid-phase dry window",
    };
  }
  if (temperatureC > -1.0) {
    const fraction = (temperatureC + 1.0) / 2.5;
    const liquidRunoffMm = Number((precip * fraction).toFixed(2));
    const snowpackMm = Number((precip - liquidRunoffMm).toFixed(2));
    return {
      liquidRunoffMm,
      snowpackMm,
      regime: precip > 0.2 ? "Mixed rain & wet snow" : "Near-freezing threshold",
    };
  }
  return {
    liquidRunoffMm: 0,
    snowpackMm: Number(precip.toFixed(2)),
    regime: precip > 0.2 ? "Snowpack storage" : "Frozen catchment",
  };
}

export function computeHeatingDemandImpact(
  temperatureC: number,
  windSpeedKmh: number,
): {
  heatingDegrees: number;
  demandIndexPct: number;
  regime: string;
} {
  const surfaceMs = Math.max(0, Number.isFinite(windSpeedKmh) ? windSpeedKmh / 3.6 : 0);
  const windChillPenalty = temperatureC < 10 ? 0.12 * surfaceMs : 0;
  const heatingDegrees = Number(Math.max(0, 17 - temperatureC + windChillPenalty).toFixed(1));
  const demandIndexPct = Math.min(100, Math.round((heatingDegrees / 30) * 100));

  let regime = "Minimal heating load";
  if (heatingDegrees >= 18) regime = "High winter heating load";
  else if (heatingDegrees >= 10) regime = "Elevated thermal load";
  else if (heatingDegrees >= 3) regime = "Moderate space heating";

  return { heatingDegrees, demandIndexPct, regime };
}

export function getMetricValue(point: WeatherTimelinePoint, key: WeatherMetricKey): number {
  switch (key) {
    case "temperature":
      return point.temperature;
    case "wind-speed":
      return point.windSpeed;
    case "solar-radiation":
      return point.solarRadiation;
    case "precipitation":
      return point.precipitation;
    case "cloud-cover":
      return point.cloudCover;
    case "wind-power":
      return point.windPowerPct;
    case "solar-power":
      return point.solarPowerPct;
    case "hydro-inflow":
      return point.hydroRunoffMm;
    case "heating-demand":
      return point.heatingLoadPct;
  }
}

export function formatMetricValue(value: number | null, unit: string, fallback = "—"): string {
  if (value === null || !Number.isFinite(value)) return fallback;
  if (unit === "W/m²" || unit === "%") {
    return `${value.toFixed(0)} ${unit}`;
  }
  return `${value.toFixed(1)} ${unit}`;
}

export function buildWeatherTimeline(
  points: readonly ValidatedWeatherPoint[],
  horizon: WeatherHorizon,
  referenceTimestamp = getStockholmIsoHour(),
): WeatherTimelinePoint[] {
  const byTs = new Map<
    string,
    {
      temperature?: number;
      windSpeed?: number;
      solarRadiation?: number;
      precipitation?: number;
      cloudCover?: number;
    }
  >();

  for (const pt of points) {
    const slot = byTs.get(pt.timestamp) ?? {};
    if (pt.subcategory === "temperature") slot.temperature = pt.value;
    else if (pt.subcategory === "wind-speed") slot.windSpeed = pt.value;
    else if (pt.subcategory === "solar-radiation") slot.solarRadiation = pt.value;
    else if (pt.subcategory === "precipitation") slot.precipitation = pt.value;
    else if (pt.subcategory === "cloud-cover") slot.cloudCover = pt.value;
    byTs.set(pt.timestamp, slot);
  }

  const hourly = Array.from(byTs.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([timestamp, vals]): WeatherTimelinePoint => {
      const temperature = vals.temperature ?? 0;
      const windSpeed = vals.windSpeed ?? 0;
      const solarRadiation = vals.solarRadiation ?? 0;
      const precipitation = vals.precipitation ?? 0;
      const cloudCover = vals.cloudCover ?? 0;

      const wind = computeWindPowerImpact(windSpeed);
      const solar = computeSolarPowerImpact(solarRadiation, temperature, cloudCover);
      const hydro = computeHydroInflowImpact(precipitation, temperature);
      const heating = computeHeatingDemandImpact(temperature, windSpeed);
      const phase: WeatherPhase = timestamp <= referenceTimestamp ? "historical" : "forecast";

      return {
        key: timestamp,
        label: formatIsoDateTime(timestamp, {
          includeSeconds: false,
          preserveOffsetWallTime: true,
          fallback: timestamp,
        }),
        fullLabel: formatIsoDateTime(timestamp, {
          includeSeconds: true,
          preserveOffsetWallTime: true,
          fallback: timestamp,
        }),
        timestamp,
        phase,
        temperature,
        windSpeed,
        windHubMs: wind.hubMs,
        solarRadiation,
        solarPeakWm2: solarRadiation,
        precipitation,
        cloudCover,
        windPowerPct: wind.capacityFactorPct,
        windRegime: wind.regime,
        solarPowerPct: solar.capacityFactorPct,
        solarThermalDeltaPct: solar.thermalDeltaPct,
        solarRegime: solar.regime,
        hydroRunoffMm: hydro.liquidRunoffMm,
        snowpackMm: hydro.snowpackMm,
        hydroRegime: hydro.regime,
        heatingLoadPct: heating.demandIndexPct,
        heatingDegrees: heating.heatingDegrees,
        heatingRegime: heating.regime,
      };
    });

  if (hourly.length === 0) return [];

  if (horizon === "24H" || horizon === "72H") {
    const windowHours = horizon === "24H" ? 24 : 72;
    const hist = hourly.filter((p) => p.phase === "historical");
    const fore = hourly.filter((p) => p.phase === "forecast");
    if (hist.length > 0 && fore.length > 0) {
      return [...hist.slice(-windowHours), ...fore.slice(0, windowHours)];
    }
    return hourly.slice(-windowHours * 2);
  }

  const refDate = referenceTimestamp.slice(0, 10);
  const byDay = new Map<string, WeatherTimelinePoint[]>();
  for (const row of hourly) {
    const dayKey = row.timestamp.slice(0, 10);
    const list = byDay.get(dayKey);
    if (list) list.push(row);
    else byDay.set(dayKey, [row]);
  }

  const daily = Array.from(byDay.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([dayKey, rows]): WeatherTimelinePoint => {
      const n = rows.length;
      const mean = (fn: (r: WeatherTimelinePoint) => number) =>
        Number((rows.reduce((acc, r) => acc + fn(r), 0) / n).toFixed(2));
      const sum = (fn: (r: WeatherTimelinePoint) => number) =>
        Number(rows.reduce((acc, r) => acc + fn(r), 0).toFixed(2));
      const maxVal = (fn: (r: WeatherTimelinePoint) => number) =>
        Math.max(...rows.map(fn));

      const temperature = mean((r) => r.temperature);
      const windSpeed = mean((r) => r.windSpeed);
      const solarRadiation = mean((r) => r.solarRadiation);
      const solarPeakWm2 = Number(maxVal((r) => r.solarRadiation).toFixed(0));
      const precipitation = sum((r) => r.precipitation);
      const cloudCover = mean((r) => r.cloudCover);
      const hydroRunoffMm = sum((r) => r.hydroRunoffMm);
      const snowpackMm = sum((r) => r.snowpackMm);
      const windPowerPct = Number(mean((r) => r.windPowerPct).toFixed(1));
      const solarPowerPct = Number(mean((r) => r.solarPowerPct).toFixed(1));
      const heatingLoadPct = Math.round(mean((r) => r.heatingLoadPct));
      const heatingDegrees = Number(mean((r) => r.heatingDegrees).toFixed(1));

      const wind = computeWindPowerImpact(windSpeed);
      const solar = computeSolarPowerImpact(solarRadiation, temperature, cloudCover);
      const hydro = computeHydroInflowImpact(precipitation, temperature);
      const heating = computeHeatingDemandImpact(temperature, windSpeed);
      const phase: WeatherPhase = dayKey <= refDate ? "historical" : "forecast";

      return {
        key: dayKey,
        label: dayKey,
        fullLabel: dayKey,
        timestamp: `${dayKey}T12:00`,
        phase,
        temperature,
        windSpeed,
        windHubMs: wind.hubMs,
        solarRadiation,
        solarPeakWm2,
        precipitation,
        cloudCover,
        windPowerPct,
        windRegime: wind.regime,
        solarPowerPct,
        solarThermalDeltaPct: solar.thermalDeltaPct,
        solarRegime: solar.regime,
        hydroRunoffMm,
        snowpackMm,
        hydroRegime: hydro.regime,
        heatingLoadPct,
        heatingDegrees,
        heatingRegime: heating.regime,
      };
    });

  const histDaysLimit = horizon === "30D" ? 30 : 7;
  const foreDaysLimit = 7;
  const histDays = daily.filter((d) => d.phase === "historical");
  const foreDays = daily.filter((d) => d.phase === "forecast");
  if (histDays.length > 0 && foreDays.length > 0) {
    return [...histDays.slice(-histDaysLimit), ...foreDays.slice(0, foreDaysLimit)];
  }
  return daily.slice(-(histDaysLimit + foreDaysLimit));
}

function summarizePhase(
  rows: readonly WeatherTimelinePoint[],
  key: WeatherMetricKey,
): PhaseStats {
  if (rows.length === 0) {
    return { count: 0, avg: null, total: null, min: null, max: null, minLabel: null, maxLabel: null };
  }
  let sum = 0;
  let minVal = Infinity;
  let maxVal = -Infinity;
  let minLabel: string | null = null;
  let maxLabel: string | null = null;

  for (const row of rows) {
    const val = getMetricValue(row, key);
    sum += val;
    if (val < minVal) {
      minVal = val;
      minLabel = row.fullLabel;
    }
    if (val > maxVal) {
      maxVal = val;
      maxLabel = row.fullLabel;
    }
  }

  return {
    count: rows.length,
    avg: Number((sum / rows.length).toFixed(2)),
    total: Number(sum.toFixed(2)),
    min: Number(minVal.toFixed(2)),
    max: Number(maxVal.toFixed(2)),
    minLabel,
    maxLabel,
  };
}

export function buildMetricSummary(
  timeline: readonly WeatherTimelinePoint[],
  key: WeatherMetricKey,
): MetricSummaryView {
  const descriptor = METRIC_DESCRIPTORS[key];
  const historicalRows = timeline.filter((r) => r.phase === "historical");
  const forecastRows = timeline.filter((r) => r.phase === "forecast");
  const historical = summarizePhase(historicalRows, key);
  const forecast = summarizePhase(forecastRows, key);

  const pivotIndex =
    historicalRows.length > 0
      ? historicalRows.length - 1
      : timeline.length > 0
        ? 0
        : -1;
  const currentRow = pivotIndex >= 0 ? timeline[pivotIndex] : null;
  const currentValue = currentRow ? getMetricValue(currentRow, key) : null;

  const deltaAvg =
    historical.avg !== null && forecast.avg !== null
      ? Number((forecast.avg - historical.avg).toFixed(2))
      : null;
  const deltaTotal =
    historical.total !== null && forecast.total !== null
      ? Number((forecast.total - historical.total).toFixed(2))
      : null;

  return {
    descriptor,
    currentValue,
    currentPhase: currentRow?.phase ?? null,
    historical,
    forecast,
    deltaAvg,
    deltaTotal,
    pivotIndex,
  };
}

export function buildChartScale(
  values: readonly number[],
  unit: string,
  steps = 4,
): { min: number; max: number; ticks: number[] } {
  if (values.length === 0) {
    return { min: 0, max: 10, ticks: [10, 7.5, 5, 2.5, 0] };
  }
  const rawMin = Math.min(...values);
  const rawMax = Math.max(...values);

  let min = unit === "%" || unit === "mm" || unit === "W/m²" || unit === "km/h" ? Math.min(0, rawMin) : rawMin;
  let max = rawMax;

  if (unit === "%") {
    min = 0;
    max = Math.max(20, Math.min(100, Math.ceil(rawMax / 20) * 20));
  } else {
    const span = max - min;
    const pad = span < 0.5 ? (unit === "mm" ? 2 : 5) : span * 0.12;
    min = unit === "°C" ? Math.floor(min - pad) : Math.max(0, Math.floor(min - pad * 0.4));
    max = Math.ceil(max + pad);
  }

  if (max <= min) {
    max = min + 4;
  }

  const ticks: number[] = [];
  for (let i = 0; i <= steps; i += 1) {
    const val = max - ((max - min) * i) / steps;
    ticks.push(Number(val.toFixed(unit === "mm" || unit === "°C" ? 1 : 0)));
  }
  return { min, max, ticks };
}

export function buildSvgAreaAndLine(
  values: readonly number[],
  scaleMin: number,
  scaleMax: number,
  width = 800,
  height = 240,
  padTop = 18,
  padBottom = 18,
): { linePath: string; areaPath: string; coords: Array<{ xPct: number; yPct: number; x: number; y: number }> } {
  if (values.length === 0) {
    return { linePath: "", areaPath: "", coords: [] };
  }
  const span = Math.max(1e-6, scaleMax - scaleMin);
  const drawHeight = Math.max(10, height - padTop - padBottom);
  const baselineY = height - padBottom;

  if (values.length === 1) {
    const y = Number((baselineY - ((values[0] - scaleMin) / span) * drawHeight).toFixed(1));
    return {
      linePath: `M0 ${y} L${width} ${y}`,
      areaPath: `M0 ${baselineY} L0 ${y} L${width} ${y} L${width} ${baselineY} Z`,
      coords: [{ x: width / 2, y, xPct: 50, yPct: (y / height) * 100 }],
    };
  }

  const coords = values.map((val, idx) => {
    const ratioX = idx / (values.length - 1);
    const ratioY = Math.max(0, Math.min(1, (val - scaleMin) / span));
    const x = Number((ratioX * width).toFixed(1));
    const y = Number((baselineY - ratioY * drawHeight).toFixed(1));
    return {
      x,
      y,
      xPct: ratioX * 100,
      yPct: (y / height) * 100,
    };
  });

  const linePath = coords.map((pt, i) => `${i === 0 ? "M" : "L"}${pt.x} ${pt.y}`).join(" ");
  const first = coords[0];
  const last = coords[coords.length - 1];
  const areaPath = `${linePath} L${last.x} ${baselineY} L${first.x} ${baselineY} Z`;
  return { linePath, areaPath, coords };
}
