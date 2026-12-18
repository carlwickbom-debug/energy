import { describe, expect, it } from "vitest";
import {
  alignPriceAndConsumptionSeries,
  buildCorrelationTimeScale,
  buildPredictedCorrelationTrajectory,
  classifyCorrelationStrength,
  computeLagCorrelations,
  computeLinearCorrelation,
} from "./correlation-analytics";

describe("correlation-analytics", () => {
  it("computes Pearson r, R², OLS slope, and RMSE accurately for strongly coupled pairs", () => {
    const pairs = [
      { consumptionMw: 10000, priceEur: 40 },
      { consumptionMw: 12000, priceEur: 52 },
      { consumptionMw: 14000, priceEur: 64 },
      { consumptionMw: 16000, priceEur: 76 },
      { consumptionMw: 18000, priceEur: 88 },
    ];
    const stats = computeLinearCorrelation(pairs);
    expect(stats.sampleCount).toBe(5);
    expect(stats.pearsonR).toBe(1);
    expect(stats.rSquared).toBe(1);
    expect(stats.slopeEurPerGw).toBe(6);
    expect(stats.interceptEur).toBe(-20);
    expect(stats.rmseEur).toBe(0);
    expect(classifyCorrelationStrength(stats.pearsonR).tier).toBe("strong-positive");
  });

  it("identifies inverse correlation when high load aligns with depressed prices", () => {
    const pairs = [
      { consumptionMw: 10000, priceEur: 90 },
      { consumptionMw: 12000, priceEur: 75 },
      { consumptionMw: 14000, priceEur: 55 },
      { consumptionMw: 16000, priceEur: 35 },
    ];
    const stats = computeLinearCorrelation(pairs);
    expect(stats.pearsonR).not.toBeNull();
    expect(stats.pearsonR!).toBeLessThan(-0.95);
    expect(stats.slopeEurPerGw!).toBeLessThan(0);
    expect(classifyCorrelationStrength(stats.pearsonR).tier).toBe("inverse");
  });

  it("aligns historical pairs, separates published future prices, and projects predicted trajectory + time scale", () => {
    const baseMs = Date.UTC(2026, 11, 11, 0, 0, 0);
    const nowMs = baseMs + 23 * 3_600_000;
    const pricePoints = Array.from({ length: 30 }, (_, i) => ({
      timestamp: new Date(baseMs + i * 3_600_000).toISOString(),
      value: 45 + (i % 12) * 3.5,
    }));
    const consumptionPoints = Array.from({ length: 24 }, (_, i) => ({
      timestamp: new Date(baseMs + i * 3_600_000).toISOString(),
      value: 11000 + (i % 12) * 450,
    }));

    const aligned = alignPriceAndConsumptionSeries(pricePoints, consumptionPoints, {
      resolution: "hourly",
      nowMs,
      spanDays: 1,
    });
    expect(aligned.historical).toHaveLength(24);
    expect(aligned.futurePublishedPrices).toHaveLength(6);

    const { predicted, regression } = buildPredictedCorrelationTrajectory(
      aligned.historical,
      aligned.futurePublishedPrices,
      { resolution: "hourly", stepsAhead: 12, spanDays: 1 },
    );
    expect(regression.pearsonR).not.toBeNull();
    expect(predicted).toHaveLength(12);
    expect(predicted[0].priceMethod).toBe("day-ahead");
    expect(predicted[11].priceMethod).toBe("load-regression");
    expect(predicted[11].priceLowEur!).toBeLessThanOrEqual(predicted[11].priceEur);
    expect(predicted[11].priceHighEur!).toBeGreaterThanOrEqual(predicted[11].priceEur);

    const lags = computeLagCorrelations(aligned.historical);
    expect(lags).toHaveLength(5);
    expect(lags.find((l) => l.lagSteps === 0)?.pearsonR).toBeCloseTo(regression.pearsonR!, 2);

    const timeline = buildCorrelationTimeScale(
      { SE3: { historical: aligned.historical, predicted } },
      { referenceZone: "SE3", resolution: "hourly" },
    );
    expect(timeline.some((s) => s.phase === "historical")).toBe(true);
    expect(timeline.some((s) => s.phase === "current" && s.label === "Now")).toBe(true);
    expect(timeline.some((s) => s.phase === "predicted")).toBe(true);
    expect(timeline[timeline.length - 1].zones.SE3.avgPriceEur).not.toBeNull();
  });
});
