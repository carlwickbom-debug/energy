import type { SystemIncident } from "@/lib/incidents";
import { formatIsoDateTime } from "@/lib/timestamp-format";

export interface RawSubSourceEntry {
  rawName: string;
  fuelCategory: string;
  latestMw: number;
  avgMw: number;
  minMw: number;
  maxMw: number;
  series: Array<{ timestamp: string; value: number }>;
}

export interface InstalledTechnologyEntry {
  rawName: string;
  fuelCategory: string;
  capacityMw: number;
}

export interface CountryMixEntry {
  country: string;
  code: string;
  generationMw: number;
  consumptionMw: number;
  mix: Record<string, number>;
}

export interface HourlyPriceEntry {
  timestamp: string;
  priceEur: number;
}

export interface GenerationDetailsPayload {
  subSources: RawSubSourceEntry[];
  installedByTechnology: InstalledTechnologyEntry[];
  countryBreakdown: CountryMixEntry[];
  zonePrices: Record<string, number>;
  hourlyPrices: HourlyPriceEntry[];
  priceZone: string;
  priceSource: string;
  incidents: SystemIncident[];
  measuredAt: string;
}

export interface FuelSubSourceStat {
  rawName: string;
  label: string;
  sector: string;
  dispatchRole: string;
  description: string;
  latestMw: number;
  avgMw: number;
  minMw: number;
  maxMw: number;
  shareOfFuelPct: number;
  installedMw: number | null;
  capacityFactorPct: number | null;
  series: Array<{ timestamp: string; value: number }>;
}

export interface FuelSectorAllocation {
  sector: string;
  mw: number;
  sharePct: number;
  subSourceLabels: string[];
  roleSummary: string;
}

export interface FuelCountryFootprint {
  country: string;
  code: string;
  mw: number;
  sharePct: number;
  countryTotalMw: number;
  fuelShareInCountryPct: number;
}

export interface FuelFacilitySpec {
  id: string;
  name: string;
  operator: string;
  country: string;
  zone: string;
  fuelCategory: string;
  subSourceLabel: string;
  sector: string;
  capacityMw: number;
  commissioning: string;
}

export interface EnrichedFuelFacility extends FuelFacilitySpec {
  status: "Active" | "Partial outage" | "Outage";
  unavailableMw: number;
  activeIncidentId?: string;
  activeIncidentTitle?: string;
}

export interface FuelCostBenchmark {
  lcoeRangeEurMwh: [number, number];
  srmcRangeEurMwh: [number, number];
  co2IntensityGPerKwh: number;
  costDrivers: string;
  pricingMechanism: string;
}

export interface FuelTrendPoint {
  label: string;
  outputMw: number;
  totalMw: number;
  sharePct: number;
  rollingAvgMw: number;
  spotEurMwh: number | null;
}

export interface GenerationSourceDeepDive {
  fuelLabel: string;
  country: string;
  color: string;
  description: string;
  primaryRole: string;
  stats: {
    currentMw: number;
    periodAvgMw: number;
    minMw: number;
    maxMw: number;
    medianMw: number;
    stdDevMw: number;
    volatilityPct: number;
    shareOfMixPct: number;
    installedMw: number | null;
    capacityFactorPct: number | null;
    spareHeadroomMw: number | null;
    peakLabel: string;
    minLabel: string;
    unavailableMw: number;
    activeOutageCount: number;
    intervalCount: number;
  };
  subSources: FuelSubSourceStat[];
  sectors: FuelSectorAllocation[];
  countryFootprint: FuelCountryFootprint[];
  economics: {
    priceZone: string;
    priceSource: string;
    liveSpotEurMwh: number | null;
    simpleAvgPriceEurMwh: number | null;
    capturedPriceEurMwh: number | null;
    captureFactorPct: number | null;
    priceMinEurMwh: number | null;
    priceMaxEurMwh: number | null;
    estimatedRevenueEurPerHour: number | null;
    estimatedPeriodRevenueEur: number | null;
    benchmark: FuelCostBenchmark;
    spreadVsSrmcMidEurMwh: number | null;
    zonePrices: Array<{ zone: string; priceEur: number }>;
  };
  trends: {
    deltaMw: number;
    deltaPct: number;
    momentum: "Rising" | "Falling" | "Steady";
    rampRateMwPerStep: number;
    peakToTroughMw: number;
    peakToTroughPct: number;
    points: FuelTrendPoint[];
    hoursPerInterval: number;
  };
  stations: EnrichedFuelFacility[];
  outages: SystemIncident[];
}

export const COUNTRY_TO_ZONES: Record<string, string[]> = {
  "Nordic & Baltic": ["SE1", "SE2", "SE3", "SE4", "NO1", "NO2", "NO3", "NO4", "NO5", "DK1", "DK2", "FI", "EE", "LV", "LT"],
  Sweden: ["SE1", "SE2", "SE3", "SE4"],
  Norway: ["NO1", "NO2", "NO3", "NO4", "NO5"],
  Denmark: ["DK1", "DK2"],
  Finland: ["FI"],
  Estonia: ["EE"],
  Latvia: ["LV"],
  Lithuania: ["LT"],
};

export const COUNTRY_PRIMARY_ZONE: Record<string, string> = {
  "Nordic & Baltic": "SE3",
  Sweden: "SE3",
  Norway: "NO1",
  Denmark: "DK1",
  Finland: "FI",
  Estonia: "EE",
  Latvia: "LV",
  Lithuania: "LT",
};

