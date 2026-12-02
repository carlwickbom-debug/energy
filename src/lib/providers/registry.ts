import { MockEnergyProvider } from "./mock-provider";
import type { EnergyProvider } from "./types";

export const providerRegistry: EnergyProvider[] = [new MockEnergyProvider()];

export function getProvider(id = "mock-energy-demo") {
  return providerRegistry.find((provider) => provider.id === id);
}
