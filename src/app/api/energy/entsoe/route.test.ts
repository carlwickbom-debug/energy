import { describe, expect, it } from "vitest";
import { GET } from "./route";

describe("GET /api/energy/entsoe", () => {
  it("rejects unsupported country or dataset parameters", async () => {
    const badCountry = await GET(new Request("http://localhost/api/energy/entsoe?country=Unknown&dataset=generation"));
    expect(badCountry.status).toBe(400);

    const badDataset = await GET(new Request("http://localhost/api/energy/entsoe?country=Sweden&dataset=invalid"));
    expect(badDataset.status).toBe(400);
  });

  it("returns 200 live or 503 unavailable without leaking secrets", async () => {
    const response = await GET(new Request("http://localhost/api/energy/entsoe?country=Sweden&dataset=generation"));
    expect([200, 503]).toContain(response.status);
    const body = await response.json();
    expect(JSON.stringify(body)).not.toContain("35d3c9a1");
  });
});
