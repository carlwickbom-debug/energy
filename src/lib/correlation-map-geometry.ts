export interface ZoneMapSite {
  name: string;
  country: string;
  point: readonly [number, number];
}

export interface ZoneMapRegion {
  name: string;
  country: string;
  path: string;
}

type Pt = readonly [number, number];

function clipPolygonByHalfPlane(
  polygon: readonly Pt[],
  midX: number,
  midY: number,
  nx: number,
  ny: number,
): Pt[] {
  if (polygon.length === 0) return [];
  const inside = (p: Pt) => (p[0] - midX) * nx + (p[1] - midY) * ny <= 1e-6;
  const dist = (p: Pt) => (p[0] - midX) * nx + (p[1] - midY) * ny;

  const out: Pt[] = [];
  for (let i = 0; i < polygon.length; i += 1) {
    const a = polygon[i];
    const b = polygon[(i + 1) % polygon.length];
    const aIn = inside(a);
    const bIn = inside(b);

    if (aIn && bIn) {
      out.push(b);
    } else if (aIn && !bIn) {
      const da = dist(a);
      const db = dist(b);
      const t = Math.abs(da - db) < 1e-9 ? 0.5 : da / (da - db);
      out.push([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]);
    } else if (!aIn && bIn) {
      const da = dist(a);
      const db = dist(b);
      const t = Math.abs(da - db) < 1e-9 ? 0.5 : da / (da - db);
      out.push([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]);
      out.push(b);
    }
  }
  return out;
}

function polygonToSvgPath(poly: readonly Pt[]): string {
  if (poly.length < 3) return "";
  return (
    poly
      .map((p, idx) => `${idx === 0 ? "M" : "L"}${Math.round(p[0] * 10) / 10},${Math.round(p[1] * 10) / 10}`)
      .join(" ") + " Z"
  );
}

/**
 * Computes clipped Voronoi bidding-zone polygons per country so multi-zone countries
 * (Sweden SE1..SE4, Norway NO1..NO5, Denmark DK1..DK2) partition cleanly inside
 * their SVG country <clipPath>, while single-zone countries cover their full outline.
 */
export function buildCountryZoneRegions(
  sites: readonly ZoneMapSite[],
  width: number,
  height: number,
): ZoneMapRegion[] {
  const pad = 180;
  const baseBox: Pt[] = [
    [-pad, -pad],
    [width + pad, -pad],
    [width + pad, height + pad],
    [-pad, height + pad],
  ];

  const byCountry = new Map<string, ZoneMapSite[]>();
  for (const s of sites) {
    const list = byCountry.get(s.country);
    if (list) list.push(s);
    else byCountry.set(s.country, [s]);
  }

  const regions: ZoneMapRegion[] = [];
  for (const site of sites) {
    const siblings = byCountry.get(site.country) ?? [site];
    if (siblings.length <= 1) {
      regions.push({
        name: site.name,
        country: site.country,
        path: polygonToSvgPath(baseBox),
      });
      continue;
    }

    let poly: Pt[] = baseBox;
    for (const other of siblings) {
      if (other.name === site.name) continue;
      const midX = (site.point[0] + other.point[0]) / 2;
      const midY = (site.point[1] + other.point[1]) / 2;
      const nx = other.point[0] - site.point[0];
      const ny = other.point[1] - site.point[1];
      poly = clipPolygonByHalfPlane(poly, midX, midY, nx, ny);
    }

    regions.push({
      name: site.name,
      country: site.country,
      path: polygonToSvgPath(poly),
    });
  }

  return regions;
}

export function countryClipId(countryName: string): string {
  return `corr-country-clip-${countryName.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
}