export const FUEL_DESCRIPTIONS: Record<string, { role: string; description: string }> = {
  Hydro: {
    role: "Dispatchable balancing & baseload storage",
    description:
      "Reservoir dams, run-of-river plants, and pumped-storage stations across Norway, Sweden, Finland, and Latvia providing primary frequency regulation and seasonal energy storage.",
  },
  Wind: {
    role: "Variable weather-driven generation",
    description:
      "Onshore ridges and Baltic/North Sea offshore arrays supplying low-marginal-cost power with high diurnal and synoptic wind variability.",
  },
  Nuclear: {
    role: "Synchronous zero-carbon baseload",
    description:
      "High-capacity-factor pressurized and boiling water reactors in central Sweden (SE3) and southern Finland anchoring grid inertia and winter supply security.",
  },
  Thermal: {
    role: "Dispatchable CHP & peak reserve",
    description:
      "Combined heat and power (CHP) district heating units, gas turbines, oil-shale, coal, and condensing plants ramping up during cold snaps and low-wind hours.",
  },
  Biomass: {
    role: "Renewable CHP & forestry co-generation",
    description:
      "Forestry residue, black liquor, wood pellet, and biogas plants integrated with Nordic pulp/paper industry and municipal district heating networks.",
  },
  Solar: {
    role: "Midday distributed & utility PV",
    description:
      "Rooftop commercial/residential and ground-mounted solar arrays concentrated in Denmark, southern Sweden, and the Baltic states.",
  },
  Other: {
    role: "Industrial recovery, waste & storage",
    description:
      "Waste-to-energy CHP, industrial autoproducers, battery energy storage discharge, and miscellaneous synchronous sources.",
  },
};

export const FUEL_COST_BENCHMARKS: Record<string, FuelCostBenchmark> = {
  Hydro: {
    lcoeRangeEurMwh: [28, 58],
    srmcRangeEurMwh: [1, 8],
    co2IntensityGPerKwh: 12,
    costDrivers: "Water-value opportunity cost set by reservoir inflow, snowpack, and continental price coupling rather than direct fuel burn.",
    pricingMechanism: "Shadow-priced against reservoir fill & expected forward prices",
  },
  Wind: {
    lcoeRangeEurMwh: [36, 78],
    srmcRangeEurMwh: [0, 3],
    co2IntensityGPerKwh: 11,
    costDrivers: "Capital-intensive turbines and grid connections; near-zero operating fuel cost means wind bids near €0 and shapes cannibalization spreads.",
    pricingMechanism: "Zero-marginal-cost price taker (often sets low clearing hours)",
  },
  Nuclear: {
    lcoeRangeEurMwh: [45, 90],
    srmcRangeEurMwh: [14, 28],
    co2IntensityGPerKwh: 12,
    costDrivers: "Long-term fuel fabrication, safety compliance, staffing, and decommissioning reserve; steady baseload run maximizes fixed-cost amortization.",
    pricingMechanism: "Inframarginal baseload capturing average system clearing price",
  },
  Thermal: {
    lcoeRangeEurMwh: [75, 165],
    srmcRangeEurMwh: [52, 135],
    co2IntensityGPerKwh: 460,
    costDrivers: "Natural gas, coal, oil, and EU ETS carbon allowance prices drive marginal dispatch costs; CHP units offset fuel cost via district heat revenue.",
    pricingMechanism: "Often price-setting marginal unit during peak & low-wind intervals",
  },
  Biomass: {
    lcoeRangeEurMwh: [60, 115],
    srmcRangeEurMwh: [35, 72],
    co2IntensityGPerKwh: 45,
    costDrivers: "Wood chip, pellet, and forestry byproduct feedstock pricing, frequently co-produced alongside industrial pulp steam or municipal heat.",
    pricingMechanism: "Heat-coupled dispatchable CHP marginal pricing",
  },
  Solar: {
    lcoeRangeEurMwh: [38, 72],
    srmcRangeEurMwh: [0, 2],
    co2IntensityGPerKwh: 28,
    costDrivers: "Module & inverter capex with minimal O&M; zero fuel cost concentrates revenue into midday peak-insolation hours.",
    pricingMechanism: "Price taker concentrated in daytime clearing windows",
  },
  Other: {
    lcoeRangeEurMwh: [50, 120],
    srmcRangeEurMwh: [18, 65],
    co2IntensityGPerKwh: 210,
    costDrivers: "Mixed waste-gate fees, industrial process gases, storage arbitrage spreads, and ancillary service market revenues.",
    pricingMechanism: "Mixed industrial/arbitrage dispatch",
  },
};

