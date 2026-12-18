export interface YAxisBounds {
  min: number;
  max: number;
}

export function computeCurveBounds(
  values: readonly number[],
  opts?: { min?: number; max?: number; floorZero?: boolean },
): YAxisBounds {
  const finite = values.filter((v) => Number.isFinite(v));
  if (finite.length === 0) {
    return {
      min: opts?.min ?? 0,
      max: opts?.max ?? 100,
    };
  }

  let min = opts?.min ?? Math.min(...finite);
  let max = opts?.max ?? Math.max(...finite);

  if (Math.abs(max - min) < 1e-6) {
    const pad = Math.max(1, Math.abs(max) * 0.1);
    min = opts?.floorZero ? Math.max(0, min - pad) : min - pad;
    max = max + pad;
  }

  if (opts?.floorZero && min < 0) {
    min = 0;
  }

  return { min, max };
}

export function buildYAxisTicks(
  min: number,
  max: number,
  count = 4,
  formatValue?: (val: number) => string,
): string[] {
  const safeCount = Math.max(2, Math.round(count));
  const safeMin = Number.isFinite(min) ? min : 0;
  const safeMax = Number.isFinite(max) && max > safeMin ? max : safeMin + 100;
  const formatter =
    formatValue ??
    ((val: number) => {
      const absSpan = Math.abs(safeMax - safeMin);
      if (absSpan >= 100) return Math.round(val).toLocaleString("en-US");
      if (absSpan >= 10) return val.toFixed(1).replace(/\.0$/, "");
      return val.toFixed(2).replace(/\.00$/, "");
    });

  const ticks: string[] = [];
  for (let i = 0; i < safeCount; i += 1) {
    const ratio = i / (safeCount - 1);
    const val = safeMax - ratio * (safeMax - safeMin);
    ticks.push(formatter(val));
  }
  return ticks;
}

export function formatPowerAxisTick(
  mw: number,
  unit: "MW" | "GW",
  spanMw?: number,
): string {
  if (!Number.isFinite(mw)) return "0";
  if (unit === "GW") {
    const gw = mw / 1000;
    const smallSpan = typeof spanMw === "number" && spanMw < 2500;
    return gw.toFixed(smallSpan ? 2 : 1);
  }
  return Math.round(mw).toLocaleString("en-US");
}

export function formatPercentAxisTick(pct: number): string {
  if (!Number.isFinite(pct)) return "0%";
  return `${Math.round(pct)}%`;
}

export function formatEurAxisTick(eur: number, spanEur?: number): string {
  if (!Number.isFinite(eur)) return "0 €";
  const smallSpan = typeof spanEur === "number" && spanEur < 12;
  return `${smallSpan ? eur.toFixed(1) : Math.round(eur)} €`;
}
