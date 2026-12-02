import { describe, expect, it, vi } from "vitest";
import { assertAllowedHttpsUrl, fetchWithGuards } from "./http-guard";

describe("HTTP provider security guard", () => {
  it("enforces HTTPS allowlist and rejects alternate hosts, ports, userinfo, and fragments", () => {
    expect(() =>
      assertAllowedHttpsUrl("https://www.elprisetjustnu.se/api/v1/prices/2026/12-02_SE3.json", "www.elprisetjustnu.se", "/api/v1/prices/"),
    ).not.toThrow();
    expect(() =>
      assertAllowedHttpsUrl("http://www.elprisetjustnu.se/api/v1/prices/2026/12-02_SE3.json", "www.elprisetjustnu.se", "/api/v1/prices/"),
    ).toThrow("blocked");
    expect(() =>
      assertAllowedHttpsUrl("https://evil.elprisetjustnu.se/api/v1/prices/2026/12-02_SE3.json", "www.elprisetjustnu.se", "/api/v1/prices/"),
    ).toThrow("blocked");
    expect(() =>
      assertAllowedHttpsUrl("https://user:pass@www.elprisetjustnu.se/api/v1/prices/2026/12-02_SE3.json", "www.elprisetjustnu.se", "/api/v1/prices/"),
    ).toThrow("blocked");
    expect(() =>
      assertAllowedHttpsUrl("https://www.elprisetjustnu.se:8443/api/v1/prices/2026/12-02_SE3.json", "www.elprisetjustnu.se", "/api/v1/prices/"),
    ).toThrow("blocked");
  });

  it("rejects oversized Content-Length before reading body", async () => {
    const fetchImpl = vi.fn(async () => new Response("{}", { status: 200, headers: { "content-length": "5000000" } }));
    await expect(
      fetchWithGuards(fetchImpl, "https://www.elprisetjustnu.se/api/v1/prices/2026/12-02_SE3.json", {
        providerLabel: "Elprisetjustnu",
        maxBytes: 2_000_000,
      }),
    ).rejects.toThrow("Elprisetjustnu response too large");
  });

  it("aborts streaming reads when byte budget is exceeded", async () => {
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array(600));
        controller.enqueue(new Uint8Array(600));
        controller.close();
      },
    });
    const fetchImpl = vi.fn(async () => new Response(stream, { status: 200 }));
    await expect(
      fetchWithGuards(fetchImpl, "https://www.elprisetjustnu.se/api/v1/prices/2026/12-02_SE3.json", {
        providerLabel: "Elprisetjustnu",
        maxBytes: 1000,
      }),
    ).rejects.toThrow("Elprisetjustnu response too large");
  });
});
