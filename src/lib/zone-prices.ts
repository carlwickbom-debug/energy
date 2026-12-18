import type { InterconnectorCorridor } from "@/lib/interconnectors";

export type ZonePriceTier = "low" | "moderate" | "elevated" | "high" | "unknown";

export interface ZonePriceTierMeta {
  tier: ZonePriceTier;
  label: string;
  shortLabel: string;
  rangeHint: string;
}

export interface ZoneCorridorSpread {
  corridorId: string;
  corridorName: string;
  peerZone: string;
  peerCountry: string;
  direction: "export" | "import";
  flowMw: number;
  capacityMw: number;
  utilizationPct: number;
  status: "normal" | "limited";
  peerPriceEur: number | null;
  spreadEur: number | null;
}

export interface ZonePriceComparison {
  zone: string;
  priceEur: number | null;
  tier: ZonePriceTierMeta;
  nordicAverageEur: number | null;
  nordicMinEur: number | null;
  nordicMaxEur: number | null;
  pricedZoneCount: number;
  deltaVsAvgEur: number | null;
  deltaVsAvgPct: number | null;
  rank: { position: number; total: number } | null;
  connectedCorridors: ZoneCorridorSpread[];
}

export interface ZoneHourlyPricePoint {
  timestamp: string;
  label: string;
  priceEur: number;
  isCurrent?: boolean;
}

export interface ZonePriceSourceMeta {
  provider: string;
  market: string;
  note: string;
}

export const SUPPORTED_MAP_ZONES = [
  "NO1",
  "NO2",
  "NO3",
  "NO4",
  "NO5",
  "SE1",
  "SE2",
  "SE3",
  "SE4",
  "FI",
  "DK1",
  "DK2",
  "EE",
  "LV",
  "LT",
  "GB",
  "DE",
  "PL",
] as const;

export function isSupportedMapZone(zone: string): boolean {
  return (SUPPORTED_MAP_ZONES as readonly string[]).includes(zone);
}

export function classifyZonePriceTier(eurMwh: number | null | undefined): ZonePriceTierMeta {
  if (typeof eurMwh !== "number" || !Number.isFinite(eurMwh)) {
    return {
      tier: "unknown",
      label: "Price unavailable",
      shortLabel: "N/A",
      rangeHint: "No live price feed",
    };
  }
  if (eurMwh < 30) {
    return {
      tier: "low",
      label: eurMwh < 0 ? "Negative / surplus" : "Low spot price",
      shortLabel: "Low",
      rangeHint: "< 30 €/MWh",
    };
  }
  if (eurMwh < 60) {
    return {
      tier: "moderate",
      label: "Balanced spot price",
      shortLabel: "Balanced",
      rangeHint: "30–60 €/MWh",
    };
  }
  if (eurMwh < 100) {
    return {
      tier: "elevated",
      label: "Elevated price",
      shortLabel: "Elevated",
      rangeHint: "60–100 €/MWh",
    };
  }
  return {
    tier: "high",
    label: "High price peak",
    shortLabel: "High",
    rangeHint: "100+ €/MWh",
  };
}

export function formatCompactZonePrice(eurMwh: number | null | undefined): string {
  if (typeof eurMwh !== "number" || !Number.isFinite(eurMwh)) return "—";
  const rounded = Math.round(eurMwh);
  if (Object.is(rounded, -0)) return "0€";
  return `${rounded}€`;
}

export function computeZonePriceComparison(
  zonePrices: Record<string, number | null | undefined>,
  targetZone: string,
  corridors: InterconnectorCorridor[],
): ZonePriceComparison {
  const rawPrice = zonePrices[targetZone];
  const priceEur = typeof rawPrice === "number" && Number.isFinite(rawPrice) ? Number(rawPrice.toFixed(2)) : null;
  const tier = classifyZonePriceTier(priceEur);

  const validEntries = Object.entries(zonePrices)
    .filter((entry): entry is [string, number] => typeof entry[1] === "number" && Number.isFinite(entry[1]))
    .sort((a, b) => a[1] - b[1]);

  const pricedZoneCount = validEntries.length;
  const nordicAverageEur =
    pricedZoneCount > 0
      ? Number((validEntries.reduce((sum, [, val]) => sum + val, 0) / pricedZoneCount).toFixed(2))
      : null;
  const nordicMinEur = pricedZoneCount > 0 ? Number(validEntries[0][1].toFixed(2)) : null;
  const nordicMaxEur = pricedZoneCount > 0 ? Number(validEntries[pricedZoneCount - 1][1].toFixed(2)) : null;

  const deltaVsAvgEur =
    priceEur !== null && nordicAverageEur !== null
      ? Number((priceEur - nordicAverageEur).toFixed(2))
      : null;
  const deltaVsAvgPct =
    deltaVsAvgEur !== null && nordicAverageEur !== null && Math.abs(nordicAverageEur) >= 0.5
      ? Number(((deltaVsAvgEur / Math.abs(nordicAverageEur)) * 100).toFixed(1))
      : null;

  const rankIndex = validEntries.findIndex(([code]) => code === targetZone);
  const rank =
    rankIndex >= 0 ? { position: rankIndex + 1, total: pricedZoneCount } : null;

  const connectedCorridors: ZoneCorridorSpread[] = corridors
    .filter((c) => c.fromZone === targetZone || c.toZone === targetZone)
    .map((c) => {
      const isExport = c.fromZone === targetZone;
      const peerZone = isExport ? c.toZone : c.fromZone;
      const peerCountry = isExport ? c.toCountry : c.fromCountry;
      const fallbackPeer = isExport ? c.toPriceEur : c.fromPriceEur;
      const mapPeer = zonePrices[peerZone];
      const peerPriceEur =
        typeof mapPeer === "number" && Number.isFinite(mapPeer)
          ? Number(mapPeer.toFixed(2))
          : typeof fallbackPeer === "number" && Number.isFinite(fallbackPeer)
            ? Number(fallbackPeer.toFixed(2))
            : null;
      const spreadEur =
        priceEur !== null && peerPriceEur !== null
          ? Number((peerPriceEur - priceEur).toFixed(2))
          : null;
      const utilizationPct =
        c.availableCapacityMw > 0
          ? Number(Math.min(100, (c.currentFlowMw / c.availableCapacityMw) * 100).toFixed(1))
          : 0;
      return {
        corridorId: c.id,
        corridorName: c.corridorName,
        peerZone,
        peerCountry,
        direction: isExport ? "export" : "import",
        flowMw: c.currentFlowMw,
        capacityMw: c.availableCapacityMw,
        utilizationPct,
        status: c.status,
        peerPriceEur,
        spreadEur,
      };
    });

  return {
    zone: targetZone,
    priceEur,
    tier,
    nordicAverageEur,
    nordicMinEur,
    nordicMaxEur,
    pricedZoneCount,
    deltaVsAvgEur,
    deltaVsAvgPct,
    rank,
    connectedCorridors,
  };
}

