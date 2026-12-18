function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function parseIsoWallParts(raw: string): {
  year: string;
  month: string;
  day: string;
  hour: string;
  minute: string;
  second: string;
} | null {
  const trimmed = raw.trim();
  const match =
    /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?)?$/.exec(
      trimmed,
    );
  if (!match) return null;
  return {
    year: match[1],
    month: match[2],
    day: match[3],
    hour: match[4] ?? "00",
    minute: match[5] ?? "00",
    second: match[6] ?? "00",
  };
}

export function formatIsoDateTime(
  input?: string | number | Date | null,
  opts?: {
    includeSeconds?: boolean;
    utcSuffix?: boolean;
    preserveOffsetWallTime?: boolean;
    fallback?: string;
  },
): string {
  const includeSeconds = opts?.includeSeconds ?? true;
  const utcSuffix = opts?.utcSuffix ?? false;
  const fallback = opts?.fallback ?? "—";

  if (input === null || input === undefined || input === "") return fallback;

  if (typeof input === "string" && opts?.preserveOffsetWallTime) {
    const parts = parseIsoWallParts(input);
    if (parts) {
      const timePart = includeSeconds
        ? `${parts.hour}:${parts.minute}:${parts.second}`
        : `${parts.hour}:${parts.minute}`;
      return `${parts.year}-${parts.month}-${parts.day} ${timePart}`;
    }
  }

  const ms =
    input instanceof Date
      ? input.getTime()
      : typeof input === "number"
        ? input
        : Date.parse(
            /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?$/.test(input.trim())
              ? `${input.trim()}Z`
              : input.trim(),
          );

  if (!Number.isFinite(ms)) {
    if (typeof input === "string") {
      const parts = parseIsoWallParts(input);
      if (parts) {
        const timePart = includeSeconds
          ? `${parts.hour}:${parts.minute}:${parts.second}`
          : `${parts.hour}:${parts.minute}`;
        return `${parts.year}-${parts.month}-${parts.day} ${timePart}${utcSuffix ? " UTC" : ""}`;
      }
    }
    return fallback;
  }

  const d = new Date(ms);
  const datePart = `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
  const timePart = includeSeconds
    ? `${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}:${pad2(d.getUTCSeconds())}`
    : `${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}`;
  return `${datePart} ${timePart}${utcSuffix ? " UTC" : ""}`;
}

export function formatIsoDate(
  input?: string | number | Date | null,
  fallback = "—",
): string {
  if (input === null || input === undefined || input === "") return fallback;
  if (typeof input === "string") {
    const trimmed = input.trim();
    const direct = /^(\d{4}-\d{2}-\d{2})/.exec(trimmed);
    if (direct) return direct[1];
  }
  const formatted = formatIsoDateTime(input, { includeSeconds: false, fallback });
  return formatted === fallback ? fallback : formatted.slice(0, 10);
}

export function formatIsoTime(
  input?: string | number | Date | null,
  opts?: {
    includeSeconds?: boolean;
    preserveOffsetWallTime?: boolean;
    fallback?: string;
  },
): string {
  const includeSeconds = opts?.includeSeconds ?? true;
  const fallback = opts?.fallback ?? "—";
  const formatted = formatIsoDateTime(input, {
    includeSeconds,
    preserveOffsetWallTime: opts?.preserveOffsetWallTime,
    fallback,
  });
  return formatted === fallback ? fallback : formatted.slice(11);
}

export function formatIsoMonth(yearMonth: string): string {
  const match = /^(\d{4})-(\d{2})/.exec(yearMonth.trim());
  if (match) return `${match[1]}-${match[2]}`;
  const date = formatIsoDate(yearMonth, "");
  return date ? date.slice(0, 7) : yearMonth;
}
