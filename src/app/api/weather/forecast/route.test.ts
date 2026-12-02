import { describe, expect, it } from "vitest";
import { GET } from "./route";

describe("GET /api/weather/forecast", () => {
  it("rejects unsupported locations", async () => {
    const response = await GET(new Request("http://localhost/api/weather/forecast?location=Unknown"));
    expect(response.status).toBe(400);
  });

  it("supports Stockholm by default", async () => {
    const response = await GET(new Request("http://localhost/api/weather/forecast"));
    expect([200, 503]).toContain(response.status);
  });
});
