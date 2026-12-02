"use client";

import { useState } from "react";
import { ChevronDown } from "lucide-react";

export function AnalyticalDashboard({ title, eyebrow }: { title: string; eyebrow: string }) {
  const [range, setRange] = useState("24H");
  const [country, setCountry] = useState("Nordic & Baltic");

  const kpis = [
    ["Primary indicator", "48.2 GW"],
    ["Regional capacity", "63.4 GW"],
    ["Current deviation", "+2.6%"],
    ["Data confidence", "Demo · Low"],
  ] as const;

  return (
    <main className="analytical-shell">
      <header className="analytical-header">
        <div><p>{eyebrow}</p><h1>{title}</h1></div>
        <div className="analytical-controls">
          <label>Region<select value={country} onChange={(event) => setCountry(event.target.value)} aria-label="Region"><option>Nordic & Baltic</option><option>Sweden</option><option>Norway</option><option>Denmark</option><option>Finland</option></select></label>
          <div className="range-control" aria-label="Time range">{["1H", "24H", "7D", "30D"].map((item) => <button key={item} aria-pressed={range === item} onClick={() => setRange(item)}>{item}</button>)}</div>
        </div>
      </header>

      <div className="mock-banner"><span>Mock dataset</span><b>{country}</b><small>Illustrative values · no live provider attached</small></div>

      <section className="analytical-kpis">{kpis.map(([label, value]) => <article key={label}><span>{label}</span><strong>{value}</strong></article>)}</section>

      <section className="analytical-grid">
        <article className="analytical-panel wide"><header><div><p>REGIONAL TREND</p><h2>{title} overview</h2></div><button aria-label="Chart unit">GW <ChevronDown size={14} /></button></header><div className="analytical-chart"><i /><i /><i /><i /><svg viewBox="0 0 800 220" role="img" aria-label={`${title} trend`}><path d="M0 166 C70 150 120 172 180 142 S280 115 350 128 S450 80 520 96 S650 58 800 72" fill="none" stroke="#77bdf4" strokeWidth="4" /><path d="M0 176 C100 160 150 180 230 158 S360 148 430 156 S550 120 650 132 S740 112 800 118" fill="none" stroke="#78d6a3" strokeWidth="3" strokeDasharray="7 6" /></svg></div></article>
        <article className="analytical-panel"><header><div><p>BREAKDOWN</p><h2>Regional distribution</h2></div></header><div className="distribution-list"><div><span>Region 1</span><strong>38%</strong><i><b style={{ width: "38%" }} /></i></div><div><span>Region 2</span><strong>27%</strong><i><b style={{ width: "27%" }} /></i></div><div><span>Region 3</span><strong>21%</strong><i><b style={{ width: "21%" }} /></i></div><div><span>Region 4</span><strong>14%</strong><i><b style={{ width: "14%" }} /></i></div></div></article>
      </section>

      <footer className="analytical-footer">Illustrative mock · Source: Internal demo dataset · Timestamp: 2026-12-02 · Quality: Low</footer>
    </main>
  );
}
