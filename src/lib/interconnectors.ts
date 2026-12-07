export type FlowTimeHorizon = "1H" | "24H" | "7D" | "30D";

export interface InterconnectorHistoryPoint {
  label: string;
  flowMw: number;
  capacityMw: number;
  utilizationPct: number;
  priceSpreadEur: number;
}

export interface InterconnectorCorridor {
  id: string;
  label: string;
  corridorName: string;
  fromZone: string;
  toZone: string;
  fromCountry: string;
  toCountry: string;
  start: [number, number];
  end: [number, number];
  bendX: number;
  bendY: number;
  labelDx: number;
  labelDy: number;
  technology: "HVAC Overhead" | "HVDC Subsea Cable" | "HVAC & Submarine" | "HVDC Back-to-Back";
  voltageKv: number;
  lengthKm: number;
  tsoOperators: string;
  nominalCapacityMw: number;
  availableCapacityMw: number;
  currentFlowMw: number;
  status: "normal" | "limited";
  statusNote: string;
  fromPriceEur: number;
  toPriceEur: number;
  historyByRange: Record<FlowTimeHorizon, InterconnectorHistoryPoint[]>;
}

export function getInterconnectorUtilizationPct(flowMw: number, capacityMw: number): number {
  if (!Number.isFinite(flowMw) || !Number.isFinite(capacityMw) || capacityMw <= 0) return 0;
  return Math.min(100, Math.max(0, (Math.abs(flowMw) / capacityMw) * 100));
}

export function getInterconnectorHeadroomMw(flowMw: number, capacityMw: number): number {
  if (!Number.isFinite(flowMw) || !Number.isFinite(capacityMw) || capacityMw <= 0) return 0;
  return Math.max(0, Math.round(capacityMw - Math.abs(flowMw)));
}

export function formatCorridorFlow(flowMw: number, unit: "MW" | "GW" = "MW"): string {
  if (unit === "GW") {
    return `${(flowMw / 1000).toFixed(2)} GW`;
  }
  const rounded = Math.round(flowMw);
  const formatted = rounded.toString().replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  return `${formatted} MW`;
}

export function summarizeInterconnectorHistory(points: InterconnectorHistoryPoint[]) {
  if (points.length === 0) {
    return {
      peakFlowMw: 0,
      avgFlowMw: 0,
      minFlowMw: 0,
      peakUtilizationPct: 0,
      congestionIntervals: 0,
    };
  }
  let peakFlowMw = points[0].flowMw;
  let minFlowMw = points[0].flowMw;
  let totalFlow = 0;
  let peakUtilizationPct = points[0].utilizationPct;
  let congestionIntervals = 0;

  for (const point of points) {
    if (point.flowMw > peakFlowMw) peakFlowMw = point.flowMw;
    if (point.flowMw < minFlowMw) minFlowMw = point.flowMw;
    totalFlow += point.flowMw;
    if (point.utilizationPct > peakUtilizationPct) peakUtilizationPct = point.utilizationPct;
    if (point.utilizationPct >= 85) congestionIntervals += 1;
  }

  return {
    peakFlowMw: Math.round(peakFlowMw),
    avgFlowMw: Math.round(totalFlow / points.length),
    minFlowMw: Math.round(minFlowMw),
    peakUtilizationPct: Number(peakUtilizationPct.toFixed(1)),
    congestionIntervals,
  };
}

