"use client";

import { useState } from "react";

export function HydroStorage() {
  const [country, setCountry] = useState("Nordic & Baltic");
  const [range, setRange] = useState("24H");
  const scale = country === "Norway" ? 0.31 : country === "Sweden" ? 0.29 : country === "Finland" ? 0.18 : country === "Denmark" ? 0.06 : 1;

  return (
    <main className="analytical-shell">
      <header className="analytical-header"><div><p>HYDROLOGY</p><h1>Hydro & Storage</h1></div><div className="analytical-controls"><label>Country<select value={country} onChange={(event) => setCountry(event.target.value)} aria-label="Country"><option>Nordic & Baltic</option><option>Norway</option><option>Sweden</option><option>Finland</option><option>Denmark</option><option>Estonia</option><option>Latvia</option><option>Lithuania</option></select></label><div className="range-control" aria-label="Time range">{["1H", "24H", "7D", "30D"].map((item) => <button key={item} aria-pressed={range === item} onClick={() => setRange(item)}>{item}</button>)}</div></div></header>
      <div className="mock-banner"><span>Mock dataset</span><b>{country} · {range}</b><small>Illustrative reservoirs · no hydrology provider attached</small></div>
      <section className="analytical-kpis"><article><span>Reservoir fill</span><strong>{Math.round(68 * scale + 21)}%</strong></article><article><span>Stored energy</span><strong>{Math.round(184000 * scale).toLocaleString()} GWh</strong></article><article><span>Hydro output</span><strong>{Math.round(12600 * scale).toLocaleString()} MW</strong></article><article><span>Pumped storage</span><strong>{Math.round(3200 * scale).toLocaleString()} MW</strong></article></section>
      <section className="analytical-grid"><article className="analytical-panel wide"><header><div><p>RESERVOIRS</p><h2>Reservoir fill trend</h2></div></header><div className="analytical-chart"><svg viewBox="0 0 800 220" role="img" aria-label="Reservoir fill trend"><path d="M0 145C80 138 130 128 190 132S290 110 350 118S470 84 530 92S650 72 800 82" fill="none" stroke="#55a9d6" strokeWidth="4" /></svg></div></article><article className="analytical-panel"><header><div><p>STORAGE</p><h2>Storage status</h2></div></header><div className="forecast-list"><div><span>Hydrological status</span><strong>Normal</strong></div><div><span>vs seasonal average</span><strong>+3.8%</strong></div><div><span>Battery utilization</span><strong>{Math.round(42 * scale)}%</strong></div></div></article></section>
      <footer className="analytical-footer">Mock hydro/storage data · Source: internal demonstration dataset · Quality: low · Unit: GWh/MW</footer>
    </main>
  );
}
