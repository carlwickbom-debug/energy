import { describe, expect, it } from "vitest";
import { GET } from "./route";

describe("GET /api/data-health", () => {
  it("reports no-data health before provider ingestion", async () => {
    const response = await GET();
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toMatchObject({ status: "no-data", provider: "none", dataStatus: "unavailable", lastUpdate: null });
  });
});
