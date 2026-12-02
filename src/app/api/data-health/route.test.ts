import { describe, expect, it, vi } from "vitest";
import { dataPointRepository } from "@/lib/storage/repository";
import { GET } from "./route";

describe("GET /api/data-health", () => {
  it("reports no-data health before provider ingestion", async () => {
    vi.spyOn(dataPointRepository, "getDataHealth").mockResolvedValueOnce({
      provider: "none",
      status: "unavailable",
      lastUpdate: null,
    });
    const response = await GET();
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toMatchObject({ status: "no-data", provider: "none", dataStatus: "unavailable", lastUpdate: null });
  });
});
