/**
 * The last step of build.sh: writes `data/` in the format of
 * `src/data/format.ts`, and `data-manifest.json`.
 *
 *   node scripts/build-data/write-data.ts <work-folder> <version> <wikidata-file>
 *
 * The two sources stay in files of their own, because their licences differ.
 */
import {createHash} from "node:crypto";
import {mkdir, readdir, readFile, rm, writeFile} from "node:fs/promises";
import {join, relative} from "node:path";

import {
  ADDRESS_SEPARATOR, FORMAT_VERSION, NAME_SEPARATOR, encodePlace, encodeSearchText,
  squareOf,
} from "../../lib/data/format.js";
import type {Borders} from "../../lib/data/borders.js";
import type {Source, StoredPlace} from "../../lib/data/format.js";
import {isLandmark} from "../../lib/data/kinds.js";
import {hasThai, normalize} from "../../lib/data/normalize.js";
import {openPlaceData} from "../../lib/data/placeData.js";
import {forEach} from "../for-each.ts";
import {compress, lines} from "./files.ts";
import {osmKind, overtureKind} from "./kinds.ts";
import {writeCities} from "./write-cities.ts";
import {writeLandmarks} from "./write-landmarks.ts";

type Square = {rank: number; search: string; show: string}[];
export type Squares = Map<string, Square>;

/**
 * The best places are first in a file, because a search that is in thousands of
 * names reads only the first ones: landmarks, sure ones and short names.
 */
function rankOf(place: StoredPlace, spellings: string[]): number {
  const shortest = Math.min(...spellings.map((name) => name.length));
  return (isLandmark(place.kind) ? .5 : 0) + place.trust + 4 / (3 + shortest);
}

function add(squares: Squares, place: StoredPlace, names: (string | null)[], address = ""): void {
  const spellings = [...new Set(names.flatMap((name) => name ? [normalize(name)] : []))]
    .filter(Boolean);
  if (spellings.length === 0) return;
  const key = squareOf(place.latitude, place.longitude);
  let square = squares.get(key);
  if (!square) squares.set(key, square = []);
  const where = normalize(address);
  square.push({
    rank: rankOf(place, spellings),
    search: spellings.join(NAME_SEPARATOR) + (where && ADDRESS_SEPARATOR + where),
    show: encodePlace(place),
  });
}

interface OsmRow {
  id: string; name: string; th: string | null; en: string | null; others: string[];
  tags: Record<string, string>; known: boolean; lat: number; lon: number;
}

export async function osmSquares(path: string): Promise<Squares> {
  const rows: OsmRow[] = [];
  const areas = new Set<string>();
  for await (const row of lines<OsmRow>(path)) {
    rows.push(row);
    if (row.id.startsWith("a")) areas.add(row.id);
  }
  const squares: Squares = new Map();
  const streets = new Set<string>();
  for (const row of rows) {
    // A closed way is exported as a line and as an area, whose number is double.
    if (row.id.startsWith("w") && areas.has(`a${BigInt(row.id.slice(1)) * 2n}`)) continue;
    const kind = osmKind(row.tags);
    if (kind === null) continue;
    if (kind === "street") {
      // A street is made of many pieces. One for each 5 km is enough.
      const piece = `${row.name} ${Math.round(row.lat * 20)} ${Math.round(row.lon * 20)}`;
      if (streets.has(piece)) continue;
      streets.add(piece);
    }
    add(squares, {
      name: row.name,
      nameTh: row.th ?? (hasThai(row.name) ? row.name : null),
      nameEn: row.en ?? (/^[\u0000-\u024f]+$/.test(row.name) ? row.name : null),
      kind, trust: row.known ? 1 : 0, latitude: row.lat, longitude: row.lon,
    }, [row.name, row.th, row.en, ...row.others]);
  }
  return squares;
}

interface OvertureRow {
  name: string; others: string[] | null; th: string | null; en: string | null; address: string;
  category: string | null; confidence: number; lat: number; lon: number;
}

export async function overtureSquares(path: string): Promise<Squares> {
  const squares: Squares = new Map();
  for await (const row of lines<OvertureRow>(path)) {
    const kind = overtureKind(row.category);
    if (kind === null) continue;
    add(squares, {
      name: row.name,
      nameTh: row.th ?? (hasThai(row.name) ? row.name : null),
      nameEn: row.en ?? (hasThai(row.name) ? null : row.name),
      kind, trust: row.confidence, latitude: row.lat, longitude: row.lon,
    }, [row.name, row.th, row.en, ...(row.others ?? [])], row.address);
  }
  return squares;
}

