/**
 * What a place is. The apps have the word for each in both languages, so a new
 * one also needs a text there. An app that doesn't know a kind shows none.
 */
export const PLACE_KINDS = [
  "temple", "worship", "museum", "landmark", "viewpoint", "beach", "island",
  "waterfall", "nature", "park", "market", "mall", "station", "airport",
  "pier", "entertainment", "sports", "restaurant", "cafe", "bar", "hotel",
  "shop", "wellness", "area", "street", "hospital", "school", "other",
] as const;
export type PlaceKind = typeof PLACE_KINDS[number];

/** Kinds that people travel to. OpenStreetMap knows these best (R1). */
const LANDMARKS: ReadonlySet<string> = new Set<PlaceKind>([
  "temple", "worship", "museum", "landmark", "viewpoint", "beach", "island",
  "waterfall", "nature", "park", "market", "mall", "station", "airport",
  "pier",
]);

/**
 * @param {string} kind A place's kind.
 * @return {boolean} Whether it is a landmark and not a business.
 */
export function isLandmark(kind: string): boolean {
  return LANDMARKS.has(kind);
}
