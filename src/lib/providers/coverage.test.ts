import { describe, expect, it } from "vitest";
import { isSupportedCountry } from "./coverage";

describe("country coverage", () => {
  it("accepts all Nordic and Baltic region values", () => {
    expect(isSupportedCountry("Nordic & Baltic")).toBe(true);
    expect(isSupportedCountry("Iceland")).toBe(true);
    expect(isSupportedCountry("Lithuania")).toBe(true);
  });

  it("rejects unknown or untrusted values", () => {
    expect(isSupportedCountry("unknown")).toBe(false);
    expect(isSupportedCountry("SE\n--admin")).toBe(false);
  });
});
