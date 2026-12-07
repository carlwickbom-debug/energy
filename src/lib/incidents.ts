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
  affectedAsset: string;
  status: string;
  tso: string;
  startedAt: string;
  expectedResolution: string;
  age: string;
  summary: string;
  corridorId?: string;
}

export const SYSTEM_INCIDENTS: SystemIncident[] = [
  {
    id: "inc-se3-hydro",
    severity: "S2",
    level: "moderate",
    category: "Generation Outage",
    title: "Hydro unit maintenance",
    detail: "SE3 · 280 MW unavailable",
    area: "SE3",
    country: "Sweden",
    impactMw: 280,
    affectedAsset: "Göta Älv & Klarälven hydro group",
    status: "Active · Ongoing",
    tso: "Svenska kraftnät",
    startedAt: "Today 04:15 CET",
    expectedResolution: "Today 18:00 CET",
    age: "14h",
    summary:
      "Scheduled turbine governor and intake gate inspection reduces regulating hydro reserve in SE3 by 280 MW. Internal SE2–SE3 imports are compensating.",
    corridorId: "SE2-SE3",
  },
  {
    id: "inc-dk1-de",
    severity: "S1",
    level: "low",
    category: "Transmission Constraint",
    title: "Interconnector capacity reduced",
    detail: "DK1–DE · 420 MW",
    area: "DK1–DE",
    country: "Denmark",
    impactMw: 420,
    affectedAsset: "Kassø–Audorf 400 kV circuit",
    status: "Active · Derated",
    tso: "Energinet / TenneT DE",
    startedAt: "Today 15:00 CET",
    expectedResolution: "Tomorrow 06:00 CET",
    age: "3h",
    summary:
      "Available Net Transfer Capacity on the Jutland–Germany corridor is derated from 1,900 MW to 1,480 MW due to transformer thermal limits.",
    corridorId: "DK1-DE",
  },
  {
    id: "inc-no2-wind",
    severity: "S1",
    level: "low",
    category: "Wind Forecast Revision",
    title: "Wind forecast revision",
    detail: "NO2 · −680 MW expected",
    area: "NO2",
    country: "Norway",
    impactMw: 680,
    affectedAsset: "Rogaland & Agder coastal wind portfolio",
    status: "Monitoring",
    tso: "Statnett",
    startedAt: "Today 17:10 CET",
    expectedResolution: "Tonight 23:30 CET",
    age: "1h",
    summary:
      "A faster-than-forecast North Sea trough lowers expected wind output across NO2 by 680 MW over the evening peak window.",
    corridorId: "NO2-GB",
  },
  {
    id: "inc-se1-se2",
    severity: "S2",
    level: "moderate",
    category: "Corridor Congestion",
    title: "North–south bottleneck advisory",
    detail: "SE1–SE2 · 350 MW margin tight",
    area: "SE1–SE2",
    country: "Sweden",
    impactMw: 350,
    affectedAsset: "Cut 1 / Cut 2 400 kV AC corridor",
    status: "Active · Congestion",
    tso: "Svenska kraftnät",
    startedAt: "Today 12:30 CET",
    expectedResolution: "Today 22:00 CET",
    age: "5h",
    summary:
      "High northern hydro and wind generation pushes Cut 1/2 flows near 88% NTC, tightening voltage stability headroom between SE1 and SE2.",
    corridorId: "SE1-SE2",
  },
];
