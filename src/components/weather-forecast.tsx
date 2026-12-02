"use client";

import { useEffect, useState } from "react";
import { useOptionalAuth } from "@/components/auth-provider";
import {
  validateWeatherForecastEnvelope,
  type ValidatedWeatherPoint as WeatherPoint,
} from "@/lib/providers/envelope-validation";

export function WeatherForecast() {
  const auth = useOptionalAuth();
  const [localLocation, setLocalLocation] = useState<string | null>(null);
  const [points, setPoints] = useState<WeatherPoint[]>([]);
  const [status, setStatus] = useState("loading");
  const location = localLocation ?? auth?.preferences?.preferredLocation ?? "Stockholm";

  useEffect(() => {
    let active = true;
    fetch(`/api/weather/forecast?location=${location}`, { cache: "no-store" })
      .then(async (response) => {
        const body = await response.json();
        if (!active) return;
        const validated = validateWeatherForecastEnvelope(body);
        if (!response.ok || !validated) { setStatus("unavailable"); setPoints([]); return; }
        setPoints(validated);
        setStatus("live");
      })
      .catch(() => { if (active) { setStatus("unavailable"); setPoints([]); } });
    return () => { active = false; };
  }, [location]);

  const latestFor = (subcategory: string) => points.find((point) => point.subcategory === subcategory);
  const temperature = latestFor("temperature");
  const wind = latestFor("wind-speed");
  const radiation = latestFor("solar-radiation");
  const precipitation = latestFor("precipitation");
  const cloud = latestFor("cloud-cover");

  return (
    <main className="market-shell">
      <header className="market-header">
        <div><p>RENEWABLE WEATHER</p><h1>Weather & Renewable Forecasts</h1></div>
        <label>Location<select value={location} onChange={(event) => {
          const nextLocation = event.target.value;
          setStatus("loading");
          setPoints([]);
          setLocalLocation(nextLocation);
          if (auth?.user && auth.preferences) {
            void auth.savePreferences({ ...auth.preferences, preferredLocation: nextLocation });
          }
        }} aria-label="Forecast location"><option>Stockholm</option><option>Oslo</option><option>Copenhagen</option><option>Helsinki</option><option>Reykjavik</option><option>Tallinn</option><option>Riga</option><option>Vilnius</option></select></label>
      </header>

      {status === "loading" && <section className="market-state">Loading Open-Meteo forecast…</section>}
      {status === "unavailable" && <section className="market-state">Open-Meteo is unavailable. No stale weather forecast is being substituted.</section>}

      {status === "live" && (
        <>
          <section className="market-kpis">
            <article><span>Temperature</span><strong>{temperature ? `${temperature.value.toFixed(1)} ${temperature.unit}` : "—"}</strong></article>
            <article><span>Wind speed</span><strong>{wind ? `${wind.value.toFixed(1)} ${wind.unit}` : "—"}</strong></article>
            <article><span>Solar radiation</span><strong>{radiation ? `${radiation.value.toFixed(0)} ${radiation.unit}` : "—"}</strong></article>
            <article><span>Cloud cover</span><strong>{cloud ? `${cloud.value.toFixed(0)} ${cloud.unit}` : "—"}</strong></article>
          </section>
          <section className="price-panel">
            <header><div><p>HOURLY FORECAST · 72 HOURS</p><h2>{location} weather</h2></div><span className="live-price-badge">LIVE · OPEN-METEO</span></header>
            <div className="weather-summary"><div><span>Precipitation</span><strong>{precipitation ? `${precipitation.value.toFixed(1)} ${precipitation.unit}` : "—"}</strong></div><div><span>Forecast source</span><strong>Open-Meteo</strong></div></div>
          </section>
          <footer className="source-footer"><span>Source: <a href="https://open-meteo.com/en/docs" target="_blank" rel="noreferrer">Open-Meteo</a></span><span>CC BY 4.0 attribution required</span>{points[0] && <span>Updated: {new Date(points[0].retrievedAt).toLocaleString()}</span>}</footer>
        </>
      )}
    </main>
  );
}
