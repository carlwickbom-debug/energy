export interface IncidentCorridorImpact {
  name: string;
  inArea?: string;
  outArea?: string;
  installedMw: number;
  availableMw: number;
  unavailableMw: number;
}

export interface SystemIncident {
  id: string;
  severity: "S1" | "S2" | "S3";
  level: "low" | "moderate" | "high";
  category: string;
  title: string;
  detail: string;
  area: string;
  country: string;
  impactMw: number;
  installedMw?: number;
  availableMw?: number;
  unavailabilityType?: "Forced" | "Planned" | "Unknown";
  fuelType?: string;
  unitName?: string;
  reason?: string;
  remarks?: string;
  publicationIso?: string;
  version?: number;
  acerId?: string;
  affectedAsset: string;
  affectedCorridors?: IncidentCorridorImpact[];
  status: string;
  tso: string;
  startedAt: string;
  expectedResolution: string;
  startIso?: string;
  stopIso?: string;
  age: string;
  summary: string;
  corridorId?: string;
  externalUrl?: string;
}