export const NORDIC_POWER_STATIONS: FuelFacilitySpec[] = [
  // Hydro
  { id: "no-kvilldal", name: "Kvilldal", operator: "Statkraft", country: "Norway", zone: "NO2", fuelCategory: "Hydro", subSourceLabel: "Hydro water reservoir", sector: "Dispatchable reservoir balancing", capacityMw: 1240, commissioning: "1981" },
  { id: "no-sima", name: "Sima", operator: "Statkraft", country: "Norway", zone: "NO5", fuelCategory: "Hydro", subSourceLabel: "Hydro water reservoir", sector: "Dispatchable reservoir balancing", capacityMw: 1120, commissioning: "1980" },
  { id: "no-tonstad", name: "Tonstad", operator: "Sira-Kvina Kraftselskap", country: "Norway", zone: "NO2", fuelCategory: "Hydro", subSourceLabel: "Hydro water reservoir", sector: "Dispatchable reservoir balancing", capacityMw: 960, commissioning: "1968" },
  { id: "no-aurland", name: "Aurland 1", operator: "Hafslund Eco", country: "Norway", zone: "NO5", fuelCategory: "Hydro", subSourceLabel: "Hydro water reservoir", sector: "Dispatchable reservoir balancing", capacityMw: 840, commissioning: "1973" },
  { id: "no-saurdal", name: "Saurdal", operator: "Statkraft", country: "Norway", zone: "NO2", fuelCategory: "Hydro", subSourceLabel: "Hydro pumped storage", sector: "Pumped storage & peaking", capacityMw: 640, commissioning: "1985" },
  { id: "se-harspranget", name: "Harsprånget", operator: "Vattenfall", country: "Sweden", zone: "SE1", fuelCategory: "Hydro", subSourceLabel: "Hydro water reservoir", sector: "Dispatchable reservoir balancing", capacityMw: 977, commissioning: "1951" },
  { id: "se-stornorrfors", name: "Stornorrfors", operator: "Vattenfall", country: "Sweden", zone: "SE2", fuelCategory: "Hydro", subSourceLabel: "Hydro Run-of-River", sector: "River baseload hydro", capacityMw: 599, commissioning: "1958" },
  { id: "se-messaure", name: "Messaure", operator: "Vattenfall", country: "Sweden", zone: "SE1", fuelCategory: "Hydro", subSourceLabel: "Hydro water reservoir", sector: "Dispatchable reservoir balancing", capacityMw: 463, commissioning: "1963" },
  { id: "se-porsi", name: "Porsi", operator: "Vattenfall", country: "Sweden", zone: "SE1", fuelCategory: "Hydro", subSourceLabel: "Hydro Run-of-River", sector: "River baseload hydro", capacityMw: 274, commissioning: "1961" },
  { id: "fi-imatra", name: "Imatra", operator: "Fortum", country: "Finland", zone: "FI", fuelCategory: "Hydro", subSourceLabel: "Hydro Run-of-River", sector: "River baseload hydro", capacityMw: 192, commissioning: "1929" },
  { id: "lv-plavinas", name: "Pļaviņas HPP", operator: "Latvenergo", country: "Latvia", zone: "LV", fuelCategory: "Hydro", subSourceLabel: "Hydro Run-of-River", sector: "River baseload hydro", capacityMw: 908, commissioning: "1966" },
  { id: "lv-riga-hpp", name: "Riga HPP", operator: "Latvenergo", country: "Latvia", zone: "LV", fuelCategory: "Hydro", subSourceLabel: "Hydro Run-of-River", sector: "River baseload hydro", capacityMw: 402, commissioning: "1974" },
  { id: "lt-kruonis", name: "Kruonis Pumped Storage", operator: "Ignitis Gamyba", country: "Lithuania", zone: "LT", fuelCategory: "Hydro", subSourceLabel: "Hydro pumped storage", sector: "Pumped storage & peaking", capacityMw: 900, commissioning: "1992" },

  // Wind
  { id: "se-markbygden", name: "Markbygden Ett / ETT Cluster", operator: "Markbygden Vind / Enercon", country: "Sweden", zone: "SE1", fuelCategory: "Wind", subSourceLabel: "Wind onshore", sector: "Onshore utility wind", capacityMw: 650, commissioning: "2019" },
  { id: "se-blakliden", name: "Blakliden / Fäbodberget", operator: "Vattenfall", country: "Sweden", zone: "SE2", fuelCategory: "Wind", subSourceLabel: "Wind onshore", sector: "Onshore utility wind", capacityMw: 353, commissioning: "2022" },
  { id: "no-fosen", name: "Fosen Vind (Storheia/Roan)", operator: "Statkraft & Nordic Wind Power", country: "Norway", zone: "NO3", fuelCategory: "Wind", subSourceLabel: "Wind onshore", sector: "Onshore utility wind", capacityMw: 1057, commissioning: "2020" },
  { id: "dk-kriegers-flak", name: "Kriegers Flak", operator: "Vattenfall", country: "Denmark", zone: "DK2", fuelCategory: "Wind", subSourceLabel: "Wind offshore", sector: "Offshore marine wind", capacityMw: 604, commissioning: "2021" },
  { id: "dk-horns-rev3", name: "Horns Rev 3", operator: "Vattenfall", country: "Denmark", zone: "DK1", fuelCategory: "Wind", subSourceLabel: "Wind offshore", sector: "Offshore marine wind", capacityMw: 407, commissioning: "2019" },
  { id: "dk-anholt", name: "Anholt Offshore", operator: "Ørsted", country: "Denmark", zone: "DK1", fuelCategory: "Wind", subSourceLabel: "Wind offshore", sector: "Offshore marine wind", capacityMw: 400, commissioning: "2013" },
  { id: "fi-mutkalampi", name: "Mutkalampi", operator: "Neoen / Prokon", country: "Finland", zone: "FI", fuelCategory: "Wind", subSourceLabel: "Wind onshore", sector: "Onshore utility wind", capacityMw: 404, commissioning: "2023" },
  { id: "fi-korsnas-onshore", name: "Närpes / Kristinestad Cluster", operator: "Ilmatar / wpd", country: "Finland", zone: "FI", fuelCategory: "Wind", subSourceLabel: "Wind onshore", sector: "Onshore utility wind", capacityMw: 380, commissioning: "2022" },
  { id: "ee-sopi-tootsi", name: "Sopi-Tootsi Wind Park", operator: "Enefit Green", country: "Estonia", zone: "EE", fuelCategory: "Wind", subSourceLabel: "Wind onshore", sector: "Onshore utility wind", capacityMw: 255, commissioning: "2024" },
  { id: "lt-pagegiai", name: "Pagėgiai & Telšiai Wind", operator: "Enefit Green / Ignitis", country: "Lithuania", zone: "LT", fuelCategory: "Wind", subSourceLabel: "Wind onshore", sector: "Onshore utility wind", capacityMw: 205, commissioning: "2021" },

  // Nuclear
  { id: "se-forsmark", name: "Forsmark (1–3)", operator: "Vattenfall", country: "Sweden", zone: "SE3", fuelCategory: "Nuclear", subSourceLabel: "Nuclear", sector: "Nuclear baseload", capacityMw: 3274, commissioning: "1980–1985" },
  { id: "se-ringhals", name: "Ringhals (3–4)", operator: "Vattenfall", country: "Sweden", zone: "SE3", fuelCategory: "Nuclear", subSourceLabel: "Nuclear", sector: "Nuclear baseload", capacityMw: 2199, commissioning: "1981–1983" },
  { id: "se-oskarshamn", name: "Oskarshamn (3)", operator: "OKG / Uniper", country: "Sweden", zone: "SE3", fuelCategory: "Nuclear", subSourceLabel: "Nuclear", sector: "Nuclear baseload", capacityMw: 1400, commissioning: "1985" },
  { id: "fi-olkiluoto", name: "Olkiluoto (1–3)", operator: "TVO", country: "Finland", zone: "FI", fuelCategory: "Nuclear", subSourceLabel: "Nuclear", sector: "Nuclear baseload", capacityMw: 3380, commissioning: "1978–2023" },
  { id: "fi-loviisa", name: "Loviisa (1–2)", operator: "Fortum", country: "Finland", zone: "FI", fuelCategory: "Nuclear", subSourceLabel: "Nuclear", sector: "Nuclear baseload", capacityMw: 1014, commissioning: "1977–1980" },

  // Thermal & Biomass
  { id: "se-vartaverket", name: "Värtaverket (KVV8)", operator: "Stockholm Exergi", country: "Sweden", zone: "SE3", fuelCategory: "Biomass", subSourceLabel: "Biomass", sector: "District heating CHP", capacityMw: 130, commissioning: "2016" },
  { id: "se-oresundsverket", name: "Öresundsverket", operator: "Uniper", country: "Sweden", zone: "SE4", fuelCategory: "Thermal", subSourceLabel: "Fossil gas", sector: "Peaking & reserve power", capacityMw: 448, commissioning: "2009" },
  { id: "se-karlshamn", name: "Karlshamn Reserve", operator: "Uniper", country: "Sweden", zone: "SE4", fuelCategory: "Thermal", subSourceLabel: "Fossil oil", sector: "Strategic cold reserve", capacityMw: 662, commissioning: "1969" },
  { id: "dk-amager", name: "Amagerværket (AMV4)", operator: "HOFOR", country: "Denmark", zone: "DK2", fuelCategory: "Thermal", subSourceLabel: "Central CHP (≥100 MW)", sector: "District heating CHP", capacityMw: 150, commissioning: "2020" },
  { id: "dk-nordjylland", name: "Nordjyllandsværket (B3)", operator: "Aalborg Forsyning", country: "Denmark", zone: "DK1", fuelCategory: "Thermal", subSourceLabel: "Fossil hard coal", sector: "District heating CHP", capacityMw: 412, commissioning: "1998" },
  { id: "dk-avedore", name: "Avedøreværket (1–2)", operator: "Ørsted", country: "Denmark", zone: "DK2", fuelCategory: "Biomass", subSourceLabel: "Biomass", sector: "District heating CHP", capacityMw: 810, commissioning: "1990–2001" },
  { id: "fi-vuosaari", name: "Vuosaari A & B", operator: "Helen", country: "Finland", zone: "FI", fuelCategory: "Thermal", subSourceLabel: "Fossil gas", sector: "District heating CHP", capacityMw: 630, commissioning: "1990–1998" },
  { id: "fi-alholmens", name: "Alholmens Kraft", operator: "UPM / PVO", country: "Finland", zone: "FI", fuelCategory: "Biomass", subSourceLabel: "Biomass", sector: "Industrial & pulp CHP", capacityMw: 265, commissioning: "2001" },
  { id: "ee-enefit", name: "Enefit / Auvere Power", operator: "Eesti Energia", country: "Estonia", zone: "EE", fuelCategory: "Thermal", subSourceLabel: "Fossil oil shale", sector: "Dispatchable baseload CHP", capacityMw: 1620, commissioning: "1969–2018" },
  { id: "lv-riga-chp", name: "Riga TEC-2 (CHP-2)", operator: "Latvenergo", country: "Latvia", zone: "LV", fuelCategory: "Thermal", subSourceLabel: "Fossil gas", sector: "District heating CHP", capacityMw: 832, commissioning: "1973–2013" },
  { id: "lt-elektrenai", name: "Elektrėnai Complex", operator: "Ignitis Gamyba", country: "Lithuania", zone: "LT", fuelCategory: "Thermal", subSourceLabel: "Fossil gas", sector: "Peaking & reserve power", capacityMw: 1055, commissioning: "1962–2012" },
  { id: "no-mongstad", name: "Mongstad Energy Plant", operator: "Equinor", country: "Norway", zone: "NO5", fuelCategory: "Thermal", subSourceLabel: "Fossil gas", sector: "Industrial autoproduction", capacityMw: 280, commissioning: "2010" },

  // Solar
  { id: "dk-kassoe", name: "Kassø Solar Park", operator: "European Energy", country: "Denmark", zone: "DK1", fuelCategory: "Solar", subSourceLabel: "Solar", sector: "Utility-scale solar PV", capacityMw: 304, commissioning: "2023" },
  { id: "dk-lidsoe", name: "Lidsø Solar Park", operator: "Better Energy", country: "Denmark", zone: "DK2", fuelCategory: "Solar", subSourceLabel: "Solar", sector: "Utility-scale solar PV", capacityMw: 215, commissioning: "2024" },
  { id: "se-strangnas", name: "Strängnäs & Svedberga PV", operator: "Alight / European Energy", country: "Sweden", zone: "SE3", fuelCategory: "Solar", subSourceLabel: "Solar", sector: "Utility-scale solar PV", capacityMw: 64, commissioning: "2023" },
  { id: "fi-kalanti", name: "Kalanti / Utajärvi Solar", operator: "Skarta / Ilmatar", country: "Finland", zone: "FI", fuelCategory: "Solar", subSourceLabel: "Solar", sector: "Utility-scale solar PV", capacityMw: 103, commissioning: "2024" },
  { id: "ee-sopi-pv", name: "Sopi Solar Park", operator: "Enefit Green", country: "Estonia", zone: "EE", fuelCategory: "Solar", subSourceLabel: "Solar", sector: "Utility-scale solar PV", capacityMw: 74, commissioning: "2024" },
  { id: "lt-jonava-pv", name: "Jonava / Šalčininkai Solar", operator: "Green Genius / Ignitis", country: "Lithuania", zone: "LT", fuelCategory: "Solar", subSourceLabel: "Solar", sector: "Utility-scale solar PV", capacityMw: 120, commissioning: "2023" },

  // Other
  { id: "se-sysav", name: "Malmö Waste-to-Energy CHP", operator: "SYSAV", country: "Sweden", zone: "SE4", fuelCategory: "Other", subSourceLabel: "Waste", sector: "Waste-to-energy CHP", capacityMw: 72, commissioning: "2008" },
  { id: "fi-vantaa-wte", name: "Vantaa Waste-to-Energy", operator: "Vantaan Energia", country: "Finland", zone: "FI", fuelCategory: "Other", subSourceLabel: "Waste", sector: "Waste-to-energy CHP", capacityMw: 95, commissioning: "2014" },
  { id: "dk-copenhill", name: "Amager Bakke (CopenHill)", operator: "ARC", country: "Denmark", zone: "DK2", fuelCategory: "Other", subSourceLabel: "Waste", sector: "Waste-to-energy CHP", capacityMw: 63, commissioning: "2017" },
];

