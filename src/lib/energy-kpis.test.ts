import { describe, expect, it } from "vitest";
import { calculateNetBalance, calculateRenewableShare } from "./energy-kpis";

describe("energy KPI engine", () => {
  it("calculates net balance in MW", () => {
    expect(calculateNetBalance(48240, 45920)).toBe(2320);
  });

  it("calculates renewable share as a percentage", () => {
    expect(calculateRenewableShare(24500, 48240)).toBe(50.8);
  });

  it("returns null for missing denominators", () => {
    expect(calculateRenewableShare(100, 0)).toBeNull();
  });
});