export async function writeSquares(folder: string, source: Source, squares: Squares) {
  await mkdir(join(folder, source), {recursive: true});
  // The largest first, four at a time, which is how many Node compresses at once.
  const all = [...squares].sort(([, a], [, b]) => b.length - a.length);
  await forEach(all, 4, async ([key, places]) => {
    places.sort((a, b) => b.rank - a.rank);
    const search = places.map((place) => place.search + "\n").join("");
    const show = places.map((place) => place.show + "\n").join("");
    const text = Buffer.concat([encodeSearchText(search), Buffer.from(`\n${show}`)]);
    await writeFile(join(folder, source, `${key}.zst`), await compress(text));
  });
}

interface BorderRow {
  level: "2" | "4" | "6"; name: string | null; th: string | null; en: string | null;
  country: string | null;
  shape: {type: "Polygon" | "MultiPolygon"; coordinates: number[][][] | number[][][][]};
}

export async function writeBorders(path: string, folder: string): Promise<Borders> {
  const borders: {country: Borders["country"] | null} & Omit<Borders, "country"> =
    {country: null, provinces: [], districts: []};
  for await (const row of lines<BorderRow>(path)) {
    const thai = row.th ?? row.name;
    // Some islands have the level of a district, but aren't one.
    if (row.level === "6" && !/^(อำเภอ|เขต)/.test(thai ?? "")) continue;
    const parts = (row.shape.type === "Polygon" ?
      [row.shape.coordinates] : row.shape.coordinates) as number[][][][];
    const border = {
      th: (thai ?? "").replace(/^(จังหวัด|อำเภอ|เขต|ประเทศ)/, ""),
      en: (row.en ?? thai ?? "").replace(/ (Province|District)$/, ""),
      parts: parts.map((rings) => rings.map((ring) =>
        ring.map(([lon, lat]) =>
          [Number(lon.toFixed(4)), Number(lat.toFixed(4))] as [number, number]))),
    };
    if (row.level === "2" && row.country === "TH") borders.country = border;
    if (row.level === "4") borders.provinces.push(border);
    if (row.level === "6") borders.districts.push(border);
  }
  if (!borders.country || borders.provinces.length !== 77 || borders.districts.length < 920) {
    throw new Error(`Borders are missing: ${borders.provinces.length} provinces, ` +
      `${borders.districts.length} districts.`);
  }
  await writeFile(join(folder, "borders.zst"), await compress(JSON.stringify(borders)));
  return borders as Borders;
}

export async function writeManifest(folder: string, version: string, path: string) {
  const files: Record<string, string> = {};
  for (const entry of await readdir(folder, {recursive: true, withFileTypes: true})) {
    if (!entry.isFile()) continue;
    const file = join(entry.parentPath, entry.name);
    files[relative(folder, file)] = createHash("sha256").update(await readFile(file)).digest("hex");
  }
  const sorted = Object.fromEntries(Object.entries(files).sort(([a], [b]) => a < b ? -1 : 1));
  // So that two builds of the same sources never have the same name.
  const content = createHash("sha256").update(JSON.stringify(sorted)).digest("hex").slice(0, 8);
  const manifest = {
    version: `v${FORMAT_VERSION}_${version}_${content}`,
    date: new Date().toISOString().slice(0, 10), files: sorted,
  };
  await writeFile(path, JSON.stringify(manifest, null, 1) + "\n");
  // Stops if a source or the borders are missing.
  openPlaceData(folder, path);
}

if (import.meta.main) {
  const [work, version, wikidata] = process.argv.slice(2);
  if (!work || !version || !wikidata) {
    throw new Error("Pass the work folder, the version and the file from Wikidata.");
  }
  const root = join(import.meta.dirname, "..", "..");
  const folder = join(root, "data");
  await rm(folder, {recursive: true, force: true});
  await mkdir(folder, {recursive: true});
  const borders = await writeBorders(join(work, "borders.jsonl"), folder);
  await Promise.all([
    osmSquares(join(work, "osm.jsonl")).then((all) => writeSquares(folder, "osm", all)),
    writeCities(work, folder, borders), writeLandmarks(wikidata, folder, borders),
  ]);
  await writeSquares(folder, "overture", await overtureSquares(join(work, "overture.jsonl")));
  await writeManifest(folder, version, join(root, "data-manifest.json"));
}
