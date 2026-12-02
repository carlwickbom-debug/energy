export type DataStatus = "live" | "mock" | "estimated" | "stale" | "unavailable";

export interface NormalizedPoint {
  timestamp: string;
  timeEnd?: string;
  country: string;
  biddingZone?: string;
  category: string;
  subcategory: string;
  value: number;
  unit: "MW" | "MWh" | "EUR/MWh" | "°C" | "km/h" | "W/m²" | "mm" | "%";
  status: DataStatus;
  source: string;
  sourceUrl?: string;
  retrievedAt: string;
  quality: "high" | "medium" | "low";
}

export interface EnergyProvider {
  id: string;
  name: string;
  enabled: boolean;
  getOverview(country: string): Promise<NormalizedPoint[]>;
}
