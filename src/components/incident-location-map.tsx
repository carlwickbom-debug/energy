"use client";

import { useMemo } from "react";
import { geoMercator, geoPath } from "d3-geo";
import { feature } from "topojson-client";
import worldTopology from "@/lib/nordic-topology.json";
import {
  isGreatBritainPolygon,
  isMainlandDenmarkPolygon,
  isMainlandNorwayPolygon,
} from "@/lib/geography";
import type { SystemIncident } from "@/lib/incidents";
import { getIncidentGeoAnchor, NORDIC_ZONE_GEO } from "@/lib/incidents-analytics";
import { CORRIDOR_METADATA } from "@/lib/interconnectors";

function round2(n: number) {
  return Math.round(n * 100) / 100;
}

export interface IncidentLocationMapProps {
  incidents: SystemIncident[];
  selectedIncident: SystemIncident | null;
  onSelectIncident?: (id: string) => void;
  title?: string;
}

const ZONE_LABEL_COORDS = Object.values(NORDIC_ZONE_GEO).filter((z) =>
  ["NO1", "NO2", "NO3", "NO4", "NO5", "SE1", "SE2", "SE3", "SE4", "FI", "DK1", "DK2", "EE", "LV", "LT"].includes(
    z.code,
  ),
);

export function IncidentLocationMap({
  incidents,
  selectedIncident,
  onSelectIncident,
  title = "Incident geographic locator",
}: IncidentLocationMapProps) {
  const geoModel = useMemo(() => {
    const names = [
      "Norway",
      "Sweden",
      "Finland",
      "Denmark",
      "Estonia",
      "Latvia",
      "Lithuania",
      "United Kingdom",
      "Germany",
      "Poland",
    ];
    const collection = feature(
      worldTopology as never,
      (worldTopology as unknown as { objects: { countries: never } }).objects.countries,
    ) as unknown as {
      features: Array<{ properties: { name: string }; type: "Feature"; geometry: never }>;
    };

    const selectedCountries = collection.features
      .filter((country) => names.includes(country.properties.name))
      .map((country) => {
        const geometry = country.geometry as unknown as { type: string; coordinates: unknown[] };
        if (geometry.type !== "MultiPolygon") return country;

        if (country.properties.name === "Denmark") {
          return {
            ...country,
            geometry: {
              type: "MultiPolygon",
              coordinates: geometry.coordinates.filter((polygon) => isMainlandDenmarkPolygon(polygon as never)),
            },
          };
        }
        if (country.properties.name === "Norway") {
          return {
            ...country,
            geometry: {
              type: "MultiPolygon",
              coordinates: geometry.coordinates.filter((polygon) => isMainlandNorwayPolygon(polygon as never)),
            },
          };
        }
        if (country.properties.name === "United Kingdom") {
          return {
            ...country,
            geometry: {
              type: "MultiPolygon",
              coordinates: geometry.coordinates.filter((polygon) => isGreatBritainPolygon(polygon as never)),
            },
          };
        }
        return country;
      });

    const fitBoundsFeature = {
      type: "Feature",
      geometry: {
        type: "MultiPoint",
        coordinates: [
          [-6.5, 50.0],
          [31.6, 71.2],
        ],
      },
    };
    const projection = geoMercator().fitExtent([[36, 18], [564, 594]], fitBoundsFeature as never);
    const path = geoPath(projection).digits(2);

    const countryPaths = selectedCountries.map((country) => ({
      name: country.properties.name,
      path: path(country as never) ?? "",
    }));

    const zoneLabels = ZONE_LABEL_COORDS.map((zone) => {
      const pt = projection([zone.lon, zone.lat]) as [number, number];
      return {
        code: zone.code,
        x: round2(pt[0]),
        y: round2(pt[1]),
      };
    });

    const corridors = CORRIDOR_METADATA.map((meta) => {
      const start = projection(meta.start) as [number, number];
      const end = projection(meta.end) as [number, number];
      const ctrlX = round2((start[0] + end[0]) / 2 + meta.bendX);
      const ctrlY = round2((start[1] + end[1]) / 2 + meta.bendY);
      return {
        id: meta.id,
        d: `M${round2(start[0])} ${round2(start[1])} Q${ctrlX} ${ctrlY} ${round2(end[0])} ${round2(end[1])}`,
      };
    });

    return { projection, countryPaths, zoneLabels, corridors };
  }, []);

  const markers = useMemo(() => {
    const slotCounts = new Map<string, number>();
    return incidents.map((incident) => {
      const anchor = getIncidentGeoAnchor(incident);
      const pt = geoModel.projection([anchor.lon, anchor.lat]) as [number, number];
      const slotKey = `${Math.round(pt[0] / 8)}-${Math.round(pt[1] / 8)}`;
      const countAtSlot = slotCounts.get(slotKey) ?? 0;
      slotCounts.set(slotKey, countAtSlot + 1);

      const angle = (countAtSlot * 137.5 * Math.PI) / 180;
      const radius = countAtSlot === 0 ? 0 : Math.min(20, 10 + Math.floor(countAtSlot / 4) * 6);
      const x = round2(Math.max(24, Math.min(576, pt[0] + Math.cos(angle) * radius)));
      const y = round2(Math.max(24, Math.min(596, pt[1] + Math.sin(angle) * radius)));

      return {
        incident,
        anchor,
        x,
        y,
        leftPct: round2((x / 600) * 100),
        topPct: round2((y / 620) * 100),
      };
    });
  }, [geoModel.projection, incidents]);

  const affectedCorridorIds = useMemo(() => {
    const set = new Set<string>();
    for (const inc of incidents) {
      if (inc.corridorId) set.add(inc.corridorId);
    }
    return set;
  }, [incidents]);

  const selectedMarker = useMemo(
    () => markers.find((m) => m.incident.id === selectedIncident?.id) ?? null,
    [markers, selectedIncident],
  );

  const selectedCorridorId = selectedIncident?.corridorId ?? null;

  return (
    <div className="inc-map-card">
      <div className="inc-map-head">
        <div>
          <p>SPATIAL FOOTPRINT</p>
          <h3>{title}</h3>
        </div>
        {selectedMarker && (
          <span className="inc-map-coords tabular-nums">
            {selectedMarker.anchor.zoneCode} · {selectedMarker.anchor.lat.toFixed(1)}°N,{" "}
            {selectedMarker.anchor.lon.toFixed(1)}°E
          </span>
        )}
      </div>

      <div className="inc-map-stage" role="region" aria-label="Nordic and Baltic incident map">
        <svg viewBox="0 0 600 620" className="inc-map-svg" aria-hidden="true">
          <defs>
            <pattern id="incSeaGrid" width="32" height="32" patternUnits="userSpaceOnUse">
              <path d="M32 0H0V32" fill="none" stroke="rgba(116, 152, 184, 0.08)" strokeWidth="0.7" />
            </pattern>
          </defs>
          <rect x="0" y="0" width="600" height="620" fill="url(#incSeaGrid)" />

          <g>
            {geoModel.countryPaths.map((country) => (
              <path
                key={country.name}
                d={country.path}
                fill="#142331"
                stroke="#273c4f"
                strokeWidth="1.15"
              />
            ))}
          </g>

          <g>
            {geoModel.corridors.map((corridor) => {
              const isSelectedCorridor = selectedCorridorId === corridor.id;
              const isAffectedCorridor = affectedCorridorIds.has(corridor.id);
              return (
                <path
                  key={corridor.id}
                  d={corridor.d}
                  fill="none"
                  stroke={
                    isSelectedCorridor
                      ? "#f87171"
                      : isAffectedCorridor
                        ? "rgba(241, 184, 102, 0.7)"
                        : "rgba(99, 170, 244, 0.2)"
                  }
                  strokeWidth={isSelectedCorridor ? 3.4 : isAffectedCorridor ? 2.1 : 1.1}
                  strokeDasharray={isSelectedCorridor || isAffectedCorridor ? undefined : "4 4"}
                  strokeLinecap="round"
                />
              );
            })}
          </g>

          <g>
            {geoModel.zoneLabels.map((zone) => (
              <text
                key={zone.code}
                x={zone.x}
                y={zone.y}
                textAnchor="middle"
                fill="#60768a"
                fontSize="10.5"
                fontWeight="700"
                letterSpacing="0.06em"
              >
                {zone.code}
              </text>
            ))}
          </g>

          {selectedMarker && (
            <g>
              <circle
                cx={selectedMarker.x}
                cy={selectedMarker.y}
                r="22"
                fill="rgba(248, 113, 113, 0.14)"
                stroke="rgba(248, 113, 113, 0.65)"
                strokeWidth="1.4"
              />
              <circle
                cx={selectedMarker.x}
                cy={selectedMarker.y}
                r="13"
                fill="none"
                stroke="#fca5a5"
                strokeWidth="1.2"
                strokeDasharray="3 3"
              />
            </g>
          )}
        </svg>

        {markers.map(({ incident, anchor, leftPct, topPct }) => {
          const isSelected = selectedIncident?.id === incident.id;
          const isProd = incident.category !== "Transmission Notice";
          return (
            <button
              key={incident.id}
              type="button"
              onClick={() => onSelectIncident?.(incident.id)}
              aria-pressed={isSelected}
              aria-label={`Locate ${incident.unitName ?? incident.affectedAsset} in ${anchor.zoneCode} (${incident.impactMw} MW)`}
              className={`inc-map-pin sev-${incident.level} ${isProd ? "kind-prod" : "kind-dist"}${
                isSelected ? " selected" : ""
              }`}
              style={{ left: `${leftPct}%`, top: `${topPct}%` }}
            >
              <span className="inc-pin-dot" />
              {isSelected && (
                <span className="inc-pin-callout tabular-nums">
                  {anchor.zoneCode} · {incident.impactMw.toLocaleString("en-US")} MW
                </span>
              )}
            </button>
          );
        })}
      </div>

      <div className="inc-map-legend">
        <span>
          <i className="dot-high" /> S3 Critical (≥700 MW)
        </span>
        <span>
          <i className="dot-mod" /> S2 Moderate (250–699 MW)
        </span>
        <span>
          <i className="dot-low" /> S1 Advisory
        </span>
        <span>
          <i className="line-corridor" /> Restricted corridor
        </span>
      </div>
    </div>
  );
}
