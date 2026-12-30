import {regionIdOf} from "./cityNames.js";
import {lineOf, parseLines} from "./lines.js";
import type {Lines} from "./lines.js";

/** `city` is also a district in Thailand. */
export type CityKind = "city" | "province" | "island" | "park";

/** A town, province, island or national park that can be a trip's region. */
export interface City {
  regionId: string;
  /** In English, or as it is written there with Latin letters. */
  name: string;
  nameTh: string | null;
  kind: CityKind;
  /** Whether there is a town of this name, also if it is a province too. */
  isTown: boolean;
  country: string;
  /** 0 to 1: how large or well known it is. */
  weight: number;
  latitude: number;
  longitude: number;
  latitudeDelta: number;
  longitudeDelta: number;
  /** The province it is in. */
  province: string | null;
  provinceTh: string | null;
}

/** All cities, the largest first, in memory as they are in the file. */
export interface CityList {
  /** The names of each, by `encodeSearchText`. */
  names: Lines;
  latitudes: Float64Array;
  longitudes: Float64Array;
  weights: Float64Array;
  /** 1 for a place with `isTown`. */
  towns: Uint8Array;
  countries: string[];
  /** The city of a line, for `decodeCity`. */
  line(index: number): string;
}

/**
 * @param {City} city A city.
 * @return {string} Its line in the second part of the file.
 */
export function encodeCity(city: City): string {
  return [
    city.latitude, city.longitude, city.weight, city.country,
    city.isTown ? 1 : 0, city.kind, city.latitudeDelta, city.longitudeDelta,
    city.name, city.nameTh ?? "", city.province ?? "", city.provinceTh ?? "",
  ].join("\t");
}

/**
 * @param {string} line A line that `encodeCity` made.
 * @return {City} The city.
 */
export function decodeCity(line: string): City {
  const [
    latitude, longitude, weight, country, isTown, kind, height, width,
    name, nameTh, province, provinceTh,
  ] = line.split("\t");
  return {
    regionId: regionIdOf(name, country), name, nameTh: nameTh || null,
    kind: kind as CityKind, isTown: isTown === "1", country,
    weight: Number(weight),
    latitude: Number(latitude), longitude: Number(longitude),
    latitudeDelta: Number(height), longitudeDelta: Number(width),
    province: province || null, provinceTh: provinceTh || null,
  };
}

/**
 * @param {Buffer} file The unzipped file: a line with the names of each city,
 *   an empty line, and a line with the rest, in the same order.
 * @return {CityList} The cities.
 */
export function parseCities(file: Buffer): CityList {
  const [names, shown] = parseLines(file);
  const count = shown.starts.length - 1;
  const list: CityList = {
    names, latitudes: new Float64Array(count),
    longitudes: new Float64Array(count), weights: new Float64Array(count),
    towns: new Uint8Array(count), countries: [],
    line: (index) => lineOf(shown.text, shown.starts, index).toString(),
  };
  for (let i = 0; i < count; i++) {
    const fields = list.line(i).split("\t", 5);
    list.latitudes[i] = Number(fields[0]);
    list.longitudes[i] = Number(fields[1]);
    list.weights[i] = Number(fields[2]);
    list.countries.push(fields[3]);
    list.towns[i] = Number(fields[4]);
  }
  return list;
}
