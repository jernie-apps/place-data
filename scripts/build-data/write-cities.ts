/**
 * Writes `cities.zst`: every town, province, island and Thai national park that
 * can be a trip's region. Also `countries.zst` and `provinces/`, the borders
 * that name a position. Called by write-data.ts.
 *
 * What is one place for a person is one line here: the province Chiang Mai,
 * its main town and the district around it are all "Chiang Mai".
 */
import {readFileSync} from "node:fs";
import {mkdir, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {findBorder, nearestBorder} from "../../lib/data/borders.js";
import type {Borders, Country, Province, Shape} from "../../lib/data/borders.js";
import {encodeCity} from "../../lib/data/cityData.js";
import type {City, CityKind} from "../../lib/data/cityData.js";
import {bareName, districtName, regionIdOf} from "../../lib/data/cityNames.js";
import {NAME_SEPARATOR, encodeSearchText} from "../../lib/data/format.js";
import {hasThai, normalize} from "../../lib/data/normalize.js";
import {forEach} from "../for-each.ts";
import {compress, lines} from "./files.ts";

/** South, north, west, east. Across the date line, the east is beyond 180. */
type Box = [number, number, number, number];

interface CityRow {
  id: string; type: "province" | "town" | "district"; country: string; region: string | null;
  name: string; th: string | null; others: string[]; population: number | null;
  prominence: number | null; lat: number; lon: number; capitals: string[]; box: (number | null)[];
}
interface IslandRow {
  id: string; en: string | null; name: string; th: string | null; others: string[];
  km2: number; box: Box;
}
interface OsmRow {
  id: string; name: string; others: string[]; th: string | null; en: string | null; tags: Record<string, string>;
  known: boolean; lat: number; lon: number;
}

/** A place while the list is made. */
interface Entry extends City {
  id: string;
  names: Set<string>;
  box: Box | null;
  /** Whether it is an island that is also a town or district, such as Ko Chang in Trat. */
  isIsland: boolean;
  /** The code of its province, such as `TH-50`, or its own if it is one. */
  region: string | null;
}

/** The smallest region of a trip, in degrees (R3). */
const LEAST_SIZE = 1;
/** Outside Thailand, a city of the same name isn't made as large as this. */
const LARGE_PROVINCE = 4;
/** Two places of the same name this near are one. */
const SAME_PLACE_KM = 50;
/** The same for two islands: every coast has a Ko Klang. */
const SAME_ISLAND_KM = 12;
/** And for two places in Thailand whose names are different in Thai. */
const SAME_POINT_KM = 1;
/** The outlines of islands are this exact. */
const SHORE_KM = .3;
/** An entry of spellings.json has to be this near to its place. */
const SPELLING_KM = 60;
/** How far apart places are at least. One that isn't is moved by up to two of these. */
const STEP = .002;

const SPELLINGS = JSON.parse(readFileSync(
  join(import.meta.dirname, "../../src/data/spellings.json"), "utf8"
)) as Record<string, {at: [number, number]; name?: string; names: string[]}>;

type Position = {latitude: number; longitude: number};
const positionOf = ({at: [latitude, longitude]}: {at: [number, number]}) => ({latitude, longitude});
function kilometres(a: Position, b: Position): number {
  const degrees = Math.abs(a.longitude - b.longitude);
  const east = Math.min(degrees, 360 - degrees) * Math.cos(a.latitude * Math.PI / 180);
  return Math.hypot(a.latitude - b.latitude, east) * 111.2;
}
/** The longitude, counted on beyond 180 if the box is. */
const inTermsOf = (box: Box, longitude: number) =>
  box[3] > 180 && longitude < box[3] - 360 + 90 ? longitude + 360 : longitude;
const isIn = (box: Box, at: Position) => at.latitude >= box[0] && at.latitude <= box[1] &&
  inTermsOf(box, at.longitude) >= box[2] && inTermsOf(box, at.longitude) <= box[3];
function join2(a: Box | null, b: Box | null): Box | null {
  if (!a || !b) return a ?? b;
  const [first, second] = a[3] > 180 ? [a, b] : [b, a];
  const [west, east] = [inTermsOf(first, second[2]), inTermsOf(first, second[3])];
  return [Math.min(a[0], b[0]), Math.max(a[1], b[1]),
    Math.min(first[2], west), Math.max(first[3], east)];
}
function middleOf([south, north, west, east]: Box): Position {
  const longitude = (west + east) / 2;
  return {latitude: (south + north) / 2, longitude: longitude > 180 ? longitude - 360 : longitude};
}
/** The position nearest to the middle that is right, or else the middle. */
function insideOf(box: Box, isRight: (at: Position) => boolean): Position {
  const middle = middleOf(box);
  if (isRight(middle)) return middle;
  const [south, north, west, east] = box;
  const steps = Array.from({length: 25}, (_, i) => (i + .5) / 25);
  return steps.flatMap((y) => steps.map((x) => middleOf([
    south + y * (north - south), south + y * (north - south),
    west + x * (east - west), west + x * (east - west),
  ]))).sort((a, b) => kilometres(a, middle) - kilometres(b, middle)).find(isRight) ?? middle;
}
function boxAround({parts}: Shape): Box {
  const ring = parts.flatMap(([outer]) => outer);
  const [longitudes, latitudes] = [ring.map(([lon]) => lon), ring.map(([, lat]) => lat)];
  const least = (list: number[]) => list.reduce((a, b) => Math.min(a, b));
  const most = (list: number[]) => list.reduce((a, b) => Math.max(a, b));
  return [least(latitudes), most(latitudes), least(longitudes), most(longitudes)];
}
const sizeOf = (box: Box) => Math.max(box[1] - box[0], box[3] - box[2]);

/** Every way in which people write a name. */
function spellingsOf(names: (string | null)[]): Set<string> {
  const all = new Set<string>();
  const add = (name: string) => {
    const text = normalize(name);
    if (text) all.add(text);
  };
  for (const name of names) {
    if (!name) continue;
    for (const form of new Set([name, bareName(name)])) {
      add(form);
      const [, english] = /^(?:Koh?|Mu Ko) (.+)$/i.exec(form) ?? [];
      const [, thai] = /^(?:หมู่เกาะ|เกาะ)(.+)$/.exec(form) ?? [];
      const [, island] = /^(.+) (?:Islands?|City)$/i.exec(form) ?? [];
      if (english) [english, `Ko ${english}`, `Koh ${english}`].forEach(add);
      if (thai) [thai, `เกาะ${thai}`].forEach(add);
      if (island) add(island);
      const [, muang] = /^(?:Mueang|Muang) (.+)$/i.exec(form) ?? [];
      if (muang) add(`Muang ${muang}`);
    }
  }
  return all;
}

/** Puts `other` into `entry`, which stays where it is. */
function merge(entry: Entry, other: Entry): void {
  other.names.forEach((name) => entry.names.add(name));
  entry.weight = Math.max(entry.weight, other.weight);
  entry.isTown ||= other.isTown;
  if (other.kind === "island" && !entry.isIsland) {
    // It is better known than an island of the same name without a town.
    entry.weight = Math.min(1, entry.weight + .1);
    entry.isIsland = true;
  }
  entry.nameTh ??= other.nameTh;
  const isLarge = entry.country !== "TH" && other.box &&
    sizeOf(join2(entry.box, other.box) as Box) > LARGE_PROVINCE;
  // New York the city, and not the state, is what people mean.
  if (isLarge) {
    if (entry.kind === "province") entry.kind = other.kind;
    if (entry.box && sizeOf(other.box as Box) < sizeOf(entry.box)) entry.box = other.box;
  } else {
    entry.box = join2(entry.box, other.box);
    if (other.kind === "province") entry.kind = "province";
  }
}

/** Finds entries by their id and by where they are. */
class Entries {
  readonly all = new Set<Entry>();
  private readonly byId = new Map<string, Entry[]>();
  private readonly byPlace = new Map<string, Entry[]>();

  private static cell(at: Position, y = 0, x = 0): string {
    return `${Math.floor(at.latitude) + y}_${(Math.floor(at.longitude) + x + 540) % 360 - 180}`;
  }

  same(entry: Entry): Entry | undefined {
    return this.byId.get(entry.regionId)?.find((other) => {
      // Tianjin has a district Hebei, which isn't the province Hebei around it.
      if (entry.region && other.region && entry.region !== other.region) return false;
      const distance = kilometres(entry, other);
      // Ayutthaya has two districts Bang Sai: บางซ้าย and บางไทร.
      const isNamesake = entry.country === "TH" && entry.nameTh && other.nameTh &&
        normalize(entry.nameTh) !== normalize(other.nameTh);
      if (isNamesake) return distance <= SAME_POINT_KM;
      if (entry.kind === "island") return distance <= SAME_ISLAND_KM;
      return distance <= SAME_PLACE_KM || (other.box && isIn(other.box, entry)) ||
        (entry.box && isIn(entry.box, other));
    });
  }

  /** All within a degree or in the box. */
  near(at: Position, box: Box | null = null): Entry[] {
    const [south, north, west, east] = box ??
      [at.latitude - 1, at.latitude + 1, at.longitude - 1, at.longitude + 1];
    const found: Entry[] = [];
    for (let y = Math.floor(south); y <= Math.floor(north); y++) {
      for (let x = Math.floor(west); x <= Math.floor(east); x++) {
        found.push(...this.byPlace.get(`${y}_${(x + 540) % 360 - 180}`) ?? []);
      }
    }
    return box ? found.filter((entry) => isIn(box, entry)) : found;
  }

  add(entry: Entry): Entry {
    this.all.add(entry);
    for (const [map, key] of [[this.byId, entry.regionId], [this.byPlace, Entries.cell(entry)]] as const) {
      const others = map.get(key);
      if (others) others.push(entry); else map.set(key, [entry]);
    }
    return entry;
  }

  /** Takes an entry out of the list. */
  remove(entry: Entry): void {
    this.all.delete(entry);
    for (const list of [this.byId.get(entry.regionId), this.byPlace.get(Entries.cell(entry))]) {
      list?.splice(list.indexOf(entry), 1);
    }
  }

  addOrMerge(entry: Entry): Entry {
    const same = this.same(entry);
    if (!same) return this.add(entry);
    merge(same, entry);
    return same;
  }
}

/** The land of the countries in pieces, to find an island's own outline. */
class Outlines {
  private readonly byPlace = new Map<string, {shape: Shape; box: Box}[]>();

  constructor(countries: Country[]) {
    for (const part of countries.flatMap(({parts}) => parts)) {
      const shape = {parts: [part]};
      const box = boxAround(shape);
      const key = Outlines.cell(middleOf(box));
      const others = this.byPlace.get(key);
      if (others) others.push({shape, box}); else this.byPlace.set(key, [{shape, box}]);
    }
  }

  private static cell(at: Position): string {
    return `${Math.floor(at.latitude)}_${Math.floor(at.longitude)}`;
  }

  /** Those that don't reach out of the box by more than about a kilometre. */
  within([south, north, west, east]: Box): Shape[] {
    const found: Shape[] = [];
    for (let y = Math.floor(south); y <= Math.floor(north); y++) {
      for (let x = Math.floor(west); x <= Math.floor(east); x++) {
        for (const {shape, box} of this.byPlace.get(`${y}_${x > 179 ? x - 360 : x}`) ?? []) {
          const [low, high] = [inTermsOf([south, north, west, east], box[2]),
            inTermsOf([south, north, west, east], box[3])];
          if (box[0] > south - .01 && box[1] < north + .01 && low > west - .01 && high < east + .01) {
            found.push(shape);
          }
        }
      }
    }
    return found;
  }
}

function entryOf(
  row: {id: string; name: string; th: string | null; others: string[]; country: string},
  {latitude, longitude}: Position, kind: CityKind, weight: number, box: (number | null)[] | null
): Entry {
  const bare = bareName(row.name);
  // Pattaya City is Pattaya. Elsewhere "City" is often a part of the name.
  const name = row.country === "TH" ? bare.replace(/ City$/, "") : bare;
  return {
    id: row.id, regionId: regionIdOf(name, row.country), name,
    nameTh: row.th && bareName(row.th), kind, isTown: kind === "city", country: row.country, weight,
    latitude, longitude, latitudeDelta: LEAST_SIZE, longitudeDelta: LEAST_SIZE,
    province: null, provinceTh: null, region: null, isIsland: kind === "island",
    names: kind === "park" ? new Set([row.name, bare, row.th ?? "", bareName(row.th ?? "")]
      .map(normalize).filter(Boolean)) : spellingsOf([row.name, row.th, ...row.others]),
    box: box && box.every((side) => side !== null) ? box as Box : null,
  };
}

const byWeight = (a: Entry, b: Entry) => b.weight - a.weight;

async function readCities(work: string, borders: Borders, countries: Country[]) {
  const rows: CityRow[] = [];
  for await (const row of lines<CityRow>(join(work, "cities.jsonl"))) rows.push(row);
  const entries = new Entries();
  const byRow = new Map<string, Entry>();
  const at = (row: CityRow) => ({latitude: row.lat, longitude: row.lon});
  const inBangkok = (row: CityRow) => row.country === "TH" && row.region === "TH-10";

  // 1. Towns, the largest first, so that the others are merged into them.
  const towns = rows.filter((row) => row.type === "town").sort((a, b) =>
    (b.prominence ?? 0) - (a.prominence ?? 0) || (a.id < b.id ? -1 : 1));
  const largest = new Map<string, Entry>();
  for (const row of towns) {
    if (inBangkok(row) && row.name !== "Bangkok") continue;
    const entry = entryOf(row, at(row), "city", (row.prominence ?? 0) / 100, row.box);
    entry.region = row.region;
    const given = SPELLINGS[entry.regionId];
    if (given?.name && kilometres(entry, positionOf(given)) <= SAME_ISLAND_KM) {
      entry.name = given.name;
      entry.nameTh = null;
      entry.regionId = regionIdOf(given.name, row.country);
      entry.names = spellingsOf([given.name]);
    }
    const added = entries.addOrMerge(entry);
    byRow.set(row.id, added);
    if (row.region && !largest.has(row.region)) largest.set(row.region, added);
  }

  // 2. Provinces lie in their main town: in the mountains nobody would know them.
  const provinces = new Map<string, {en: string; th: string | null}>();
  for (const row of rows.filter(({type}) => type === "province")) {
    const capital = row.capitals.map((id) => byRow.get(id)).find(Boolean) ??
      // The capital of Quang Ninh is a part of Ha Long, which isn't in the list.
      [...byRow.values()].find((other) => row.capitals.length > 0 && other.region === row.region &&
        kilometres(other, at(row)) < .1) ??
      largest.get(row.region ?? "");
    const weight = row.population ? .4 + .05 * Math.log10(1 + row.population) :
      Math.max(.5, (capital?.weight ?? 0) - .1);
    const entry = entryOf(row, at(row), "province", weight, row.box);
    entry.region = row.region;
    const given = SPELLINGS[entry.regionId];
    if (given?.name && kilometres(at(row), positionOf(given)) <= SPELLING_KM) {
      entry.name = given.name;
      entry.regionId = regionIdOf(given.name, row.country);
    }
    provinces.set(row.region ?? row.country, {en: entry.name, th: entry.nameTh});
    // Hanoi's province is written Hà Nội.
    const same = entries.same(entry) ??
      (capital && normalize(capital.name) === normalize(entry.name) ? capital : undefined);
    if (same) {
      merge(same, entry);
      byRow.set(row.id, same);
    } else {
      const town = capital && (!entry.box || isIn(entry.box, capital)) ? capital :
        largest.get(row.region ?? "");
      if (town) {
        entry.latitude = town.latitude;
        entry.longitude = town.longitude;
        const {latitude, longitude} = town;
        entry.box &&= join2(entry.box, [latitude, latitude, longitude, longitude]);
      }
      byRow.set(row.id, entries.add(entry));
    }
  }

  // Thailand's own borders say how large a province is, with its sea.
  for (const border of borders.provinces) {
    const box = boxAround(border);
    const entry = [...entries.all].find(({regionId, kind}) =>
      kind === "province" && regionId === regionIdOf(border.en, "TH"));
    if (!entry) throw new Error(`There is no province ${border.en}.`);
    entry.box = join2(entry.box, box);
  }

  // 3. Districts. Those of Thailand are from OpenStreetMap's own borders, which
  //    also name a tapped position.
  //    They reach into the sea, but the position has to be on land.
  const land = countries.filter(({code}) => code === "TH");
  for (const border of borders.districts) {
    const box = boxAround(border);
    const inside = insideOf(box, ({latitude, longitude}) =>
      findBorder([border], latitude, longitude) !== null &&
      findBorder(land, latitude, longitude) !== null);
    const province = findBorder(borders.provinces, inside.latitude, inside.longitude);
    if (province?.en === "Bangkok") continue;
    const name = districtName(border.en, province?.en ?? null);
    const thai = name === border.en ? border.th : province?.th ?? border.th;
    const entry = entryOf({
      id: `district ${border.en}`, name, th: thai, others: [border.en, border.th], country: "TH",
    }, inside, "city", .3, box);
    entry.region = [...provinces].find(([code, {en}]) =>
      code.startsWith("TH-") && en === province?.en)?.[0] ?? null;
    // The town Hatyai is the district Hat Yai: they have one name in Thai. The
    // name of the district stays, because that is what a position gives.
    const same = entries.same(entry);
    const twins = entries.near(inside, box).filter((other) => other !== same &&
      other.country === "TH" && other.isTown && other.kind === "city" && other.nameTh &&
      normalize(other.nameTh) === normalize(entry.nameTh ?? "")).sort(byWeight);
    for (const twin of twins) {
      entries.remove(twin);
      if (!same && twin === twins[0]) {
        entry.latitude = twin.latitude;
        entry.longitude = twin.longitude;
      }
      merge(entry, twin);
    }
    entries.addOrMerge(entry);
  }
  for (const row of rows.filter(({type, country}) => type === "district" && country !== "TH")) {
    const entry = entryOf(row, at(row), "city", .3, row.box);
    entry.region = row.region;
    entries.addOrMerge(entry);
  }

  // 4. Islands, by their area. "Phu Quoc Island" is the district Phu Quoc on it,
  //    and "Ko Phuket" is Phuket.
  const addIsland = (entry: Entry, on: Entry[]) => {
    const alone = normalize(entry.name.replace(/^Koh? | Island$/gi, ""));
    const bare = on.find((other) =>
      other.country === entry.country && normalize(other.name) === alone);
    if (bare) merge(bare, entry); else entries.addOrMerge(entry);
  };
  // Thailand's own border is more exact than the one among the countries.
  const inThailand = ({latitude, longitude}: Position) =>
    findBorder([borders.country], latitude, longitude) !== null;
  const outlines = new Outlines(countries);
  const islands: IslandRow[] = [];
  for await (const row of lines<IslandRow>(join(work, "islands.jsonl"))) islands.push(row);
  for (const row of islands.sort((a, b) => b.km2 - a.km2 || (a.id < b.id ? -1 : 1))) {
    const own = outlines.within(row.box);
    const middle = own.length === 0 ? middleOf(row.box) : insideOf(row.box,
      ({latitude, longitude}) => findBorder(own, latitude, longitude) !== null);
    const on = row.box[3] - row.box[2] > 20 ? [] : entries.near(middle, row.box).sort(byWeight);
    const country = (inThailand(middle) ? "TH" : null) ??
      findBorder(countries, middle.latitude, middle.longitude)?.code ??
      on[0]?.country ??
      entries.near(middle).sort((a, b) => kilometres(a, middle) - kilometres(b, middle))[0]?.country;
    if (!country) continue;
    const weight = Math.min(.8, .3 + .1 * Math.log10(1 + row.km2)) + (row.th ? .1 : 0);
    // The box around Ko Yao Yai also has a part of Ko Yao Noi.
    const main = on.find((entry) => entry.kind === "city" && entry.country === country &&
      (own.length === 0 || findBorder(own, entry.latitude, entry.longitude) ||
        nearestBorder(own, entry.latitude, entry.longitude, SHORE_KM)));
    const entry = entryOf({
      id: row.id, name: row.en ?? row.name, th: row.th, others: [row.name, ...row.others], country,
    }, main ?? middle, "island", weight, row.box);
    entry.region = main?.region ?? null;
    addIsland(entry, on);
  }

  // 5. Thailand's national parks, such as Khao Yai, and the islands that Overture
  //    doesn't have, such as Ko Lipe. The extract also has some of Laos.
  for await (const row of lines<OsmRow>(join(work, "osm.jsonl"))) {
    const name = row.en ?? (/^[\u0020-\u024f]+$/.test(row.name) ? row.name : null);
    if (!name || !inThailand({latitude: row.lat, longitude: row.lon})) continue;
    const isPark = row.tags.boundary === "national_park" && row.known;
    if (!isPark && !/^(island|islet|archipelago)$/.test(row.tags.place ?? "")) continue;
    const entry = entryOf({
      id: `${row.id} ${name}`, name, th: row.th ?? (hasThai(row.name) ? row.name : null), country: "TH",
      // Ko Kham Yai also has the name of the district that it is in.
      others: row.others.filter((other) => !/^(อำเภอ|ตำบล|เทศบาล)/.test(other)),
    }, {latitude: row.lat, longitude: row.lon}, isPark ? "park" : "island",
    isPark ? .5 : (row.known ? .4 : .3) - (row.tags.place === "islet" ? .1 : 0), null);
    addIsland(entry, isPark ? [] : entries.near(entry).filter((other) =>
      kilometres(other, entry) <= SAME_ISLAND_KM));
  }
  return {entries: [...entries.all], provinces, byRow};
}

function addSpellings(entries: Entry[]): void {
  for (const [key, spelling] of Object.entries(SPELLINGS)) {
    const {name, names} = spelling;
    const regionId = name ? regionIdOf(name, key.slice(-2)) : key;
    const distance = (entry: Entry) => kilometres(entry, positionOf(spelling));
    const [entry] = entries.filter((other) =>
      other.regionId === regionId && distance(other) <= SPELLING_KM)
      .sort((a, b) => distance(a) - distance(b));
    if (!entry) throw new Error(`spellings.json has ${key}, which isn't at its position.`);
    spellingsOf(names).forEach((other) => entry.names.add(other));
    entry.nameTh ??= names.find((other) => /[\u0e01-\u0e5b]/.test(other)) ?? null;
    // Somebody took the trouble to add it, so it is well known.
    entry.weight = Math.min(1, Math.max(entry.weight, .5) + .1);
  }
}

/** No two may share a position, because a position gives back its place. */
function separate(entries: Entry[], countryAt: (at: Position) => string | null): void {
  const taken = new Set<string>();
  const cells = ({latitude, longitude}: Position) => [-1, 0, 1].flatMap((y) => [-1, 0, 1].map((x) =>
    `${Math.round(latitude / STEP) + y}_${Math.round(longitude / STEP) + x}`));
  const isFree = (at: Position) => !cells(at).some((cell) => taken.has(cell));
  const steps = Array.from({length: 21}, (_, i) => i - 10);
  // The nearest ones first.
  const moves = steps.flatMap((y) => steps.map((x) => [y * STEP, x * STEP]))
    .sort(([y, x], [y2, x2]) => Math.hypot(y, x) - Math.hypot(y2, x2));
  for (const entry of entries) {
    const from = {latitude: entry.latitude, longitude: entry.longitude};
    const round = (degrees: number) => Number(degrees.toFixed(5));
    let to = {latitude: round(from.latitude), longitude: round(from.longitude)};
    if (!isFree(to)) {
      const free = moves.map(([y, x]) =>
        ({latitude: round(from.latitude + y), longitude: round(from.longitude + x)})).filter(isFree);
      // It mustn't be moved across a border or into the sea.
      const country = countryAt(from);
      const better = free.find((at) => countryAt(at) === country) ?? free[0];
      if (!better) throw new Error(`There is no room for ${entry.name}.`);
      to = better;
    }
    Object.assign(entry, to);
    taken.add(cells(to)[4]);
  }
}

function measure(entry: Entry): void {
  if (!entry.box) return;
  const [south, north, west, east] = entry.box;
  // Rounded up, so that nothing of the place is left out.
  const size = (at: number, low: number, high: number) =>
    Math.max(LEAST_SIZE, Math.ceil(2000 * Math.max(at - low, high - at)) / 1000);
  entry.latitudeDelta = Math.min(180, size(entry.latitude, south, north));
  entry.longitudeDelta = Math.min(360, size(
    inTermsOf(entry.box, entry.longitude), west, east));
}

/** The file's bytes for these cities. The tests make a small one with it. */
export function citiesFile(cities: {names: string[]; shown: string}[]): Buffer {
  return Buffer.concat([
    encodeSearchText(cities.map(({names}) => names.join(NAME_SEPARATOR) + "\n").join("")),
    Buffer.from("\n" + cities.map(({shown}) => shown + "\n").join("")),
  ]);
}

interface ShapeRow {
  code: string;
  shape: {type: string; coordinates: number[][][] | number[][][][]};
}
function partsOf({shape}: ShapeRow): Country["parts"] {
  const parts = (shape.type === "Polygon" ? [shape.coordinates] : shape.coordinates) as number[][][][];
  return parts.map((rings) => rings.map((ring) => ring.map(([lon, lat]) =>
    [Number(lon.toFixed(3)), Number(lat.toFixed(3))] as [number, number])));
}

export async function readCountries(work: string): Promise<Country[]> {
  const countries: Country[] = [];
  for await (const row of lines<ShapeRow>(join(work, "countries.jsonl"))) {
    countries.push({code: row.code, parts: partsOf(row)});
  }
  if (countries.length < 225) throw new Error(`Only ${countries.length} countries.`);
  return countries;
}

/** A file for each country, because only the one around a position is read. */
async function writeProvinces(work: string, folder: string, byRow: Map<string, Entry>): Promise<number> {
  const countries = new Map<string, Province[]>();
  for await (const row of lines<ShapeRow & {id: string}>(join(work, "provinces.jsonl"))) {
    const entry = byRow.get(row.id);
    if (!entry) continue;
    const {name, latitude, longitude} = entry;
    const province = {name, latitude, longitude, parts: partsOf(row)};
    const others = countries.get(row.code);
    if (others) others.push(province); else countries.set(row.code, [province]);
  }
  await mkdir(join(folder, "provinces"), {recursive: true});
  await forEach([...countries], 4, async ([code, provinces]) =>
    writeFile(join(folder, "provinces", `${code}.zst`), await compress(JSON.stringify(provinces))));
  return countries.size;
}

export async function writeCities(work: string, folder: string, borders: Borders): Promise<void> {
  const countries = await readCountries(work);
  await writeFile(join(folder, "countries.zst"), await compress(JSON.stringify(countries)));
  const {entries, provinces, byRow} = await readCities(work, borders, countries);
  addSpellings(entries);
  entries.sort((a, b) => byWeight(a, b) || (a.id < b.id ? -1 : 1));
  separate(entries, ({latitude, longitude}) =>
    (findBorder([borders.country], latitude, longitude) &&
      findBorder(countries, latitude, longitude) ? "TH" : null) ??
    findBorder(countries, latitude, longitude)?.code ?? null);
  for (const entry of entries) {
    const thai = entry.country === "TH" ?
      findBorder(borders.provinces, entry.latitude, entry.longitude) : null;
    const province = entry.kind === "province" ? null :
      thai ?? provinces.get(entry.region ?? "");
    if (province && province.en !== entry.name) {
      entry.province = province.en;
      entry.provinceTh = province.th;
    }
    entry.weight = Number(entry.weight.toFixed(3));
    measure(entry);
  }
  await writeFile(join(folder, "cities.zst"), await compress(citiesFile(
    entries.map((entry) => ({names: [...entry.names], shown: encodeCity(entry)}))
  )));
  const withProvinces = await writeProvinces(work, folder, byRow);
  console.log(`${entries.length} cities, ${countries.length} countries, ` +
    `${withProvinces} with provinces.`);
}
