export type Coordinate = [number, number];

export function isMainlandDenmarkPolygon(polygon: Coordinate[] | Coordinate[][]): boolean {
  const flatten = (value: unknown): Coordinate[] => {
    if (!Array.isArray(value)) return [];
    if (value.length === 2 && typeof value[0] === "number" && typeof value[1] === "number") return [value as Coordinate];
    return value.flatMap((item) => flatten(item));
  };

  const points = flatten(polygon);
  if (points.length === 0) return false;
  const longitudes = points.map(([longitude]) => longitude);
  const latitudes = points.map(([, latitude]) => latitude);
  const minLongitude = Math.min(...longitudes);
  const maxLongitude = Math.max(...longitudes);
  const minLatitude = Math.min(...latitudes);
  const maxLatitude = Math.max(...latitudes);

  return minLongitude >= 8 && maxLongitude <= 16 && minLatitude >= 54.5 && maxLatitude <= 58;
}
