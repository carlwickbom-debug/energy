"use client";

import { useMemo, useState } from "react";

const sources = [
  ["Hydro", 42, "#4ba8d1"], ["Wind", 24, "#78c69a"], ["Nuclear", 18, "#a78bfa"],
  ["Thermal", 10, "#e2a84b"], ["Solar", 6, "#e8d76e"],
] as const;

export function GenerationProduction() {
  const [country, setCountry] = useState("Nordic & Baltic");
  const [range, setRange] = useState("24H");
  const scale = country === "Sweden" ? 0.21 : country === "Norway" ? 0.19 : country === "Denmark" ? 0.16 : country === "Finland" ? 0.18 : 1;
  const values = useMemo(() => ({ capacity: Math.round(63400 * scale), generation: Math.round(48240 * scale), factor: country === "Nordic & Baltic" ? 76 : 68 }), [country, scale]);

  return (
    <main className="analytical-shell">
      <header className="analytical-header">
        <div><p>GENERATION</p><h1>Generation & Production</h1></div>
        <div className="analytical-controls">
          <label>Country<select value={country} onChange={(event) => setCountry(event.target.value)} aria-label="Country"><option>Nordic & Baltic</option><option>Sweden</option><option>Norway</option><option>Denmark</option><option>Finland</option><option>Estonia</option><option>Latvia</option><option>Lithuania</option></select></label>
          <div className="range-control" aria-label="Time range">{["1H", "24H", "7D", "30D"].map((item) => <button key={item} aria-pressed={range === item} onClick={() => setRange(item)}>{item}</button>)}</div>
        </div>
      </header>
      <div className="mock-banner"><span>Mock dataset</span><b>{country} · {range}</b><small>Illustrative generation · no production provider attached</small></div>
      <section className="analytical-kpis">
        <article><span>Total generation</span><strong>{values.generation.toLocaleString()} MW</strong></article>
        <article><span>Installed capacity</span><strong>{values.capacity.toLocaleString()} MW</strong></article>
        <article><span>Capacity factor</span><strong>{values.factor}%</strong></article>
        <article><span>Renewable share</span><strong>72%</strong></article>
      </section>
      <section className="analytical-grid">
        <article className="analytical-panel wide"><header><div><p>PRODUCTION</p><h2>Generation by source</h2></div></header><div className="source-bars">{sources.map(([label, value, color]) => <div key={label}><span>{label}</span><i><b style={{ width: `${value * 2}%`, background: color }} /></i><strong>{value}%</strong></div>)}</div></article>
        <article className="analytical-panel"><header><div><p>FORECAST</p><h2>Actual vs forecast</h2></div></header><div className="forecast-list"><div><span>Actual</span><strong>{values.generation.toLocaleString()} MW</strong></div><div><span>Forecast</span><strong>{Math.round(values.generation * 1.018).toLocaleString()} MW</strong></div><div><span>Forecast error</span><strong>−1.8%</strong></div></div></article>
      </section>
      <footer className="analytical-footer">Mock generation data · Source: internal demonstration dataset · Quality: low · Unit: MW</footer>
    </main>
  );
}
