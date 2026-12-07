"use client";

import { useEffect, useMemo, useState } from "react";
import { useOptionalAuth } from "@/components/auth-provider";
import {
  validateMarketPricesEnvelope,
  type ValidatedPricePoint as PricePoint,
} from "@/lib/providers/envelope-validation";

type PriceResolution = "15m" | "1h";
const SWEDISH_ZONES = ["SE1", "SE2", "SE3", "SE4"] as const;

interface ZoneSummary {
  zone: string;
  current: number;
  average: number;
}

export function MarketPrices() {
  const auth = useOptionalAuth();
  const [localZone, setLocalZone] = useState<string | null>(null);
  const [resolution, setResolution] = useState<PriceResolution>("15m");
  const [points, setPoints] = useState<PricePoint[]>([]);
  const [zoneSummaries, setZoneSummaries] = useState<ZoneSummary[]>([]);
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const [status, setStatus] = useState("loading");
  const zone = localZone ?? auth?.preferences?.preferredZone ?? "SE3";

  useEffect(() => {
    let active = true;
    fetch(`/api/markets/prices?zone=${zone}`, { cache: "no-store" })
      .then(async (response) => {
        const body = await response.json();
        if (!active) return;
        const validated = validateMarketPricesEnvelope(body);
        if (!response.ok || !validated) {
          setStatus("unavailable");
          setPoints([]);
          return;
        }
        setPoints(validated);
        setSelectedIndex(null);
        setStatus("live");
      })
      .catch(() => {
        if (active) {
          setStatus("unavailable");
          setPoints([]);
        }
      });
    return () => {
      active = false;
    };
  }, [zone]);

  useEffect(() => {
    let active = true;
    Promise.all(
      SWEDISH_ZONES.map(async (z): Promise<ZoneSummary | null> => {
        try {
          const response = await fetch(`/api/markets/prices?zone=${z}`, { cache: "no-store" });
          const body = await response.json();
          const validated = response.ok ? validateMarketPricesEnvelope(body) : null;
          if (!validated || validated.length === 0) return null;
          const values = validated.map((p) => p.value);
          return {
            zone: z,
            current: values[values.length - 1],
            average: values.reduce((sum, v) => sum + v, 0) / values.length,
          };
        } catch {
          return null;
        }
      }),
    ).then((results) => {
      if (!active) return;
      setZoneSummaries(results.filter((item): item is ZoneSummary => item !== null));
    });
    return () => {
      active = false;
    };
  }, []);

  const displayedPoints = useMemo(() => {
    const base = points.slice(0, 96);
    if (resolution === "15m" || base.length <= 24) return base;
    const hourly: PricePoint[] = [];
    for (let i = 0; i < base.length; i += 4) {
      const bucket = base.slice(i, i + 4);
      const avg = bucket.reduce((sum, item) => sum + item.value, 0) / bucket.length;
      hourly.push({ ...bucket[0], value: Math.round(avg * 100) / 100 });
    }
    return hourly;
  }, [points, resolution]);

  const values = points.map((point) => point.value);
  const current = values.length ? values[values.length - 1] : null;
  const average = values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
  const minimum = values.length ? Math.min(...values) : null;
  const maximum = values.length ? Math.max(...values) : null;

  const se1 = zoneSummaries.find((s) => s.zone === "SE1");
  const se4 = zoneSummaries.find((s) => s.zone === "SE4");
  const northSouthSpread = se1 && se4 ? se4.average - se1.average : null;

  const inspectedPoint =
    selectedIndex !== null && displayedPoints[selectedIndex]
      ? displayedPoints[selectedIndex]
      : null;

  return (
    <main className="market-shell">
      <header className="market-header">
        <div><p>MARKET DATA</p><h1>Markets & Prices</h1></div>
        <div className="analytical-controls">
          <label>
            Zone
            <select
              value={zone}
              onChange={(event) => {
                const nextZone = event.target.value;
                setStatus("loading");
                setPoints([]);
                setSelectedIndex(null);
                setLocalZone(nextZone);
                if (auth?.user && auth.preferences) {
                  void auth.savePreferences({ ...auth.preferences, preferredZone: nextZone });
                }
              }}
              aria-label="Bidding zone"
            >
              <option>SE1</option>
              <option>SE2</option>
              <option>SE3</option>
              <option>SE4</option>
            </select>
          </label>
          <div className="range-control" role="group" aria-label="Price resolution">
            <button
              type="button"
              aria-pressed={resolution === "15m"}
              onClick={() => {
                setSelectedIndex(null);
                setResolution("15m");
              }}
            >
              15-min
            </button>
            <button
              type="button"
              aria-pressed={resolution === "1h"}
              onClick={() => {
                setSelectedIndex(null);
                setResolution("1h");
              }}
            >
              Hourly
            </button>
          </div>
        </div>
      </header>

      {status === "loading" && <section className="market-state">Loading live Swedish spot prices…</section>}
      {status === "unavailable" && <section className="market-state">Elprisetjustnu is unavailable. No stale price is being substituted.</section>}

      {status === "live" && (
        <>
          <section className="market-kpis">
            <article><span>Current period</span><strong>{current?.toFixed(2)} €/MWh</strong></article>
            <article><span>Daily average</span><strong>{average?.toFixed(2)} €/MWh</strong></article>
            <article><span>Minimum</span><strong>{minimum?.toFixed(2)} €/MWh</strong></article>
            <article><span>Maximum</span><strong>{maximum?.toFixed(2)} €/MWh</strong></article>
          </section>
          <section className="price-panel">
            <header>
              <div>
                <p>{resolution === "15m" ? "DAY-AHEAD / 15-MINUTE" : "DAY-AHEAD / HOURLY AVERAGE"}</p>
                <h2>{zone} spot price</h2>
              </div>
              <span className="live-price-badge">LIVE · ELPRISETJUSTNU DERIVED</span>
            </header>
            <div className="price-bars" role="img" aria-label={`${zone} spot price chart`}>
              {displayedPoints.map((point, index) => {
                const span = maximum !== null && minimum !== null ? maximum - minimum : 0;
                const height = span > 0 ? 20 + ((point.value - minimum!) / span) * 70 : 45;
                return (
                  <i
                    key={`${point.timestamp}-${index}`}
                    role="button"
                    tabIndex={0}
                    aria-label={`${point.timestamp.slice(11, 16)} ${point.value.toFixed(2)} EUR/MWh`}
                    style={{
                      height: `${height}%`,
                      opacity: selectedIndex === null || selectedIndex === index ? 1 : 0.55,
                    }}
                    title={`${point.timestamp.slice(11, 16)} · ${point.value.toFixed(2)} €/MWh`}
                    onClick={() => setSelectedIndex(index)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        setSelectedIndex(index);
                      }
                    }}
                  />
                );
              })}
            </div>
            <div className="analytical-axis px-4 pb-2">
              <span>00:00</span><span>06:00</span><span>12:00</span><span>18:00</span><span>24:00</span>
            </div>
            {inspectedPoint && (
              <div className="mx-4 mb-3 flex items-center justify-between rounded border border-[#26394a] bg-[#0b151f] px-3 py-2 text-xs text-[#dceafa]" role="status">
                <span>Selected interval: {inspectedPoint.timestamp.slice(0, 16).replace("T", " ")}</span>
                <strong>{inspectedPoint.value.toFixed(2)} €/MWh</strong>
              </div>
            )}
          </section>

          {zoneSummaries.length > 0 && (
            <section className="mt-4 rounded-lg border border-[#1d2a36] bg-[#111b25] p-4" aria-label="SE1 to SE4 zone comparison">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-[10px] font-bold tracking-widest text-[#71879a] uppercase">REGIONAL SPREAD</p>
                  <h2 className="text-sm font-semibold text-[#edf3f7]">SE1–SE4 live bidding zone comparison</h2>
                </div>
                {northSouthSpread !== null && (
                  <span className="rounded border border-[#26394a] bg-[#0d161f] px-2.5 py-1 text-xs text-[#a6cdf2]">
                    SE4 − SE1 spread: <strong>{northSouthSpread >= 0 ? "+" : ""}{northSouthSpread.toFixed(2)} €/MWh</strong>
                  </span>
                )}
              </div>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {zoneSummaries.map((summary) => (
                  <button
                    key={summary.zone}
                    type="button"
                    onClick={() => {
                      if (summary.zone !== zone) {
                        setStatus("loading");
                        setPoints([]);
                        setSelectedIndex(null);
                        setLocalZone(summary.zone);
                      }
                    }}
                    className={`rounded border p-3 text-left transition ${
                      summary.zone === zone
                        ? "border-[#4ba8d1] bg-[#142636]"
                        : "border-[#1d2a36] bg-[#0d161f] hover:border-[#2e485f]"
                    }`}
                  >
                    <div className="flex items-center justify-between text-xs text-[#8494a5]">
                      <span>{summary.zone}</span>
                      <span>Avg {summary.average.toFixed(2)} €</span>
                    </div>
                    <strong className="mt-1 block text-base text-[#edf3f7]">{summary.current.toFixed(2)} €/MWh</strong>
                  </button>
                ))}
              </div>
            </section>
          )}

          <footer className="source-footer">
            <span>Source: <a href="https://www.elprisetjustnu.se/elpris-api" target="_blank" rel="noreferrer">Elprisetjustnu.se</a></span>
            <span>Derived from ENTSO-E and exchange-rate conversion; excludes VAT, fees and taxes.</span>
            {points[0] && <span>Updated: {new Date(points[0].retrievedAt).toLocaleString()}</span>}
          </footer>
        </>
      )}
    </main>
  );
}