export function getZonePriceSourceMeta(zone: string): ZonePriceSourceMeta {
  if (zone.startsWith("SE")) {
    return {
      provider: "Elprisetjustnu.se",
      market: "Nord Pool Day-Ahead (EUR)",
      note: "Swedish bidding zone spot auction (hourly / 15-min converted to EUR/MWh).",
    };
  }
  if (zone.startsWith("NO")) {
    return {
      provider: "Hvakosterstrommen.no",
      market: "Nord Pool Day-Ahead (EUR)",
      note: "Norwegian bidding zone spot price from hydro-dominated price areas.",
    };
  }
  if (zone === "DK1" || zone === "DK2") {
    return {
      provider: "Energinet Energi Data Service",
      market: "Nord Pool Day-Ahead (EUR)",
      note: "Danish day-ahead zonal price coupled to Nordic & Continental interconnectors.",
    };
  }
  if (zone === "DE") {
    return {
      provider: "Energy-Charts / Energinet",
      market: "EPEX / SDAC DE-LU (EUR)",
      note: "Germany-Luxembourg bidding zone price coupled via Kontek, SKagerrak & Hansa links.",
    };
  }
  if (zone === "GB") {
    return {
      provider: "Elexon BMRS + ECB FX",
      market: "APXMIDP Market Index (GBP -> EUR)",
      note: "Great Britain half-hourly market index converted live to EUR/MWh via ECB reference rate.",
    };
  }
  return {
    provider: "Energy-Charts ENTSO-E",
    market: "SDAC Day-Ahead (EUR)",
    note: "Cross-zonal day-ahead auction price reported in EUR/MWh.",
  };
}

export function buildZoneHourlyChart(points: ZoneHourlyPricePoint[]) {
  const width = 320;
  const height = 104;
  const padX = 10;
  const padY = 12;
  const usableW = width - padX * 2;
  const usableH = height - padY * 2;

  if (points.length === 0) {
    return {
      width,
      height,
      minEur: null as number | null,
      maxEur: null as number | null,
      axisMinEur: null as number | null,
      axisMaxEur: null as number | null,
      avgEur: null as number | null,
      peakLabel: null as string | null,
      troughLabel: null as string | null,
      linePath: "",
      areaPath: "",
      coords: [] as Array<{ x: number; y: number; point: ZoneHourlyPricePoint }>,
    };
  }

  let minPoint = points[0];
  let maxPoint = points[0];
  let sum = 0;

  for (const pt of points) {
    if (pt.priceEur < minPoint.priceEur) minPoint = pt;
    if (pt.priceEur > maxPoint.priceEur) maxPoint = pt;
    sum += pt.priceEur;
  }

  const rawRange = maxPoint.priceEur - minPoint.priceEur;
  const minVal = rawRange < 2 ? minPoint.priceEur - 2 : minPoint.priceEur - rawRange * 0.1;
  const maxVal = rawRange < 2 ? maxPoint.priceEur + 2 : maxPoint.priceEur + rawRange * 0.1;
  const span = Math.max(1, maxVal - minVal);

  const coords = points.map((point, idx) => {
    const x =
      points.length <= 1
        ? padX + usableW / 2
        : padX + (idx / (points.length - 1)) * usableW;
    const y = padY + (1 - (point.priceEur - minVal) / span) * usableH;
    return { x, y, point };
  });

  const linePath = coords
    .map((c, idx) => `${idx === 0 ? "M" : "L"}${c.x.toFixed(1)},${c.y.toFixed(1)}`)
    .join(" ");
  const areaPath =
    coords.length > 0
      ? `${linePath} L${coords[coords.length - 1].x.toFixed(1)},${(height - padY).toFixed(1)} L${coords[0].x.toFixed(1)},${(height - padY).toFixed(1)} Z`
      : "";

  return {
    width,
    height,
    minEur: Number(minPoint.priceEur.toFixed(2)),
    maxEur: Number(maxPoint.priceEur.toFixed(2)),
    axisMinEur: Number(minVal.toFixed(2)),
    axisMaxEur: Number(maxVal.toFixed(2)),
    avgEur: Number((sum / points.length).toFixed(2)),
    peakLabel: maxPoint.label,
    troughLabel: minPoint.label,
    linePath,
    areaPath,
    coords,
  };
}