function buildHistorySeries(
  currentFlowMw: number,
  availableCapacityMw: number,
  baseSpreadEur: number,
  seed: number,
): Record<FlowTimeHorizon, InterconnectorHistoryPoint[]> {
  const makePoints = (labels: string[], multipliers: number[], capacityDipIndex = -1): InterconnectorHistoryPoint[] =>
    labels.map((label, idx) => {
      const cap =
        capacityDipIndex === idx ? Math.round(availableCapacityMw * 0.92) : availableCapacityMw;
      const wave = ((seed + idx * 7) % 5) * 0.014 - 0.025;
      const raw = Math.round(currentFlowMw * (multipliers[idx] + wave));
      const flowMw = Math.max(Math.round(cap * 0.18), Math.min(cap, raw));
      const utilizationPct = Number(getInterconnectorUtilizationPct(flowMw, cap).toFixed(1));
      const spreadFactor = 0.72 + (utilizationPct / 100) * 0.45;
      const priceSpreadEur = Number((baseSpreadEur * spreadFactor).toFixed(2));
      return { label, flowMw, capacityMw: cap, utilizationPct, priceSpreadEur };
    });

  const h1 = makePoints(
    ["-50m", "-40m", "-30m", "-20m", "-10m", "Now"],
    [0.95, 0.97, 0.96, 0.99, 0.98, 1.0],
  );
  h1[h1.length - 1] = {
    label: "Now",
    flowMw: currentFlowMw,
    capacityMw: availableCapacityMw,
    utilizationPct: Number(getInterconnectorUtilizationPct(currentFlowMw, availableCapacityMw).toFixed(1)),
    priceSpreadEur: Number(baseSpreadEur.toFixed(2)),
  };

  const h24 = makePoints(
    ["00:00", "04:00", "08:00", "12:00", "16:00", "20:00", "24:00"],
    [0.74, 0.69, 0.86, 0.94, 0.98, 0.92, 1.0],
    3,
  );
  h24[h24.length - 1] = {
    label: "24:00",
    flowMw: currentFlowMw,
    capacityMw: availableCapacityMw,
    utilizationPct: Number(getInterconnectorUtilizationPct(currentFlowMw, availableCapacityMw).toFixed(1)),
    priceSpreadEur: Number(baseSpreadEur.toFixed(2)),
  };

  const d7 = makePoints(
    ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
    [0.82, 0.89, 0.93, 0.79, 0.87, 0.75, 0.91],
    2,
  );

  const d30 = makePoints(
    ["W-4", "W-3", "W-2", "W-1", "Curr", "Avg"],
    [0.78, 0.85, 0.91, 0.88, 0.95, 0.87],
    2,
  );

  return { "1H": h1, "24H": h24, "7D": d7, "30D": d30 };
}

export function getCorridorDisplayFlow(
  corridor: InterconnectorCorridor,
  timeRange: FlowTimeHorizon,
): { flowMw: number; capacityMw: number; utilizationPct: number } {
  if (timeRange === "24H" || timeRange === "1H") {
    return {
      flowMw: corridor.currentFlowMw,
      capacityMw: corridor.availableCapacityMw,
      utilizationPct: getInterconnectorUtilizationPct(
        corridor.currentFlowMw,
        corridor.availableCapacityMw,
      ),
    };
  }
  const series = corridor.historyByRange[timeRange];
  const last = series[series.length - 1];
  if (!last) {
    return {
      flowMw: corridor.currentFlowMw,
      capacityMw: corridor.availableCapacityMw,
      utilizationPct: getInterconnectorUtilizationPct(
        corridor.currentFlowMw,
        corridor.availableCapacityMw,
      ),
    };
  }
  return {
    flowMw: last.flowMw,
    capacityMw: last.capacityMw,
    utilizationPct: last.utilizationPct,
  };
}

interface CorridorSeed {
  id: string;
  label: string;
  corridorName: string;
  fromZone: string;
  toZone: string;
  fromCountry: string;
  toCountry: string;
  start: [number, number];
  end: [number, number];
  bendX: number;
  bendY: number;
  labelDx: number;
  labelDy: number;
  technology: InterconnectorCorridor["technology"];
  voltageKv: number;
  lengthKm: number;
  tsoOperators: string;
  nominalCapacityMw: number;
  availableCapacityMw: number;
  currentFlowMw: number;
  status: "normal" | "limited";
  statusNote: string;
  fromPriceEur: number;
  toPriceEur: number;
}

