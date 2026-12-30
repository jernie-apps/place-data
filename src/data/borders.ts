/** The outline of a country, a province or a district. */
export interface Shape {
  /** Polygons, each with its outer ring first and then its holes. */
  parts: [longitude: number, latitude: number][][][];
}

export interface Border extends Shape {
  th: string;
  en: string;
}

/** Any country, by its two letters. */
export interface Country extends Shape {
  code: string;
}

/** A province outside Thailand. Its city has the same name and position. */
export interface Province extends Shape {
  name: string;
  latitude: number;
  longitude: number;
}

export interface Borders {
  country: Border;
  provinces: Border[];
  districts: Border[];
}

/** West, east, south and north. */
type Box = [number, number, number, number];
const boxes = new WeakMap<Shape, Box>();

/**
 * @param {Shape} border An outline.
 * @return {Box} The box around it, counted once.
 */
function boxOf(border: Shape): Box {
  let box = boxes.get(border);
  if (!box) {
    box = [Infinity, -Infinity, Infinity, -Infinity];
    const outer = border.parts.flatMap(([ring]) => ring);
    for (const [longitude, latitude] of outer) {
      box[0] = Math.min(box[0], longitude);
      box[1] = Math.max(box[1], longitude);
      box[2] = Math.min(box[2], latitude);
      box[3] = Math.max(box[3], latitude);
    }
    boxes.set(border, box);
  }
  return box;
}

/**
 * @param {Shape} border An outline.
 * @param {number} latitude Degrees.
 * @param {number} longitude Degrees.
 * @return {boolean} Whether the position lies inside.
 */
function contains(
  border: Shape, latitude: number, longitude: number
): boolean {
  const [west, east, south, north] = boxOf(border);
  if (longitude < west || longitude > east ||
      latitude < south || latitude > north) return false;
  // Each crossing of a ring, also of a hole, changes inside to outside.
  let inside = false;
  for (const ring of border.parts.flat()) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [x, y] = ring[i];
      const [x2, y2] = ring[j];
      if (y > latitude !== y2 > latitude &&
          longitude < (x2 - x) * (latitude - y) / (y2 - y) + x) {
        inside = !inside;
      }
    }
  }
  return inside;
}

/**
 * @param {Shape[]} borders Outlines that don't overlap.
 * @param {number} latitude Degrees.
 * @param {number} longitude Degrees.
 * @return {Shape | null} The one that the position lies in.
 */
export function findBorder<T extends Shape>(
  borders: T[], latitude: number, longitude: number
): T | null {
  return borders.find((border) => contains(border, latitude, longitude)) ??
    null;
}

/**
 * @param {Shape[]} borders Outlines.
 * @param {number} latitude Degrees.
 * @param {number} longitude Degrees.
 * @param {number} most Kilometres.
 * @return {Shape | null} The one whose edge is the nearest, if any is within
 *   this distance.
 */
export function nearestBorder<T extends Shape>(
  borders: T[], latitude: number, longitude: number, most: number
): T | null {
  const height = most / 111.2;
  const narrow = Math.max(.01, Math.cos(latitude * Math.PI / 180));
  let nearest: T | null = null;
  let least = height;
  for (const border of borders) {
    const [west, east, south, north] = boxOf(border);
    if (longitude < west - height / narrow || latitude < south - height ||
        longitude > east + height / narrow || latitude > north + height) {
      continue;
    }
    for (const ring of border.parts.flat()) {
      for (let i = 1; i < ring.length; i++) {
        // The edge from here, with both axes of the same length.
        const x = (ring[i - 1][0] - longitude) * narrow;
        const y = ring[i - 1][1] - latitude;
        const dx = (ring[i][0] - longitude) * narrow - x;
        const dy = ring[i][1] - latitude - y;
        const part = Math.min(1, Math.max(0,
          -(x * dx + y * dy) / (dx * dx + dy * dy || 1)));
        const distance = Math.hypot(x + part * dx, y + part * dy);
        if (distance > least) continue;
        least = distance;
        nearest = border;
      }
    }
  }
  return nearest;
}

/**
 * @param {Borders} borders Thailand's borders.
 * @param {number} latitude Degrees.
 * @param {number} longitude Degrees.
 * @param {string} lang `th` for Thai names, anything else for English ones.
 * @return {string | null} Such as "Pathum Wan, Bangkok".
 */
export function areaName(
  borders: Borders, latitude: number, longitude: number, lang: string
): string | null {
  const names = [borders.districts, borders.provinces].flatMap((level) => {
    const border = findBorder(level, latitude, longitude);
    return border ? [lang === "th" ? border.th : border.en] : [];
  });
  return names.join(", ") || null;
}
