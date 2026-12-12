export type FlowTimeHorizon = "1H" | "24H" | "7D" | "30D";

export interface InterconnectorHistoryPoint {
  label: string;
  flowMw: number;
  capacityMw: number;
  utilizationPct: number;
  priceSpreadEur: number;
}

export interface CorridorMetadata {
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
}

export interface InterconnectorCorridor extends CorridorMetadata {
  availableCapacityMw: number;
  currentFlowMw: number;
  status: "normal" | "limited";
  statusNote: string;
  fromPriceEur: number | null;
  toPriceEur: number | null;
  dataSource: string;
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
  if (!Number.isFinite(flowMw)) return unit === "GW" ? "— GW" : "— MW";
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

export const CORRIDOR_METADATA: CorridorMetadata[] = [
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
    labelDx: -14,
    labelDy: 6,
    technology: "HVAC Overhead",
    voltageKv: 420,
    lengthKm: 225,
    tsoOperators: "Statnett",
    nominalCapacityMw: 2200,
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
  },
];