const CORRIDOR_SEEDS: CorridorSeed[] = [
  // Norwegian internal zones
  {
    id: "NO4-NO3",
    label: "NO4–NO3",
    corridorName: "Northern Norway – Mid-Norway Spine",
    fromZone: "NO4",
    toZone: "NO3",
    fromCountry: "Norway",
    toCountry: "Norway",
    start: [19.2, 69.2],
    end: [10.6, 63.6],
    bendX: -38,
    bendY: -18,
    labelDx: -16,
    labelDy: -6,
    technology: "HVAC Overhead",
    voltageKv: 420,
    lengthKm: 615,
    tsoOperators: "Statnett",
    nominalCapacityMw: 1100,
    availableCapacityMw: 1100,
    currentFlowMw: 690,
    status: "normal",
    statusNote: "Hydro surplus moving south under normal grid limits",
    fromPriceEur: 14.2,
    toPriceEur: 21.8,
  },
  {
    id: "NO3-NO5",
    label: "NO3–NO5",
    corridorName: "Central Norway – Western Fjords Corridor",
    fromZone: "NO3",
    toZone: "NO5",
    fromCountry: "Norway",
    toCountry: "Norway",
    start: [10.6, 63.6],
    end: [6.2, 60.8],
    bendX: -32,
    bendY: -10,
    labelDx: -22,
    labelDy: -4,
    technology: "HVAC Overhead",
    voltageKv: 420,
    lengthKm: 340,
    tsoOperators: "Statnett",
    nominalCapacityMw: 950,
    availableCapacityMw: 950,
    currentFlowMw: 540,
    status: "normal",
    statusNote: "Balanced north–west hydro corridor transfer",
    fromPriceEur: 21.8,
    toPriceEur: 28.4,
  },
  {
    id: "NO5-NO1",
    label: "NO5–NO1",
    corridorName: "Western Norway – Eastern Norway Corridor",
    fromZone: "NO5",
    toZone: "NO1",
    fromCountry: "Norway",
    toCountry: "Norway",
    start: [6.2, 60.8],
    end: [10.7, 60.4],
    bendX: 0,
    bendY: -22,
    labelDx: 0,
    labelDy: -10,
    technology: "HVAC Overhead",
    voltageKv: 420,
    lengthKm: 260,
    tsoOperators: "Statnett",
    nominalCapacityMw: 3900,
    availableCapacityMw: 3600,
    currentFlowMw: 2180,
    status: "normal",
    statusNote: "Eastbound hydro supply feeding Oslo demand center",
    fromPriceEur: 28.4,
    toPriceEur: 31.2,
  },
  {
    id: "NO5-NO2",
    label: "NO5–NO2",
    corridorName: "Western Norway – Southern Export Link",
    fromZone: "NO5",
    toZone: "NO2",
    fromCountry: "Norway",
    toCountry: "Norway",
    start: [6.2, 60.8],
    end: [7.8, 58.7],
    bendX: -32,
    bendY: 0,
    labelDx: -30,
    labelDy: -4,
    technology: "HVAC Overhead",
    voltageKv: 420,
    lengthKm: 245,
    tsoOperators: "Statnett",
    nominalCapacityMw: 1650,
    availableCapacityMw: 1650,
    currentFlowMw: 1080,
    status: "normal",
    statusNote: "Feeding southern export hubs toward North Sea subsea links",
    fromPriceEur: 28.4,
    toPriceEur: 34.1,
  },
  {
    id: "NO1-NO2",
    label: "NO1–NO2",
    corridorName: "Oslofjord – Southern Norway Corridor",
    fromZone: "NO1",
    toZone: "NO2",
    fromCountry: "Norway",
    toCountry: "Norway",
    start: [10.7, 60.4],
    end: [7.8, 58.7],
    bendX: -4,
    bendY: -6,
    labelDx: -10,
    labelDy: -6,
    technology: "HVAC Overhead",
    voltageKv: 420,
    lengthKm: 225,
    tsoOperators: "Statnett",
    nominalCapacityMw: 2200,
    availableCapacityMw: 2200,
    currentFlowMw: 940,
    status: "normal",
    statusNote: "Balanced southbound transfer to NO2 export terminals",
    fromPriceEur: 31.2,
    toPriceEur: 34.1,
  },

  // Norway <-> Sweden border corridors
  {
    id: "NO4-SE1",
    label: "NO4–SE1",
    corridorName: "Ofoten – Porjus Northern Tie",
    fromZone: "NO4",
    toZone: "SE1",
    fromCountry: "Norway",
    toCountry: "Sweden",
    start: [19.2, 69.2],
    end: [20.2, 66.8],
    bendX: 28,
    bendY: -4,
    labelDx: 22,
    labelDy: -4,
    technology: "HVAC Overhead",
    voltageKv: 400,
    lengthKm: 230,
    tsoOperators: "Statnett ↔ Svenska kraftnät",
    nominalCapacityMw: 700,
    availableCapacityMw: 700,
    currentFlowMw: 460,
    status: "normal",
    statusNote: "Northern Arctic hydro exchange within nominal N-1 limits",
    fromPriceEur: 14.2,
    toPriceEur: 17.6,
  },
  {
    id: "NO3-SE2",
    label: "NO3–SE2",
    corridorName: "Nea – Järpströmmen Cross-Border",
    fromZone: "NO3",
    toZone: "SE2",
    fromCountry: "Norway",
    toCountry: "Sweden",
    start: [10.6, 63.6],
    end: [16.2, 63.2],
    bendX: 0,
    bendY: -22,
    labelDx: 0,
    labelDy: -10,
    technology: "HVAC Overhead",
    voltageKv: 400,
    lengthKm: 195,
    tsoOperators: "Statnett ↔ Svenska kraftnät",
    nominalCapacityMw: 1000,
    availableCapacityMw: 1000,
    currentFlowMw: 620,
    status: "normal",
    statusNote: "Mid-Scandinavian eastbound transfer from Trøndelag",
    fromPriceEur: 21.8,
    toPriceEur: 22.4,
  },
  {
    id: "NO1-SE3",
    label: "NO1–SE3",
    corridorName: "Hasle – Borgvik 400 kV Interconnector",
    fromZone: "NO1",
    toZone: "SE3",
    fromCountry: "Norway",
    toCountry: "Sweden",
    start: [10.7, 60.4],
    end: [15.6, 59.3],
    bendX: 4,
    bendY: -20,
    labelDx: 4,
    labelDy: -9,
    technology: "HVAC Overhead",
    voltageKv: 400,
    lengthKm: 215,
    tsoOperators: "Statnett ↔ Svenska kraftnät",
    nominalCapacityMw: 2145,
    availableCapacityMw: 2050,
    currentFlowMw: 1420,
    status: "normal",
    statusNote: "Primary Norway–Sweden southern AC exchange corridor",
    fromPriceEur: 31.2,
    toPriceEur: 36.3,
  },

  // Swedish internal zones
  {
    id: "SE1-SE2",
    label: "SE1–SE2",
    corridorName: "Swedish Cut 1 (Snitt 1) North Corridor",
    fromZone: "SE1",
    toZone: "SE2",
    fromCountry: "Sweden",
    toCountry: "Sweden",
    start: [20.2, 66.8],
    end: [16.2, 63.2],
    bendX: -12,
    bendY: -6,
    labelDx: -18,
    labelDy: -4,
    technology: "HVAC Overhead",
    voltageKv: 400,
    lengthKm: 420,
    tsoOperators: "Svenska kraftnät",
    nominalCapacityMw: 3300,
    availableCapacityMw: 2950,
    currentFlowMw: 2600,
    status: "limited",
    statusNote: "Cut 1 thermal & voltage stability headroom tight on high northern hydro output",
    fromPriceEur: 17.6,
    toPriceEur: 22.4,
  },
  {
    id: "SE2-SE3",
    label: "SE2–SE3",
    corridorName: "Swedish Cut 2 (Snitt 2) Backbone",
    fromZone: "SE2",
    toZone: "SE3",
    fromCountry: "Sweden",
    toCountry: "Sweden",
    start: [16.2, 63.2],
    end: [15.6, 59.3],
    bendX: 30,
    bendY: 0,
    labelDx: 24,
    labelDy: -4,
    technology: "HVAC Overhead",
    voltageKv: 400,
    lengthKm: 440,
    tsoOperators: "Svenska kraftnät",
    nominalCapacityMw: 7300,
    availableCapacityMw: 6800,
    currentFlowMw: 5420,
    status: "normal",
    statusNote: "High bulk transfer carrying northern hydro & wind to central load",
    fromPriceEur: 22.4,
    toPriceEur: 36.3,
  },
  {
    id: "SE3-SE4",
    label: "SE3–SE4",
    corridorName: "Swedish Cut 4 (Snitt 4) & SouthWest Link",
    fromZone: "SE3",
    toZone: "SE4",
    fromCountry: "Sweden",
    toCountry: "Sweden",
    start: [15.6, 59.3],
    end: [14.2, 56.6],
    bendX: 28,
    bendY: 0,
    labelDx: 22,
    labelDy: -4,
    technology: "HVAC & Submarine",
    voltageKv: 400,
    lengthKm: 330,
    tsoOperators: "Svenska kraftnät",
    nominalCapacityMw: 5400,
    availableCapacityMw: 4800,
    currentFlowMw: 3920,
    status: "normal",
    statusNote: "Southbound flow feeding Skåne and continental export interconnectors",
    fromPriceEur: 36.3,
    toPriceEur: 48.5,
  },

  // Norway & Sweden -> GB / Finland / Denmark / Poland / Lithuania
  {
    id: "NO2-GB",
    label: "NO2–GB",
    corridorName: "North Sea Link (NSL)",
    fromZone: "NO2",
    toZone: "GB",
    fromCountry: "Norway",
    toCountry: "Great Britain",
    start: [7.8, 58.7],
    end: [-1.8, 53.6],
    bendX: -22,
    bendY: -32,
    labelDx: -12,
    labelDy: -8,
    technology: "HVDC Subsea Cable",
    voltageKv: 525,
    lengthKm: 720,
    tsoOperators: "Statnett ↔ National Grid",
    nominalCapacityMw: 1400,
    availableCapacityMw: 1400,
    currentFlowMw: 1400,
    status: "limited",
    statusNote: "Full 100% NTC export saturation driven by GB price spread",
    fromPriceEur: 34.1,
    toPriceEur: 86.4,
  },
  {
    id: "NO2-DK1",
    label: "NO2–DK1",
    corridorName: "Skagerrak 1–4 HVDC",
    fromZone: "NO2",
    toZone: "DK1",
    fromCountry: "Norway",
    toCountry: "Denmark",
    start: [7.8, 58.7],
    end: [9.2, 56.2],
    bendX: -32,
    bendY: 4,
    labelDx: -26,
    labelDy: -2,
    technology: "HVDC Subsea Cable",
    voltageKv: 500,
    lengthKm: 240,
    tsoOperators: "Statnett ↔ Energinet",
    nominalCapacityMw: 1632,
    availableCapacityMw: 1632,
    currentFlowMw: 1210,
    status: "normal",
    statusNote: "Nominal subsea hydro export into West Denmark",
    fromPriceEur: 34.1,
    toPriceEur: 54.8,
  },
  {
    id: "SE1-FI",
    label: "SE1–FI",
    corridorName: "Northern Sweden – Finland AC Tie",
    fromZone: "SE1",
    toZone: "FI",
    fromCountry: "Sweden",
    toCountry: "Finland",
    start: [20.2, 66.8],
    end: [26.2, 63.6],
    bendX: 28,
    bendY: -22,
    labelDx: 16,
    labelDy: -8,
    technology: "HVAC Overhead",
    voltageKv: 400,
    lengthKm: 310,
    tsoOperators: "Svenska kraftnät ↔ Fingrid",
    nominalCapacityMw: 1500,
    availableCapacityMw: 1500,
    currentFlowMw: 1120,
    status: "normal",
    statusNote: "Cross-border Bothnian bay AC transfer to northern Finland",
    fromPriceEur: 17.6,
    toPriceEur: 41.2,
  },
  {
    id: "SE2-FI",
    label: "SE2–FI",
    corridorName: "Fenno-Skan & Bothnian HVDC",
    fromZone: "SE2",
    toZone: "FI",
    fromCountry: "Sweden",
    toCountry: "Finland",
    start: [16.2, 63.2],
    end: [26.2, 63.6],
    bendX: 0,
    bendY: 22,
    labelDx: 0,
    labelDy: 9,
    technology: "HVDC Subsea Cable",
    voltageKv: 500,
    lengthKm: 270,
    tsoOperators: "Svenska kraftnät ↔ Fingrid",
    nominalCapacityMw: 1500,
    availableCapacityMw: 1500,
    currentFlowMw: 980,
    status: "normal",
    statusNote: "Nominal eastbound power flow across Gulf of Bothnia",
    fromPriceEur: 22.4,
    toPriceEur: 41.2,
  },
  {
    id: "SE3-DK1",
    label: "SE3–DK1",
    corridorName: "Konti-Skan 1 & 2",
    fromZone: "SE3",
    toZone: "DK1",
    fromCountry: "Sweden",
    toCountry: "Denmark",
    start: [15.6, 59.3],
    end: [9.2, 56.2],
    bendX: -4,
    bendY: -4,
    labelDx: 10,
    labelDy: 6,
    technology: "HVDC Subsea Cable",
    voltageKv: 285,
    lengthKm: 180,
    tsoOperators: "Svenska kraftnät ↔ Energinet",
    nominalCapacityMw: 740,
    availableCapacityMw: 740,
    currentFlowMw: 610,
    status: "normal",
    statusNote: "Normal Kattegat HVDC transfer toward Jutland",
    fromPriceEur: 36.3,
    toPriceEur: 54.8,
  },
  {
    id: "SE4-DK2",
    label: "SE4–DK2",
    corridorName: "Øresund 400 kV AC Corridor",
    fromZone: "SE4",
    toZone: "DK2",
    fromCountry: "Sweden",
    toCountry: "Denmark",
    start: [14.2, 56.6],
    end: [11.8, 55.5],
    bendX: 16,
    bendY: 16,
    labelDx: 16,
    labelDy: 8,
    technology: "HVAC & Submarine",
    voltageKv: 400,
    lengthKm: 55,
    tsoOperators: "Svenska kraftnät ↔ Energinet",
    nominalCapacityMw: 1700,
    availableCapacityMw: 1700,
    currentFlowMw: 1140,
    status: "normal",
    statusNote: "Steady AC exchange across Øresund toward Zealand",
    fromPriceEur: 48.5,
    toPriceEur: 56.1,
  },
  {
    id: "SE4-PL",
    label: "SE4–PL",
    corridorName: "SwePol Link",
    fromZone: "SE4",
    toZone: "PL",
    fromCountry: "Sweden",
    toCountry: "Poland",
    start: [14.2, 56.6],
    end: [18.2, 53.3],
    bendX: 22,
    bendY: 4,
    labelDx: 18,
    labelDy: 2,
    technology: "HVDC Subsea Cable",
    voltageKv: 450,
    lengthKm: 254,
    tsoOperators: "Svenska kraftnät ↔ PSE",
    nominalCapacityMw: 600,
    availableCapacityMw: 600,
    currentFlowMw: 580,
    status: "limited",
    statusNote: "Near maximum export capacity toward northern Poland",
    fromPriceEur: 48.5,
    toPriceEur: 89.3,
  },
  {
    id: "SE4-LT",
    label: "SE4–LT",
    corridorName: "NordBalt HVDC",
    fromZone: "SE4",
    toZone: "LT",
    fromCountry: "Sweden",
    toCountry: "Lithuania",
    start: [14.2, 56.6],
    end: [23.9, 55.3],
    bendX: 0,
    bendY: -22,
    labelDx: 0,
    labelDy: -8,
    technology: "HVDC Subsea Cable",
    voltageKv: 300,
    lengthKm: 450,
    tsoOperators: "Svenska kraftnät ↔ Litgrid",
    nominalCapacityMw: 700,
    availableCapacityMw: 700,
    currentFlowMw: 670,
    status: "limited",
    statusNote: "Near full capacity eastbound across the Baltic Sea",
    fromPriceEur: 48.5,
    toPriceEur: 68.9,
  },

  // Denmark internal & continental links
  {
    id: "DK1-DK2",
    label: "DK1–DK2",
    corridorName: "Storebælt (Great Belt) HVDC",
    fromZone: "DK1",
    toZone: "DK2",
    fromCountry: "Denmark",
    toCountry: "Denmark",
    start: [9.2, 56.2],
    end: [11.8, 55.5],
    bendX: 0,
    bendY: -24,
    labelDx: 0,
    labelDy: -12,
    technology: "HVDC Subsea Cable",
    voltageKv: 400,
    lengthKm: 58,
    tsoOperators: "Energinet",
    nominalCapacityMw: 600,
    availableCapacityMw: 600,
    currentFlowMw: 410,
    status: "normal",
    statusNote: "Synchronizing West and East Danish price areas",
    fromPriceEur: 54.8,
    toPriceEur: 56.1,
  },
  {
    id: "DK1-DE",
    label: "DK1–DE",
    corridorName: "Jutland – Schleswig-Holstein Corridor",
    fromZone: "DK1",
    toZone: "DE",
    fromCountry: "Denmark",
    toCountry: "Germany",
    start: [9.2, 56.2],
    end: [10.4, 53.1],
    bendX: -34,
    bendY: 0,
    labelDx: -26,
    labelDy: -2,
    technology: "HVAC Overhead",
    voltageKv: 400,
    lengthKm: 175,
    tsoOperators: "Energinet ↔ TenneT DE",
    nominalCapacityMw: 1900,
    availableCapacityMw: 1480,
    currentFlowMw: 1180,
    status: "limited",
    statusNote: "420 MW thermal derating active on cross-border circuit",
    fromPriceEur: 54.8,
    toPriceEur: 74.2,
  },
  {
    id: "DK2-DE",
    label: "DK2–DE",
    corridorName: "Kontek & Kriegers Flak CGS",
    fromZone: "DK2",
    toZone: "DE",
    fromCountry: "Denmark",
    toCountry: "Germany",
    start: [11.8, 55.5],
    end: [10.4, 53.1],
    bendX: 20,
    bendY: 4,
    labelDx: 24,
    labelDy: 2,
    technology: "HVDC Subsea Cable",
    voltageKv: 400,
    lengthKm: 170,
    tsoOperators: "Energinet ↔ 50Hertz",
    nominalCapacityMw: 1000,
    availableCapacityMw: 1000,
    currentFlowMw: 720,
    status: "normal",
    statusNote: "Offshore wind combined grid solution operating nominally",
    fromPriceEur: 56.1,
    toPriceEur: 74.2,
  },

  // Finland & Baltics -> Poland
  {
    id: "FI-EE",
    label: "FI–EE",
    corridorName: "EstLink 1 & EstLink 2",
    fromZone: "FI",
    toZone: "EE",
    fromCountry: "Finland",
    toCountry: "Estonia",
    start: [26.2, 63.6],
    end: [25.6, 58.8],
    bendX: 22,
    bendY: 0,
    labelDx: 24,
    labelDy: -4,
    technology: "HVDC Subsea Cable",
    voltageKv: 450,
    lengthKm: 171,
    tsoOperators: "Fingrid ↔ Elering",
    nominalCapacityMw: 1000,
    availableCapacityMw: 1000,
    currentFlowMw: 840,
    status: "normal",
    statusNote: "High Baltic import utilization via Gulf of Finland subsea cables",
    fromPriceEur: 41.2,
    toPriceEur: 62.5,
  },
  {
    id: "EE-LV",
    label: "EE–LV",
    corridorName: "Estonia–Latvia 330 kV Corridor",
    fromZone: "EE",
    toZone: "LV",
    fromCountry: "Estonia",
    toCountry: "Latvia",
    start: [25.6, 58.8],
    end: [24.9, 57.0],
    bendX: 30,
    bendY: -4,
    labelDx: 26,
    labelDy: -4,
    technology: "HVAC Overhead",
    voltageKv: 330,
    lengthKm: 215,
    tsoOperators: "Elering ↔ AST",
    nominalCapacityMw: 1250,
    availableCapacityMw: 1250,
    currentFlowMw: 710,
    status: "normal",
    statusNote: "Southbound transit supporting Baltic synchronous reserve",
    fromPriceEur: 62.5,
    toPriceEur: 66.1,
  },
  {
    id: "LV-LT",
    label: "LV–LT",
    corridorName: "Latvia–Lithuania Interconnector",
    fromZone: "LV",
    toZone: "LT",
    fromCountry: "Latvia",
    toCountry: "Lithuania",
    start: [24.9, 57.0],
    end: [23.9, 55.3],
    bendX: 30,
    bendY: 4,
    labelDx: 26,
    labelDy: 2,
    technology: "HVAC Overhead",
    voltageKv: 330,
    lengthKm: 195,
    tsoOperators: "AST ↔ Litgrid",
    nominalCapacityMw: 1350,
    availableCapacityMw: 1350,
    currentFlowMw: 640,
    status: "normal",
    statusNote: "Steady cross-border flow into Lithuania",
    fromPriceEur: 66.1,
    toPriceEur: 68.9,
  },
  {
    id: "LT-PL",
    label: "LT–PL",
    corridorName: "LitPol Link",
    fromZone: "LT",
    toZone: "PL",
    fromCountry: "Lithuania",
    toCountry: "Poland",
    start: [23.9, 55.3],
    end: [18.2, 53.3],
    bendX: 10,
    bendY: 26,
    labelDx: 6,
    labelDy: 10,
    technology: "HVDC Back-to-Back",
    voltageKv: 400,
    lengthKm: 163,
    tsoOperators: "Litgrid ↔ PSE",
    nominalCapacityMw: 1000,
    availableCapacityMw: 1000,
    currentFlowMw: 880,
    status: "limited",
    statusNote: "Approaching 90% NTC threshold on peak demand ramp",
    fromPriceEur: 68.9,
    toPriceEur: 89.3,
  },
];

export const INTERCONNECTOR_CORRIDORS: InterconnectorCorridor[] = CORRIDOR_SEEDS.map((seed, index) => ({
  ...seed,
  historyByRange: buildHistorySeries(
    seed.currentFlowMw,
    seed.availableCapacityMw,
    Math.abs(seed.toPriceEur - seed.fromPriceEur),
    index + 3,
  ),
}));
