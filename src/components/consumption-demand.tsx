"use client";

import { useState } from "react";

export function ConsumptionDemand() {
  const [country, setCountry] = useState("Nordic & Baltic");
  const [range, setRange] = useState("24H");
  const scale = country === "Sweden" ? 0.21 : country === "Norway" ? 0.19 : country === "Denmark" ? 0.16 : country === "Finland" ? 0.18 : 1;
  const average = Math.round(45920 * scale);

  return (
    <main className="analytical-shell">
      <header className="analytical-header"><div><p>DEMAND</p><h1>Consumption & Demand</h1></div><div className="analytical-controls"><label>Country<select value={country} onChange={(event) => setCountry(event.target.value)} aria-label="Country"><option>Nordic & Baltic</option><option>Sweden</option><option>Norway</option><option>Denmark</option><option>Finland</option><option>Estonia</option><option>Latvia</option><option>Lithuania</option></select></label><div className="range-control" aria-label="Time range">{["1H", "24H", "7D", "30D"].map((item) => <button key={item} aria-pressed={range === item} onClick={() => setRange(item)}>{item}</button>)}</div></div></header>
      <div className="mock-banner"><span>Mock dataset</span><b>{country} · {range}</b><small>Illustrative demand · no consumption provider attached</small></div>
      <section className="analytical-kpis"><article><span>Average demand</span><strong>{average.toLocaleString()} MW</strong></article><article><span>Peak demand</span><strong>{Math.round(average * 1.13).toLocaleString()} MW</strong></article><article><span>Minimum demand</span><strong>{Math.round(average * 0.82).toLocaleString()} MW</strong></article><article><span>Forecast error</span><strong>1.2%</strong></article></section>
      <section className="analytical-grid"><article className="analytical-panel wide"><header><div><p>LOAD CURVE</p><h2>Consumption profile</h2></div></header><div className="analytical-chart"><svg viewBox="0 0 800 220" role="img" aria-label="Consumption load curve"><path d="M0 170C55 150 100 156 150 132S250 95 320 118S430 72 500 90S610 54 680 82S760 68 800 78" fill="none" stroke="#78d6a3" strokeWidth="4" /></svg></div></article><article className="analytical-panel"><header><div><p>TRENDS</p><h2>Demand indicators</h2></div></header><div className="forecast-list"><div><span>vs previous period</span><strong>−0.6%</strong></div><div><span>vs 30-day average</span><strong>+1.4%</strong></div><div><span>Anomaly</span><strong>None detected</strong></div></div></article></section>
      <footer className="analytical-footer">Mock consumption data · Source: internal demonstration dataset · Quality: low · Unit: MW</footer>
    </main>
  );
}