export function mapEcFuelCategory(name: string): string {
  const lower = name.toLowerCase();
  if (lower.includes("hydro")) return "Hydro";
  if (lower.includes("wind")) return "Wind";
  if (lower.includes("nuclear")) return "Nuclear";
  if (lower.includes("solar")) return "Solar";
  if (lower.includes("biomass") || lower.includes("wood")) return "Biomass";
  if (
    lower.includes("fossil") ||
    lower.includes("coal") ||
    lower.includes("gas") ||
    lower.includes("oil") ||
    lower.includes("peat") ||
    lower.includes("lignite") ||
    lower.includes("chp")
  ) {
    return "Thermal";
  }
  return "Other";
}

export function describeSubSource(rawName: string): {
  label: string;
  sector: string;
  dispatchRole: string;
  description: string;
} {
  const lower = rawName.toLowerCase();

  if (lower.includes("pumped storage")) {
    return {
      label: "Hydro pumped storage",
      sector: "Pumped storage & peaking",
      dispatchRole: "Bidirectional arbitrage & peak balancing",
      description: "Stores surplus low-price power by pumping water uphill and discharges during peak-price hours.",
    };
  }
  if (lower.includes("reservoir")) {
    return {
      label: "Hydro water reservoir",
      sector: "Dispatchable reservoir balancing",
      dispatchRole: "Seasonal storage & primary grid regulation",
      description: "Dammed reservoirs holding multi-week/seasonal water energy for rapid ramp-up and frequency control.",
    };
  }
  if (lower.includes("run-of-river") || lower.includes("run of river")) {
    return {
      label: "Hydro Run-of-River",
      sector: "River baseload hydro",
      dispatchRole: "Continuous inflow-driven baseload",
      description: "Flow-through river stations producing continuously according to hydrological inflow and meltwater levels.",
    };
  }
  if (lower.includes("wind offshore") || lower.includes("offshore wind")) {
    return {
      label: "Wind offshore",
      sector: "Offshore marine wind",
      dispatchRole: "High-capacity-factor variable generation",
      description: "Marine turbine arrays in the North Sea, Kattegat, and Baltic Sea capturing stronger, steadier sea winds.",
    };
  }
  if (lower.includes("wind onshore") || lower.includes("onshore wind")) {
    return {
      label: "Wind onshore",
      sector: "Onshore utility wind",
      dispatchRole: "Variable weather-driven supply",
      description: "Land-based wind parks distributed across coastal plains and northern highland ridges.",
    };
  }
  if (lower.includes("nuclear")) {
    return {
      label: "Nuclear",
      sector: "Nuclear baseload",
      dispatchRole: "Inframarginal 24/7 synchronous baseload",
      description: "Large thermal reactors delivering continuous zero-carbon electricity and rotating inertia.",
    };
  }
  if (lower.includes("biomass")) {
    return {
      label: "Biomass",
      sector: "District heating & industrial CHP",
      dispatchRole: "Heat-coupled renewable dispatch",
      description: "Solid wood pellets, forestry residues, and pulp black liquor co-generating power and process/district heat.",
    };
  }
  if (lower.includes("fossil gas") || lower.includes("natural gas")) {
    return {
      label: "Fossil gas",
      sector: "District heating CHP & peaking",
      dispatchRole: "Fast-ramping marginal supply",
      description: "Combined-cycle gas turbines and CHP stations providing responsive peaking and heat output.",
    };
  }
  if (lower.includes("hard coal") || lower.includes("coal") || lower.includes("lignite")) {
    return {
      label: "Fossil coal",
      sector: "District heating CHP",
      dispatchRole: "Cold-season baseload & reserve",
      description: "Coal-fired steam units primarily serving winter district heating or reserve capacity.",
    };
  }
  if (lower.includes("oil shale")) {
    return {
      label: "Fossil oil shale",
      sector: "Dispatchable baseload CHP",
      dispatchRole: "Domestic Baltic thermal dispatch",
      description: "Regional Estonian thermal generation units supplying dispatchable baseload and system balancing.",
    };
  }
  if (lower.includes("fossil oil") || lower.includes("oil")) {
    return {
      label: "Fossil oil",
      sector: "Strategic cold reserve",
      dispatchRole: "Emergency winter peaking",
      description: "Condensing reserve turbines activated only during acute winter scarcity or transmission bottlenecks.",
    };
  }
  if (lower.includes("peat")) {
    return {
      label: "Fossil peat",
      sector: "Industrial & district CHP",
      dispatchRole: "Seasonal co-generation",
      description: "Regional co-generation fuel declining rapidly in favor of biomass and heat pumps.",
    };
  }
  if (lower.includes("ge100") || lower.includes("central chp")) {
    return {
      label: "Central utility thermal (≥100 MW)",
      sector: "District heating CHP",
      dispatchRole: "Large-scale dispatchable thermal",
      description: "Primary utility power plants ≥100 MW supplying both electricity and urban district heating grids.",
    };
  }
  if (lower.includes("lt100") || lower.includes("distributed")) {
    return {
      label: "Local / distributed CHP (<100 MW)",
      sector: "Distributed local grids",
      dispatchRole: "Decentralized municipal balancing",
      description: "Smaller municipal CHP units and biogas engines connected directly to local distribution networks.",
    };
  }
  if (lower.includes("solar")) {
    return {
      label: "Solar PV",
      sector: "Utility & rooftop solar",
      dispatchRole: "Midday variable renewable supply",
      description: "Ground-mounted solar parks and distributed commercial/residential rooftop photovoltaic systems.",
    };
  }
  if (lower.includes("waste")) {
    return {
      label: "Waste-to-energy",
      sector: "Waste-to-energy CHP",
      dispatchRole: "Municipal baseload CHP",
      description: "Incineration CHP plants converting municipal non-recyclable waste into district heat and electricity.",
    };
  }
  if (lower.includes("geothermal")) {
    return {
      label: "Geothermal",
      sector: "Baseload thermal",
      dispatchRole: "Steady thermal output",
      description: "Subsurface geothermal heat generation feeding stable baseload power.",
    };
  }
  return {
    label: rawName,
    sector: "Industrial & miscellaneous grid",
    dispatchRole: "Autoproducers & ancillary balance",
    description: "Mixed industrial autoproducers, battery discharge, and unclassified synchronous generation.",
  };
}

