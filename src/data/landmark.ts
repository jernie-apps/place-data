/**
 * A place outside Thailand with a Thai name: from Wikidata (CC0), if it has an
 * article in the Thai and the English Wikipedia, or from our own list
 * `landmarkNames.json`.
 */
export interface Landmark {
  /** In English, or in the local language if Geoapify only finds that. */
  name: string;
  /** What Geoapify is asked for, if a shop comes first with the name alone. */
  ask?: string;
  /** In Thai. The first one is shown. */
  thai: string[];
  /** Whether it is a town, a part of one or a larger area. */
  isTown?: boolean;
  latitude: number;
  longitude: number;
}
