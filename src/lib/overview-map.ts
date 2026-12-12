export const BASE_MAP_WIDTH = 720;
export const BASE_MAP_HEIGHT = 600;
export const MIN_MAP_ZOOM = 1;
export const MAX_MAP_ZOOM = 2.2;

export interface MapViewBox {
  x: number;
  y: number;
  width: number;
  height: number;
  zoom: number;
}

export function clampMapZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return MIN_MAP_ZOOM;
  return Math.round(Math.min(MAX_MAP_ZOOM, Math.max(MIN_MAP_ZOOM, zoom)) * 100) / 100;
}

export function computeMapViewBox(
  zoom: number,
  focus?: readonly [number, number] | null,
  baseWidth = BASE_MAP_WIDTH,
  baseHeight = BASE_MAP_HEIGHT,
): MapViewBox {
  const safeZoom = clampMapZoom(zoom);
  const width = Math.round((baseWidth / safeZoom) * 100) / 100;
  const height = Math.round((baseHeight / safeZoom) * 100) / 100;

  if (safeZoom <= 1) {
    return { x: 0, y: 0, width: baseWidth, height: baseHeight, zoom: 1 };
  }

  const targetX = focus ? focus[0] : baseWidth / 2;
  const targetY = focus ? focus[1] : baseHeight / 2;
  const x = Math.round(Math.min(Math.max(0, targetX - width / 2), baseWidth - width) * 100) / 100;
  const y = Math.round(Math.min(Math.max(0, targetY - height / 2), baseHeight - height) * 100) / 100;

  return { x, y, width, height, zoom: safeZoom };
}

export function projectToStagePercent(
  point: readonly [number, number],
  viewBox: MapViewBox,
): { leftPct: number; topPct: number } {
  const leftPct = ((point[0] - viewBox.x) / Math.max(1, viewBox.width)) * 100;
  const topPct = ((point[1] - viewBox.y) / Math.max(1, viewBox.height)) * 100;
  return {
    leftPct: Math.round(leftPct * 10) / 10,
    topPct: Math.round(topPct * 10) / 10,
  };
}
