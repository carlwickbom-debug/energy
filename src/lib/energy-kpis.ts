export function calculateNetBalance(generationMw: number, consumptionMw: number): number {
  if (!Number.isFinite(generationMw) || !Number.isFinite(consumptionMw)) return 0;
  return generationMw - consumptionMw;
}

export function calculateRenewableShare(renewableMw: number, generationMw: number): number | null {
  if (!Number.isFinite(renewableMw) || !Number.isFinite(generationMw) || generationMw <= 0) return null;
  return Math.round((renewableMw / generationMw) * 1000) / 10;
}
