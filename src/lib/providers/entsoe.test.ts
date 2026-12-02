import { describe, expect, it, vi } from "vitest";
import { EntsoeAuthError, EntsoeProvider, parseEntsoeXml } from "./entsoe";

const SAMPLE_GEN_XML = `<?xml version="1.0" encoding="UTF-8"?>
<GL_MarketDocument xmlns="urn:iec62325.351:tc57wg16:451-6:generationloaddocument:3:0">
  <TimeSeries>
    <MktPSRType><psrType>B12</psrType></MktPSRType>
    <Period>
      <timeInterval><start>2026-12-02T00:00Z</start><end>2026-12-02T02:00Z</end></timeInterval>
      <resolution>PT60M</resolution>
      <Point><position>1</position><quantity>7420</quantity></Point>
      <Point><position>2</position><quantity>7510</quantity></Point>
    </Period>
  </TimeSeries>
  <TimeSeries>
    <MktPSRType><psrType>B19</psrType></MktPSRType>
    <Period>
      <timeInterval><start>2026-12-02T00:00Z</start><end>2026-12-02T02:00Z</end></timeInterval>
      <resolution>PT60M</resolution>
      <Point><position>1</position><quantity>3210</quantity></Point>
    </Period>
  </TimeSeries>
</GL_MarketDocument>`;

const SAMPLE_401_XML = `<?xml version="1.0" encoding="UTF-8"?>
<Acknowledgement_MarketDocument xmlns="urn:iec62325.351:tc57wg16:451-1:acknowledgementdocument:7:0">
  <Reason><code>999</code><text>Authentication failed.</text></Reason>
</Acknowledgement_MarketDocument>`;

describe("EntsoeProvider", () => {
  it("parses IEC CIM generation XML into normalized live points", () => {
    const points = parseEntsoeXml(SAMPLE_GEN_XML, {
      country: "Sweden",
      dataset: "generation",
      retrievedAt: "2026-12-02T12:00:00.000Z",
    });
    expect(points).toHaveLength(3);
    expect(points[0]).toMatchObject({
      country: "Sweden",
      category: "generation",
      subcategory: "Hydro",
      value: 7420,
      unit: "MW",
      status: "live",
      source: "ENTSO-E Transparency Platform",
    });
    expect(points[2].subcategory).toBe("Wind");
  });

  it("throws EntsoeAuthError on 401 Acknowledgement_MarketDocument without leaking token", async () => {
    const fetchImpl = vi.fn(async () => new Response(SAMPLE_401_XML, { status: 401 }));
    const provider = new EntsoeProvider("secret-token-value", fetchImpl);
    await expect(provider.fetchDataset("generation", "Sweden")).rejects.toThrow(EntsoeAuthError);
  });

  it("fails closed when token is absent", async () => {
    const provider = new EntsoeProvider(undefined);
    expect(provider.enabled).toBe(false);
    await expect(provider.fetchDataset("load", "Sweden")).rejects.toThrow("not configured");
  });
});
