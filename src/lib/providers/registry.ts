import { NordicLiveProvider } from "./nordic-live";
import type { EnergyProvider } from "./types";

export const providerRegistry: EnergyProvider[] = [new NordicLiveProvider()];

export function getProvider(id = "nordic-live-tso") {
  return providerRegistry.find((provider) => provider.id === id);
}
