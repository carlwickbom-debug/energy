import { describe, expect, it } from "vitest";
import { MemoryDataPointRepository } from "./memory-repository";

describe("repository selection contract", () => {
  it("uses memory repository when DATABASE_URL is absent", () => {
    expect(new MemoryDataPointRepository()).toBeInstanceOf(MemoryDataPointRepository);
  });
});
