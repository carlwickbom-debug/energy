"use client";

import { useEffect, useMemo, useState } from "react";
import { useOptionalAuth } from "@/components/auth-provider";
import {
  validateMarketPricesEnvelope,
  type ValidatedPricePoint as PricePoint,
} from "@/lib/providers/envelope-validation";

type PriceResolution = "15m" | "1h";

export function MarketPrices() {
  const auth = useOptionalAuth();
  const [localZone, setLocalZone] = useState<string | null>(null);
  const [resolution, setResolution] = useState<PriceResolution>("15m");
  const [points, setPoints] = useState<PricePoint[]>([]);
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
              onClick={() => setResolution("15m")}
            >
              15-min
            </button>
            <button
              type="button"
              aria-pressed={resolution === "1h"}
              onClick={() => setResolution("1h")}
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
                return <i key={`${point.timestamp}-${index}`} style={{ height: `${height}%` }} title={`${point.value.toFixed(2)} €/MWh`} />;
              })}
            </div>
            <div className="analytical-axis px-4 pb-3">
              <span>00:00</span><span>06:00</span><span>12:00</span><span>18:00</span><span>24:00</span>
            </div>
          </section>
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
