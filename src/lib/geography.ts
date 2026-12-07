export type Coordinate = [number, number];

function getPolygonBounds(polygon: Coordinate[] | Coordinate[][]) {
  const flatten = (value: unknown): Coordinate[] => {
    if (!Array.isArray(value)) return [];
    if (value.length === 2 && typeof value[0] === "number" && typeof value[1] === "number") return [value as Coordinate];
    return value.flatMap((item) => flatten(item));
  };

  const points = flatten(polygon);
  if (points.length === 0) return null;
  const longitudes = points.map(([longitude]) => longitude);
  const latitudes = points.map(([, latitude]) => latitude);
  return {
    minLongitude: Math.min(...longitudes),
    maxLongitude: Math.max(...longitudes),
    minLatitude: Math.min(...latitudes),
    maxLatitude: Math.max(...latitudes),
  };
}

export function isMainlandDenmarkPolygon(polygon: Coordinate[] | Coordinate[][]): boolean {
  const bounds = getPolygonBounds(polygon);
  if (!bounds) return false;
  return (
    bounds.minLongitude >= 8 &&
    bounds.maxLongitude <= 16 &&
    bounds.minLatitude >= 54.5 &&
    bounds.maxLatitude <= 58
  );
}

export function isMainlandNorwayPolygon(polygon: Coordinate[] | Coordinate[][]): boolean {
  const bounds = getPolygonBounds(polygon);
  if (!bounds) return false;
  return (
    bounds.minLongitude >= 4 &&
    bounds.maxLongitude <= 32 &&
    bounds.minLatitude >= 57.5 &&
    bounds.maxLatitude <= 71.5
  );
}

export function isGreatBritainPolygon(polygon: Coordinate[] | Coordinate[][]): boolean {
  const bounds = getPolygonBounds(polygon);
  if (!bounds) return false;
  return bounds.minLongitude >= -7.6;
}
