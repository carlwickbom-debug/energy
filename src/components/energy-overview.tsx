"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import {
  Activity,
  Bell,
  ChevronDown,
  CircleGauge,
  CloudSun,
  Factory,
  Grid3X3,
  LayoutDashboard,
  Map,
  Menu,
  Search,
  Settings,
  Zap,
} from "lucide-react";

const countries = ["Nordic & Baltic", "Sweden", "Norway", "Denmark", "Finland", "Iceland", "Estonia", "Latvia", "Lithuania"];

const mix = [
  { label: "Hydro", value: 42, color: "#35a7d7" },
  { label: "Wind", value: 24, color: "#74c69d" },
  { label: "Nuclear", value: 18, color: "#a78bfa" },
  { label: "Thermal", value: 10, color: "#f59e0b" },
  { label: "Solar", value: 6, color: "#f7d774" },
];

function formatMw(value: number, unit: "MW" | "GW" = "MW") {
  const display = unit === "GW" ? value / 1000 : value;
  return `${display.toLocaleString("en-US", { maximumFractionDigits: unit === "GW" ? 2 : 0 })} ${unit}`;
}

export function EnergyOverview() {
  const [selected, setSelected] = useState("Nordic & Baltic");
  const [timeRange, setTimeRange] = useState("24H");
  const [menuOpen, setMenuOpen] = useState(false);
  const [notificationOpen, setNotificationOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [unit, setUnit] = useState<"MW" | "GW">("MW");

  const values = useMemo(() => {
    const scale = selected === "Nordic & Baltic" ? 1 : selected === "Sweden" ? 0.21 : selected === "Norway" ? 0.19 : selected === "Denmark" ? 0.16 : selected === "Finland" ? 0.18 : 0.13;
    const generation = Math.round(48240 * scale);
    const consumption = Math.round(45920 * scale);
    const mixForSelection = selected === "Nordic & Baltic"
      ? mix
      : mix.map((item) => ({
          ...item,
          value: item.label === "Hydro" ? Math.round(item.value * (scale < 0.2 ? 0.8 : 1)) : item.value,
        }));
    const renewable = mixForSelection
      .filter((item) => ["Hydro", "Wind", "Solar"].includes(item.label))
      .reduce((sum, item) => sum + item.value, 0);
    return { generation, consumption, net: generation - consumption, renewable, mix: mixForSelection };
  }, [selected]);

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand-mark"><Zap size={19} fill="currentColor" /></div>
        <nav className="side-nav" aria-label="Dashboards">
          <Link className="nav-icon active" href="/" aria-label="Energy overview" aria-current="page"><LayoutDashboard size={19} /></Link>
          <Link className="nav-icon" href="/dashboards/generation" aria-label="Generation"><Factory size={19} /></Link>
          <Link className="nav-icon" href="/dashboards/markets" aria-label="Market"><CircleGauge size={19} /></Link>
          <Link className="nav-icon" href="/dashboards/grid" aria-label="Grid"><Grid3X3 size={19} /></Link>
          <Link className="nav-icon" href="/dashboards/assets" aria-label="Map"><Map size={19} /></Link>
          <Link className="nav-icon" href="/dashboards/weather" aria-label="Weather"><CloudSun size={19} /></Link>
          <Link className="nav-icon" href="/dashboards/incidents" aria-label="Activity"><Activity size={19} /></Link>
        </nav>
        <button className="nav-icon settings" aria-label="Settings"><Settings size={19} /></button>
      </aside>

      <main className="main-canvas">
        <header className="topbar">
          <button className="mobile-menu" aria-label="Open menu" aria-expanded={menuOpen} onClick={() => setMenuOpen((open) => !open)}><Menu size={20} /></button>
          <div>
            <p className="eyebrow">SITUATIONAL AWARENESS</p>
            <h1>Energy Overview</h1>
          </div>
          <div className="top-actions">
            <label className="search-box">
              <Search size={16} />
              <input aria-label="Search assets and events" placeholder="Search assets or areas" value={searchQuery} onChange={(event) => setSearchQuery(event.target.value)} />
            </label>
            <button className="icon-button" aria-label="Notifications" aria-expanded={notificationOpen} onClick={() => setNotificationOpen((open) => !open)}><Bell size={18} /><span className="alert-dot" /></button>
          </div>
        </header>

        {notificationOpen && <div className="notification-panel"><strong>3 system notices</strong><span>Two incidents and one forecast revision are active.</span></div>}

        <section className="filterbar" aria-label="Global filters">
          <div className="country-tabs">
            {countries.slice(0, 5).map((country) => (
              <button
                key={country}
                className={selected === country ? "filter-chip active" : "filter-chip"}
                onClick={() => setSelected(country)}
                aria-label={country}
                aria-pressed={selected === country}
              >
                {country === "Nordic & Baltic" ? "Region" : country}
              </button>
            ))}
            <div className="country-menu-wrap">
              <button className="filter-chip" aria-label="More countries" aria-expanded={menuOpen} onClick={() => setMenuOpen((open) => !open)}>+ 4 <ChevronDown size={13} /></button>
              {menuOpen && <div className="country-menu">{countries.slice(5).map((country) => <button key={country} onClick={() => { setSelected(country); setMenuOpen(false); }}>{country}</button>)}</div>}
            </div>
          </div>
          <div className="time-tabs">
            {["1H", "24H", "7D", "30D"].map((range) => (
              <button key={range} className={timeRange === range ? "time-chip active" : "time-chip"} onClick={() => setTimeRange(range)} aria-pressed={timeRange === range}>{range}</button>
            ))}
          </div>
        </section>

        {selected !== "Nordic & Baltic" && <div className="selection-banner"><strong>{selected} view</strong><span>Filtered across applicable widgets</span><button onClick={() => setSelected("Nordic & Baltic")}>Reset</button></div>}

        <section className="kpi-grid">
          <article className="kpi-card"><span className="kpi-label">Total generation</span><strong>{formatMw(values.generation, unit)}</strong><small className="positive">↑ 3.8% <b>vs previous 24h · mock</b></small></article>
          <article className="kpi-card"><span className="kpi-label">Total consumption</span><strong>{formatMw(values.consumption, unit)}</strong><small>Demand is stable <b>−0.6% · mock</b></small></article>
          <article className="kpi-card"><span className="kpi-label">Net balance</span><strong>{values.net >= 0 ? "+" : ""}{formatMw(values.net, unit)}</strong><small className="positive">Export balance <b>mock indicator</b></small></article>
          <article className="kpi-card"><span className="kpi-label">Renewable share</span><strong>{values.renewable}%</strong><small className="positive">↑ 1.9 pp <b>vs 30-day avg</b></small></article>
        </section>

        <section className="dashboard-grid">
          <article className="panel generation-panel">
            <header className="panel-header"><div><p>PRODUCTION MIX</p><h2>Generation & consumption · {timeRange}</h2></div><button onClick={() => setUnit((current) => current === "MW" ? "GW" : "MW")}>{unit} <ChevronDown size={14} /></button></header>
            <div className="chart-wrap">
              <div className="y-label">MW × 1,000</div>
              <div className="line-chart">
                <div className="grid-lines"><i /><i /><i /><i /></div>
                <svg viewBox="0 0 800 220" role="img" aria-label="Generation and consumption trend">
                  <path d="M0 150 C70 145 85 160 145 132 S250 100 310 118 S420 75 500 88 S600 45 670 65 S760 52 800 40" fill="none" stroke="#59a9ff" strokeWidth="3" />
                  <path d="M0 138 C80 140 120 150 180 142 S280 128 350 136 S470 112 530 118 S650 105 800 92" fill="none" stroke="#78d6a3" strokeWidth="3" strokeDasharray="7 6" />
                </svg>
                <div className="x-labels"><span>00:00</span><span>04:00</span><span>08:00</span><span>12:00</span><span>16:00</span><span>20:00</span><span>24:00</span></div>
              </div>
            </div>
            <div className="chart-legend"><span><i className="blue" /> Generation</span><span><i className="green" /> Consumption</span></div>
          </article>

          <article className="panel mix-panel">
            <header className="panel-header"><div><p>GENERATION</p><h2>Source mix</h2></div></header>
            <div className="mix-content">
              <div className="donut" aria-label={`Renewable share ${values.renewable} percent`}><span><strong>{values.renewable}%</strong><small>Renewable</small></span></div>
              <div className="mix-list">{values.mix.map((item) => <div key={item.label}><span><i style={{ background: item.color }} />{item.label}</span><strong>{item.value}%</strong></div>)}</div>
            </div>
          </article>

          <article className="panel map-panel">
            <header className="panel-header"><div><p>REGIONAL VIEW</p><h2>Nordic & Baltic system</h2></div><span className="live-badge"><i /> MOCK DATA</span></header>
            <div className="region-map" role="img" aria-label="Nordic and Baltic transmission map">
              <svg viewBox="0 0 760 390" aria-hidden="true">
                <defs>
                  <marker id="flowArrow" markerWidth="8" markerHeight="8" refX="6" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 Z" fill="#73b8ed" /></marker>
                </defs>
                <g className="map-countries">
                  <path d="M74 238 L93 218 L130 213 L160 226 L154 246 L124 258 L89 253 Z" />
                  <path d="M238 28 L265 20 L286 42 L303 72 L297 105 L314 140 L305 173 L323 205 L307 232 L281 220 L264 184 L248 151 L230 119 L212 84 Z" />
                  <path d="M306 72 L344 58 L365 91 L373 130 L391 164 L380 205 L352 230 L323 205 L314 140 L297 105 Z" />
                  <path d="M316 236 L337 228 L356 237 L348 250 L330 253 Z M299 250 L318 244 L326 258 L315 270 L297 267 Z M329 266 L349 258 L360 268 L347 280 Z" />
                  <path d="M365 91 L405 60 L449 72 L479 101 L492 137 L476 174 L447 203 L414 209 L391 164 L373 130 Z" />
                  <path d="M447 203 L485 193 L515 205 L508 220 L468 222 Z" />
                  <path d="M468 222 L508 220 L537 235 L526 251 L480 250 Z" />
                  <path d="M480 250 L526 251 L543 270 L527 290 L485 282 Z" />
                </g>
                <g className="map-borders"><path d="M306 72 L344 58 L365 91 L373 130" /><path d="M365 91 L405 60 L449 72 L479 101" /><path d="M447 203 L485 193 L515 205" /><path d="M468 222 L508 220 L537 235" /></g>
                <g className="transmission-links">
                  <path className="flow strong" d="M338 148 C372 138 405 138 445 150" markerEnd="url(#flowArrow)" />
                  <path className="flow" d="M348 221 C390 236 430 232 479 224" markerEnd="url(#flowArrow)" />
                  <path className="flow" d="M336 246 C350 270 380 286 420 287" markerEnd="url(#flowArrow)" />
                  <path className="flow" d="M300 200 C322 210 334 220 348 221" markerEnd="url(#flowArrow)" />
                  <path className="flow reduced" d="M526 238 C568 218 606 220 646 237" markerEnd="url(#flowArrow)" />
                  <path className="flow" d="M526 257 C566 268 604 280 630 300" markerEnd="url(#flowArrow)" />
                  <path className="flow dotted" d="M149 238 C220 254 268 250 316 250" />
                </g>
                <g className="map-nodes"><circle cx="338" cy="148" r="7" /><circle cx="445" cy="150" r="7" /><circle cx="348" cy="221" r="7" /><circle cx="479" cy="224" r="7" /><circle cx="336" cy="246" r="7" /><circle cx="420" cy="287" r="7" /><circle cx="300" cy="200" r="7" /><circle cx="526" cy="238" r="7" /></g>
                <g className="map-labels"><text x="233" y="120">NO</text><text x="337" y="145">SE</text><text x="426" y="145">FI</text><text x="313" y="246">DK</text><text x="480" y="214">EE</text><text x="500" y="247">LV</text><text x="504" y="278">LT</text><text x="102" y="238">IS</text></g>
                <g className="link-labels"><text x="372" y="126">SE–FI 1,180 MW</text><text x="376" y="227">SE–DK 820 MW</text><text x="273" y="188">SE–NO 1,420 MW</text><text x="548" y="212">LT–LV 640 MW</text><text x="214" y="274">IS–NO</text></g>
              </svg>
              <div className="map-legend"><span><i className="link-normal" />Interconnector</span><span><i className="link-limited" />Capacity limited</span><span><i className="link-outage" />Outage / unavailable</span></div>
            </div>
          </article>

          <article className="panel incidents-panel">
            <header className="panel-header"><div><p>SYSTEM STATUS</p><h2>Active incidents</h2></div><button className="text-button">View all</button></header>
            <div className="incident"><span className="severity moderate">S2</span><div><strong>Hydro unit maintenance</strong><small>SE3 · 280 MW unavailable</small></div><time>14h</time></div>
            <div className="incident"><span className="severity low">S1</span><div><strong>Interconnector capacity reduced</strong><small>DK1–DE · 420 MW</small></div><time>3h</time></div>
            <div className="incident"><span className="severity low">S1</span><div><strong>Wind forecast revision</strong><small>NO2 · −680 MW expected</small></div><time>1h</time></div>
          </article>
        </section>
      </main>
    </div>
  );
}
