import { describe, expect, it } from "vitest";
import { GET, PUT } from "./route";

describe("/api/user/preferences", () => {
  it("rejects unauthenticated GET requests", async () => {
    const response = await GET(new Request("http://localhost/api/user/preferences"));
    expect(response.status).toBe(401);
  });

  it("rejects unauthenticated PUT requests", async () => {
    const response = await PUT(
      new Request("http://localhost/api/user/preferences", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ preferredCountry: "Sweden" }),
      }),
    );
    expect(response.status).toBe(401);
  });
});