function computeMedian(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

function computeStdDev(values: number[], mean: number): number {
  if (values.length <= 1) return 0;
  const variance = values.reduce((acc, v) => acc + (v - mean) ** 2, 0) / values.length;
  return Math.sqrt(variance);
}

export function matchIncidentToFuel(incident: SystemIncident, fuelCategory: string): boolean {
  const fuel = (incident.fuelType ?? "").toLowerCase();
  const title = incident.title.toLowerCase();
  const target = fuelCategory.toLowerCase();

  if (target === "hydro") {
    return fuel.includes("hydro") || title.includes("hpp") || title.includes("reservoir");
  }
  if (target === "wind") {
    return fuel.includes("wind") || title.includes("wind");
  }
  if (target === "nuclear") {
    return fuel.includes("nuclear") || title.includes("ringhals") || title.includes("forsmark") || title.includes("oskarshamn") || title.includes("olkiluoto") || title.includes("loviisa");
  }
  if (target === "biomass") {
    return fuel.includes("biomass") || fuel.includes("wood") || title.includes("biomass") || title.includes("äänekoski") || title.includes("alholmen");
  }
  if (target === "thermal") {
    return (
      fuel.includes("thermal") ||
      fuel.includes("gas") ||
      fuel.includes("coal") ||
      fuel.includes("oil") ||
      fuel.includes("peat") ||
      fuel.includes("fossil") ||
      fuel.includes("chp") ||
      title.includes("chp") ||
      title.includes("tec-")
    );
  }
  if (target === "solar") {
    return fuel.includes("solar") || title.includes("solar");
  }
  return fuel.includes("other") || fuel.includes("waste") || fuel.includes("storage");
}

function inferHoursPerInterval(seriesLength: number, spanDays: number): number {
  if (seriesLength <= 1) return 1;
  return Math.max(0.25, (spanDays * 24) / seriesLength);
}

function findAlignedPrice(
  labelOrTs: string,
  hourlyPrices: HourlyPriceEntry[],
  fallbackPrice: number | null,
): number | null {
  if (hourlyPrices.length === 0) return fallbackPrice;
  const parsed = Date.parse(labelOrTs.includes("T") ? labelOrTs : labelOrTs.replace(" ", "T") + "Z");
  if (!Number.isFinite(parsed)) {
    return fallbackPrice;
  }
  let closest: HourlyPriceEntry | null = null;
  let minDiff = Number.POSITIVE_INFINITY;
  for (const hp of hourlyPrices) {
    const hpMs = Date.parse(hp.timestamp);
    if (!Number.isFinite(hpMs)) continue;
    const diff = Math.abs(hpMs - parsed);
    if (diff < minDiff) {
      minDiff = diff;
      closest = hp;
    }
  }
  // Only align if within 6 hours, otherwise fall back to regional average price.
  if (closest && minDiff <= 6 * 3_600_000) {
    return closest.priceEur;
  }
  return fallbackPrice;
}

export function buildGenerationSourceDeepDive(input: {
  fuelLabel: string;
  country: string;
  color: string;
  spanDays: number;
  series: Array<{ label: string; totalMw: number; groups: Record<string, number> }>;
  totalMixPct: number;
  activeFuelMw: number;
  details: GenerationDetailsPayload | null;
}): GenerationSourceDeepDive {
  const { fuelLabel, country, color, spanDays, series, totalMixPct, activeFuelMw, details } = input;
  const meta = FUEL_DESCRIPTIONS[fuelLabel] ?? FUEL_DESCRIPTIONS.Other;
  const benchmark = FUEL_COST_BENCHMARKS[fuelLabel] ?? FUEL_COST_BENCHMARKS.Other;

  const fuelValues = series.map((pt) => Math.max(0, Math.round(pt.groups[fuelLabel] ?? 0)));
  const currentMw = fuelValues.length > 0 ? fuelValues[fuelValues.length - 1] : Math.round(activeFuelMw);
  const periodAvgMw =
    fuelValues.length > 0
      ? Math.round(fuelValues.reduce((sum, v) => sum + v, 0) / fuelValues.length)
      : Math.round(activeFuelMw);
  const minMw = fuelValues.length > 0 ? Math.min(...fuelValues) : 0;
  const maxMw = fuelValues.length > 0 ? Math.max(...fuelValues) : currentMw;
  const medianMw = Math.round(computeMedian(fuelValues));
  const stdDevMw = Math.round(computeStdDev(fuelValues, periodAvgMw));
  const volatilityPct = periodAvgMw > 0 ? Number(((stdDevMw / periodAvgMw) * 100).toFixed(1)) : 0;

  let peakIdx = 0;
  let minIdx = 0;
  for (let i = 1; i < fuelValues.length; i += 1) {
    if (fuelValues[i] > fuelValues[peakIdx]) peakIdx = i;
    if (fuelValues[i] < fuelValues[minIdx]) minIdx = i;
  }
  const peakLabel = series[peakIdx]?.label ?? "—";
  const minLabel = series[minIdx]?.label ?? "—";

  // Match installed capacity specifically for this energy type
  const matchingInstalled = (details?.installedByTechnology ?? []).filter(
    (entry) => entry.fuelCategory.toLowerCase() === fuelLabel.toLowerCase() && entry.capacityMw > 0,
  );
  const installedMwTotal =
    matchingInstalled.length > 0
      ? matchingInstalled.reduce((sum, entry) => sum + entry.capacityMw, 0)
      : null;

  const capacityFactorPct =
    installedMwTotal && installedMwTotal > 0
      ? Math.min(100, Math.round((currentMw / installedMwTotal) * 100))
      : null;
  const spareHeadroomMw =
    installedMwTotal && installedMwTotal > 0 ? Math.max(0, Math.round(installedMwTotal - currentMw)) : null;

  // Match granular sub-sources from live Energy-Charts / Energinet telemetry
  const matchingRawSub = (details?.subSources ?? [])
    .filter((entry) => entry.fuelCategory.toLowerCase() === fuelLabel.toLowerCase() && (entry.avgMw > 0 || entry.latestMw > 0))
    .sort((a, b) => b.latestMw - a.latestMw);

  const subSourceTotalLatest = matchingRawSub.reduce((s, r) => s + Math.max(0, r.latestMw), 0);
  const subSources: FuelSubSourceStat[] = matchingRawSub.map((entry) => {
    const desc = describeSubSource(entry.rawName);
    const installedMatch = matchingInstalled.find(
      (ins) => ins.rawName.toLowerCase() === entry.rawName.toLowerCase(),
    );
    const subCap = installedMatch && installedMatch.capacityMw > 0 ? installedMatch.capacityMw : null;
    return {
      rawName: entry.rawName,
      label: desc.label,
      sector: desc.sector,
      dispatchRole: desc.dispatchRole,
      description: desc.description,
      latestMw: Math.round(entry.latestMw),
      avgMw: Math.round(entry.avgMw),
      minMw: Math.round(entry.minMw),
      maxMw: Math.round(entry.maxMw),
      shareOfFuelPct:
        subSourceTotalLatest > 0 ? Math.round((Math.max(0, entry.latestMw) / subSourceTotalLatest) * 100) : 0,
      installedMw: subCap,
      capacityFactorPct: subCap ? Math.min(100, Math.round((entry.latestMw / subCap) * 100)) : null,
      series: entry.series,
    };
  });

  // Fallback sub-source summary if upstream only provided aggregate category (e.g. Statnett-only snapshot)
  if (subSources.length === 0 && currentMw > 0) {
    const desc = describeSubSource(fuelLabel);
    subSources.push({
      rawName: fuelLabel,
      label: `${fuelLabel} fleet (aggregate)`,
      sector: desc.sector,
      dispatchRole: meta.role,
      description: meta.description,
      latestMw: currentMw,
      avgMw: periodAvgMw,
      minMw,
      maxMw,
      shareOfFuelPct: 100,
      installedMw: installedMwTotal,
      capacityFactorPct,
      series: [],
    });
  }

  // Group into operational/grid sectors
  const sectorMap = new Map<
    string,
    { mw: number; subSourceLabels: string[]; roleSummary: string }
  >();
  for (const sub of subSources) {
    const existing = sectorMap.get(sub.sector);
    if (existing) {
      existing.mw += sub.latestMw;
      if (!existing.subSourceLabels.includes(sub.label)) {
        existing.subSourceLabels.push(sub.label);
      }
    } else {
      sectorMap.set(sub.sector, {
        mw: sub.latestMw,
        subSourceLabels: [sub.label],
        roleSummary: sub.dispatchRole,
      });
    }
  }
  const sectorSum = Array.from(sectorMap.values()).reduce((s, x) => s + x.mw, 0) || 1;
  const sectors: FuelSectorAllocation[] = Array.from(sectorMap.entries())
    .map(([sector, item]) => ({
      sector,
      mw: Math.round(item.mw),
      sharePct: Math.round((item.mw / sectorSum) * 100),
      subSourceLabels: item.subSourceLabels,
      roleSummary: item.roleSummary,
    }))
    .sort((a, b) => b.mw - a.mw);

  // Country footprint (live Statnett country snapshots)
  const rawCountries = (details?.countryBreakdown ?? []).filter(
    (c) => c.country !== "Nordic & Baltic" && c.generationMw > 0,
  );
  const countryFuelItems = rawCountries
    .map((c) => {
      const mw = Math.round(c.mix[fuelLabel] ?? 0);
      return {
        country: c.country,
        code: c.code,
        mw,
        countryTotalMw: Math.round(c.generationMw),
        fuelShareInCountryPct: c.generationMw > 0 ? Math.round((mw / c.generationMw) * 100) : 0,
      };
    })
    .filter((c) => c.mw > 0)
    .sort((a, b) => b.mw - a.mw);
  const totalCountryFuelMw = countryFuelItems.reduce((s, c) => s + c.mw, 0) || 1;
  const countryFootprint: FuelCountryFootprint[] = countryFuelItems.map((c) => ({
    ...c,
    sharePct: Math.round((c.mw / totalCountryFuelMw) * 100),
  }));

  // Live outages / REMIT UMM matching this fuel & country
  const outages = (details?.incidents ?? [])
    .filter((inc) => {
      if (country !== "Nordic & Baltic" && inc.country !== country) return false;
      return matchIncidentToFuel(inc, fuelLabel);
    })
    .sort((a, b) => b.impactMw - a.impactMw);
  const unavailableMw = outages.reduce((sum, inc) => sum + (Number.isFinite(inc.impactMw) ? inc.impactMw : 0), 0);

  // Cross-reference real Nordic power stations against live outages
  const stations: EnrichedFuelFacility[] = NORDIC_POWER_STATIONS.filter((st) => {
    if (st.fuelCategory.toLowerCase() !== fuelLabel.toLowerCase()) return false;
    if (country !== "Nordic & Baltic" && st.country !== country) return false;
    return true;
  })
    .map((st) => {
      const baseTokens = st.name
        .toLowerCase()
        .replace(/\(.*?\)/g, "")
        .split(/[\s/,&-]+/)
        .filter((t) => t.length >= 4);
      const match = outages.find((inc) => {
        const hay = `${inc.title} ${inc.unitName ?? ""} ${inc.affectedAsset}`.toLowerCase();
        return baseTokens.some((tok) => hay.includes(tok));
      });
      if (!match) {
        return { ...st, status: "Active" as const, unavailableMw: 0 };
      }
      const outMw = Math.round(match.impactMw);
      return {
        ...st,
        status: outMw >= st.capacityMw * 0.75 ? ("Outage" as const) : ("Partial outage" as const),
        unavailableMw: outMw,
        activeIncidentId: match.id,
        activeIncidentTitle: match.title,
      };
    })
    .sort((a, b) => b.capacityMw - a.capacityMw);

  // Live price & capture economics
  const targetZones = COUNTRY_TO_ZONES[country] ?? COUNTRY_TO_ZONES["Nordic & Baltic"];
  const zonePrices = targetZones
    .map((zone) => {
      const p = details?.zonePrices?.[zone];
      return typeof p === "number" && Number.isFinite(p) ? { zone, priceEur: Number(p.toFixed(2)) } : null;
    })
    .filter((entry): entry is { zone: string; priceEur: number } => entry !== null);

  const avgZoneSpot =
    zonePrices.length > 0
      ? Number((zonePrices.reduce((s, z) => s + z.priceEur, 0) / zonePrices.length).toFixed(2))
      : null;

  const primaryZone = details?.priceZone ?? COUNTRY_PRIMARY_ZONE[country] ?? "SE3";
  const primaryZoneLive =
    details?.zonePrices?.[primaryZone] ?? avgZoneSpot;

  const hourlyPrices = details?.hourlyPrices ?? [];
  const alignedPrices: Array<number | null> = series.map((pt) =>
    findAlignedPrice(pt.label, hourlyPrices, avgZoneSpot),
  );

  // Compute generation-weighted capture price when real price & generation curves exist
  let weightedPriceNum = 0;
  let weightedPriceDen = 0;
  let simplePriceSum = 0;
  let simplePriceCount = 0;
  const nonNullPrices: number[] = [];

  for (let i = 0; i < series.length; i += 1) {
    const p = alignedPrices[i];
    if (typeof p === "number" && Number.isFinite(p)) {
      nonNullPrices.push(p);
      simplePriceSum += p;
      simplePriceCount += 1;
      const gen = fuelValues[i];
      if (gen > 0) {
        weightedPriceNum += gen * p;
        weightedPriceDen += gen;
      }
    }
  }
  const simpleAvgPriceEurMwh =
    simplePriceCount > 0 ? Number((simplePriceSum / simplePriceCount).toFixed(2)) : avgZoneSpot;
  const capturedPriceEurMwh =
    weightedPriceDen > 0 ? Number((weightedPriceNum / weightedPriceDen).toFixed(2)) : simpleAvgPriceEurMwh;
  const captureFactorPct =
    capturedPriceEurMwh !== null && simpleAvgPriceEurMwh && simpleAvgPriceEurMwh > 0
      ? Number(((capturedPriceEurMwh / simpleAvgPriceEurMwh) * 100).toFixed(1))
      : null;

  const allPriceCandidates =
    hourlyPrices.length > 0 ? hourlyPrices.map((h) => h.priceEur) : nonNullPrices;
  const priceMinEurMwh =
    allPriceCandidates.length > 0 ? Number(Math.min(...allPriceCandidates).toFixed(2)) : null;
  const priceMaxEurMwh =
    allPriceCandidates.length > 0 ? Number(Math.max(...allPriceCandidates).toFixed(2)) : null;

  const referenceLivePrice = capturedPriceEurMwh ?? primaryZoneLive ?? avgZoneSpot;
  const estimatedRevenueEurPerHour =
    referenceLivePrice !== null ? Math.round(currentMw * referenceLivePrice) : null;
  const hoursPerInterval = inferHoursPerInterval(series.length, spanDays);
  const estimatedPeriodRevenueEur =
    referenceLivePrice !== null
      ? Math.round(fuelValues.reduce((s, mw) => s + mw * hoursPerInterval, 0) * referenceLivePrice)
      : null;
  const srmcMid = (benchmark.srmcRangeEurMwh[0] + benchmark.srmcRangeEurMwh[1]) / 2;
  const spreadVsSrmcMidEurMwh =
    referenceLivePrice !== null ? Number((referenceLivePrice - srmcMid).toFixed(1)) : null;

  // Trend diagnostics & series points
  const firstMw = fuelValues[0] ?? currentMw;
  const deltaMw = Math.round(currentMw - firstMw);
  const deltaPct = firstMw > 0 ? Number(((deltaMw / firstMw) * 100).toFixed(1)) : 0;
  const momentum: "Rising" | "Falling" | "Steady" =
    deltaPct >= 3 ? "Rising" : deltaPct <= -3 ? "Falling" : "Steady";

  const stepDiffs: number[] = [];
  for (let i = 1; i < fuelValues.length; i += 1) {
    stepDiffs.push(Math.abs(fuelValues[i] - fuelValues[i - 1]));
  }
  const rampRateMwPerStep =
    stepDiffs.length > 0
      ? Math.round(stepDiffs.reduce((s, d) => s + d, 0) / stepDiffs.length)
      : 0;
  const peakToTroughMw = Math.round(maxMw - minMw);
  const peakToTroughPct = periodAvgMw > 0 ? Number(((peakToTroughMw / periodAvgMw) * 100).toFixed(1)) : 0;

  const rollingWindow = Math.max(2, Math.min(5, Math.floor(series.length / 6) || 2));
  const points: FuelTrendPoint[] = series.map((pt, idx) => {
    const start = Math.max(0, idx - rollingWindow + 1);
    const slice = fuelValues.slice(start, idx + 1);
    const rollingAvgMw = Math.round(slice.reduce((s, v) => s + v, 0) / slice.length);
    const totalMw = Math.max(0, Math.round(pt.totalMw));
    const outputMw = fuelValues[idx];
    const sharePct = totalMw > 0 ? Number(((outputMw / totalMw) * 100).toFixed(1)) : 0;
    return {
      label: formatIsoDateTime(pt.label).replace(/ UTC$/, "") || pt.label,
      outputMw,
      totalMw,
      sharePct,
      rollingAvgMw,
      spotEurMwh: alignedPrices[idx] !== null ? Number((alignedPrices[idx] as number).toFixed(2)) : null,
    };
  });

  return {
    fuelLabel,
    country,
    color,
    description: meta.description,
    primaryRole: meta.role,
    stats: {
      currentMw,
      periodAvgMw,
      minMw,
      maxMw,
      medianMw,
      stdDevMw,
      volatilityPct,
      shareOfMixPct: totalMixPct,
      installedMw: installedMwTotal,
      capacityFactorPct,
      spareHeadroomMw,
      peakLabel,
      minLabel,
      unavailableMw,
      activeOutageCount: outages.length,
      intervalCount: series.length,
    },
    subSources,
    sectors,
    countryFootprint,
    economics: {
      priceZone: primaryZone,
      priceSource: details?.priceSource ?? "Nordic Spot Market Feeds",
      liveSpotEurMwh: typeof primaryZoneLive === "number" ? Number(primaryZoneLive.toFixed(2)) : null,
      simpleAvgPriceEurMwh,
      capturedPriceEurMwh,
      captureFactorPct,
      priceMinEurMwh,
      priceMaxEurMwh,
      estimatedRevenueEurPerHour,
      estimatedPeriodRevenueEur,
      benchmark,
      spreadVsSrmcMidEurMwh,
      zonePrices,
    },
    trends: {
      deltaMw,
      deltaPct,
      momentum,
      rampRateMwPerStep,
      peakToTroughMw,
      peakToTroughPct,
      points,
      hoursPerInterval,
    },
    stations,
    outages,
  };
}
