import { describe, expect, it } from "vitest";
import {
  BASE_MAP_HEIGHT,
  BASE_MAP_WIDTH,
  clampMapZoom,
  computeMapViewBox,
  projectToStagePercent,
} from "./overview-map";

describe("overview-map viewport helpers", () => {
  it("clamps map zoom within supported min and max", () => {
    expect(clampMapZoom(0.5)).toBe(1);
    expect(clampMapZoom(1.4)).toBe(1.4);
    expect(clampMapZoom(4)).toBe(2.2);
    expect(clampMapZoom(Number.NaN)).toBe(1);
  });

  it("centers default viewBox and clamps zoomed focus inside map bounds", () => {
    const base = computeMapViewBox(1);
    expect(base).toEqual({
      x: 0,
      y: 0,
      width: BASE_MAP_WIDTH,
      height: BASE_MAP_HEIGHT,
      zoom: 1,
    });

    const zoomedEdge = computeMapViewBox(2, [20, 20]);
    expect(zoomedEdge.x).toBe(0);
    expect(zoomedEdge.y).toBe(0);
    expect(zoomedEdge.width).toBe(360);
    expect(zoomedEdge.height).toBe(300);

    const zoomedCenter = computeMapViewBox(1.5, [360, 300]);
    expect(zoomedCenter.width).toBe(480);
    expect(zoomedCenter.height).toBe(400);
    expect(zoomedCenter.x).toBe(120);
    expect(zoomedCenter.y).toBe(100);
  });

  it("translates SVG points relative to zoomed viewBox", () => {
    const vb = computeMapViewBox(2, [360, 300]);
    const pct = projectToStagePercent([360, 300], vb);
    expect(pct).toEqual({ leftPct: 50, topPct: 50 });
  });
});
