"use client";

import { useState } from "react";
import { Calendar } from "lucide-react";

export type ChartGranularity = "hourly" | "daily" | "monthly";

export interface AnalyticalFilterBarProps {
  areaLabel: string;
  areas: readonly string[];
  selectedArea: string;
  onAreaChange: (area: string) => void;
  range: string;
  onRangeChange: (range: string) => void;
  startDate: string;
  endDate: string;
  onStartDateChange: (date: string) => void;
  onEndDateChange: (date: string) => void;
  granularity: ChartGranularity;
  onGranularityChange: (granularity: ChartGranularity) => void;
}

const DEFAULT_END_DATE = "2026-12-02";

function shiftIsoDate(isoDate: string, deltaDays: number): string {
  const base = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(base.getTime())) return isoDate;
  base.setUTCDate(base.getUTCDate() + deltaDays);
  return base.toISOString().slice(0, 10);
}

export function useAnalyticalFilters(initialArea = "Nordic & Baltic") {
  const [area, setArea] = useState(initialArea);
  const [range, setRange] = useState("24H");
  const [startDate, setStartDate] = useState("2026-12-01");
  const [endDate, setEndDate] = useState(DEFAULT_END_DATE);
  const [granularity, setGranularity] = useState<ChartGranularity>("hourly");

  const handleRangeChange = (nextRange: string) => {
    setRange(nextRange);
    if (nextRange === "1H" || nextRange === "24H") {
      setStartDate(shiftIsoDate(endDate, -1));
      setGranularity("hourly");
    } else if (nextRange === "7D") {
      setStartDate(shiftIsoDate(endDate, -7));
      setGranularity("daily");
    } else if (nextRange === "30D") {
      setStartDate(shiftIsoDate(endDate, -30));
      setGranularity("daily");
    }
  };

  const handleStartDateChange = (nextStart: string) => {
    if (!nextStart) return;
    setStartDate(nextStart);
    if (nextStart > endDate) {
      setEndDate(nextStart);
    }
    setRange("Custom");
  };

  const handleEndDateChange = (nextEnd: string) => {
    if (!nextEnd) return;
    setEndDate(nextEnd);
    if (nextEnd < startDate) {
      setStartDate(nextEnd);
    }
    setRange("Custom");
  };

  return {
    area,
    setArea,
    range,
    handleRangeChange,
    startDate,
    endDate,
    handleStartDateChange,
    handleEndDateChange,
    granularity,
    setGranularity,
  };
}

export function getChartViewModel(
  granularity: ChartGranularity,
  startDate: string,
  endDate: string,
): {
  primaryPath: string;
  secondaryPath: string;
  ticks: string[];
  resolutionLabel: string;
} {
  if (granularity === "monthly") {
    const end = new Date(`${endDate}T00:00:00Z`);
    const ticks: string[] = [];
    for (let offset = 5; offset >= 0; offset -= 1) {
      const d = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() - offset, 1));
      ticks.push(
        d.toLocaleDateString("en-US", { month: "short", year: "2-digit", timeZone: "UTC" }),
      );
    }
    return {
      primaryPath:
        "M0 154 C90 144 150 112 240 120 S390 158 480 132 S640 72 800 58",
      secondaryPath:
        "M0 168 C110 156 180 138 260 144 S410 166 500 146 S660 104 800 94",
      ticks,
      resolutionLabel: `Monthly · ${startDate} to ${endDate}`,
    };
  }

  if (granularity === "daily") {
    const startMs = Date.parse(`${startDate}T00:00:00Z`);
    const endMs = Date.parse(`${endDate}T00:00:00Z`);
    const ticks: string[] = [];
    if (!Number.isNaN(startMs) && !Number.isNaN(endMs) && endMs >= startMs) {
      const spanDays = Math.round((endMs - startMs) / 86_400_000);
      const steps = spanDays === 0 ? 4 : Math.min(6, Math.max(2, spanDays));
      for (let i = 0; i <= steps; i += 1) {
        const d = new Date(startMs + ((endMs - startMs) * i) / steps);
        ticks.push(spanDays <= 1 ? d.toISOString().slice(5, 16).replace("T", " ") : d.toISOString().slice(5, 10));
      }
    } else {
      ticks.push(startDate.slice(5, 10), endDate.slice(5, 10));
    }
    return {
      primaryPath:
        "M0 148 C80 124 140 158 220 126 S360 88 450 108 S600 66 680 86 S750 70 800 62",
      secondaryPath:
        "M0 164 C95 148 170 168 250 146 S390 122 480 134 S630 102 720 112 S770 104 800 98",
      ticks,
      resolutionLabel: `Daily · ${startDate} to ${endDate}`,
    };
  }

  return {
    primaryPath:
      "M0 166 C70 150 120 172 180 142 S280 115 350 128 S450 80 520 96 S650 58 800 72",
    secondaryPath:
      "M0 176 C100 160 150 180 230 158 S360 148 430 156 S550 120 650 132 S740 112 800 118",
    ticks: ["00:00", "04:00", "08:00", "12:00", "16:00", "20:00", "24:00"],
    resolutionLabel: `Hourly · ${startDate} to ${endDate}`,
  };
}

const GRANULARITIES: ReadonlyArray<{ id: ChartGranularity; label: string }> = [
  { id: "hourly", label: "Hourly" },
  { id: "daily", label: "Daily" },
  { id: "monthly", label: "Monthly" },
];

export function AnalyticalFilterBar({
  areaLabel,
  areas,
  selectedArea,
  onAreaChange,
  range,
  onRangeChange,
  startDate,
  endDate,
  onStartDateChange,
  onEndDateChange,
  granularity,
  onGranularityChange,
}: AnalyticalFilterBarProps) {
  return (
    <div className="analytical-controls" role="region" aria-label="Dashboard filters">
      <label>
        {areaLabel}
        <select
          value={selectedArea}
          onChange={(event) => onAreaChange(event.target.value)}
          aria-label={areaLabel}
        >
          {areas.map((item) => (
            <option key={item}>{item}</option>
          ))}
        </select>
      </label>

      <div className="date-range-control" aria-label="Date range">
        <Calendar size={13} aria-hidden="true" />
        <input
          type="date"
          value={startDate}
          max={endDate}
          onChange={(event) => onStartDateChange(event.target.value)}
          aria-label="Start date"
        />
        <span>to</span>
        <input
          type="date"
          value={endDate}
          min={startDate}
          onChange={(event) => onEndDateChange(event.target.value)}
          aria-label="End date"
        />
      </div>

      <div className="range-control" role="group" aria-label="Time range">
        {["1H", "24H", "7D", "30D"].map((item) => (
          <button
            key={item}
            type="button"
            aria-pressed={range === item}
            onClick={() => onRangeChange(item)}
          >
            {item}
          </button>
        ))}
      </div>

      <div className="range-control" role="group" aria-label="Chart granularity">
        {GRANULARITIES.map((item) => (
          <button
            key={item.id}
            type="button"
            aria-pressed={granularity === item.id}
            onClick={() => onGranularityChange(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>
    </div>
  );
}
