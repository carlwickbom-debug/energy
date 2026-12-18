import { describe, expect, it } from "vitest";
import { GET } from "./route";

describe("GET /api/markets/prices", () => {
  it("rejects unsupported zones with 400", async () => {
    const request = new Request("http://localhost/api/markets/prices?zone=INVALID");
    const response = await GET(request);
    expect(response.status).toBe(400);
  });

  it("supports non-Swedish bidding zones like DK1 and NO2", async () => {
    const dkReq = new Request("http://localhost/api/markets/prices?zone=DK1");
    const dkRes = await GET(dkReq);
    expect([200, 503]).toContain(dkRes.status);

    const noReq = new Request("http://localhost/api/markets/prices?zone=NO2");
    const noRes = await GET(noReq);
    expect([200, 503]).toContain(noRes.status);
  }, 15_000);

  it("defaults to SE3 and returns a provider-status response", async () => {
    const request = new Request("http://localhost/api/markets/prices?zone=SE3");
    const response = await GET(request);
    expect([200, 503]).toContain(response.status);
  });
});
