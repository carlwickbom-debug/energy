import type { EnergyProvider, NormalizedPoint } from "./types";

export class MockEnergyProvider implements EnergyProvider {
  id = "mock-energy-demo";
  name = "Demonstration dataset";
  enabled = true;

  async getOverview(country: string): Promise<NormalizedPoint[]> {
    const retrievedAt = new Date().toISOString();
    const scale = country === "Nordic & Baltic" ? 1 : country === "Sweden" ? 0.21 : 0.13;
    const points: Array<[string, string, number, NormalizedPoint["unit"]]> = [
      ["generation", "total", 48240 * scale, "MW"],
      ["consumption", "total", 45920 * scale, "MW"],
      ["generation", "renewable", 31838 * scale, "MW"],
    ];
    return points.map(([category, subcategory, value, unit]) => ({
      timestamp: retrievedAt,
      country,
      category,
      subcategory,
      value,
      unit,
      status: "mock",
      source: this.name,
      sourceUrl: "",
      retrievedAt,
      quality: "low",
    }));
  }
}
