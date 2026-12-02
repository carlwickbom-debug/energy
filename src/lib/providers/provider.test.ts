import { describe, expect, it } from "vitest";
import { MockEnergyProvider } from "./mock-provider";
import { getProvider, providerRegistry } from "./registry";

describe("provider framework", () => {
  it("returns normalized mock points with provenance", async () => {
    const provider = new MockEnergyProvider();
    const points = await provider.getOverview("Sweden");
    expect(points).toHaveLength(3);
    expect(points[0].country).toBe("Sweden");
    expect(points[0].status).toBe("mock");
    expect(points[0].source).toBe("Demonstration dataset");
  });

  it("registers the mock provider by id", () => {
    expect(providerRegistry).toHaveLength(1);
    expect(getProvider("mock-energy-demo")?.enabled).toBe(true);
  });
});
