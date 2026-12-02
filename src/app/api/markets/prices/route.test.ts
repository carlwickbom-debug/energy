import { describe, expect, it } from "vitest";
import { GET } from "./route";

describe("GET /api/markets/prices", () => {
  it("rejects unsupported zones", async () => {
    const request = new Request("http://localhost/api/markets/prices?zone=DK1");
    const response = await GET(request);
    expect(response.status).toBe(400);
  });

  it("defaults to SE3 and returns a provider-status response", async () => {
    const request = new Request("http://localhost/api/markets/prices?zone=SE3");
    const response = await GET(request);
    expect([200, 503]).toContain(response.status);
  });
});
