import {existsSync, readFileSync} from "node:fs";
import {readFile} from "node:fs/promises";
import {join} from "node:path";
import {promisify} from "node:util";
import {zstdDecompress} from "node:zlib";
import type {Borders, Country, Province} from "./borders.js";
import {parseCities} from "./cityData.js";
import type {CityList} from "./cityData.js";
import {ADDRESS_SEPARATOR, FORMAT_VERSION} from "./format.js";
import type {Source} from "./format.js";
import type {Landmark} from "./landmark.js";
import {parseLines} from "./lines.js";

const unzip = promisify(zstdDecompress);

/** At most this much of the data stays in memory. */
const KEPT_BYTES = 120 * 2 ** 20;

/** The files that aren't a square, and that every instance needs. */
const WHOLE_FILES = [
  "borders.zst", "cities.zst", "countries.zst", "landmarks.zst",
];

/** The places of one square, as they are in its file. */
export interface Square {
  /** A line for each place, by `encodeSearchText`: its names and address. */
  search: Buffer;
  /** Where each line of `search` starts, and at the end its length. */
  searchStarts: Int32Array;
  /** Where the names of each line of `search` end and its address starts. */
  nameEnds: Int32Array;
  /** The same places, as `encodePlace` wrote them. */
  show: Buffer;
  showStarts: Int32Array;
}

export interface PlaceData {
  /** The names of all squares in which the source has a place. */
  keys(source: Source): readonly string[];
  /** The places of a square, or null if the source has none there. */
  square(source: Source, key: string): Promise<Square | null>;
  /** Thailand's borders. */
  borders(): Promise<Borders>;
  /** The towns, provinces, islands and parks of the whole world. */
  cities(): Promise<CityList>;
  /** The borders of all countries, less exact than those of Thailand. */
  countries(): Promise<Country[]>;
  /** A country's provinces. Thailand's are in `borders`. */
  provinces(country: string): Promise<Province[]>;
  /** Landmarks outside Thailand with a Thai name, the best known first. */
  landmarks(): Promise<Landmark[]>;
}

export interface OpenPlaceData extends PlaceData {
  /** How much is in memory now. */
  keptBytes(): number;
}

export interface Manifest {
  version: string;
  date: string;
  files: Record<string, string>;
}

/**
 * @param {Buffer} search Lines of names and addresses.
 * @param {Int32Array} starts Where each line starts.
 * @return {Int32Array} Where the names of each line end.
 */
export function nameEndsOf(search: Buffer, starts: Int32Array): Int32Array {
  const separator = ADDRESS_SEPARATOR.charCodeAt(0);
  const ends = new Int32Array(starts.length - 1);
  let next = search.indexOf(separator);
  for (let line = 0; line < ends.length; line++) {
    const end = starts[line + 1] - 1;
    if (next < 0 || next > end) {
      ends[line] = end;
    } else {
      ends[line] = next;
      next = search.indexOf(separator, end);
    }
  }
  return ends;
}

/**
 * @param {Buffer} file The unzipped file of a square.
 * @return {Square} Its two parts.
 */
function parseSquare(file: Buffer): Square {
  const [{text: search, starts: searchStarts}, show] = parseLines(file);
  return {
    search, searchStarts, nameEnds: nameEndsOf(search, searchStarts),
    show: show.text, showStarts: show.starts,
  };
}

/**
 * Opens the place data that is deployed with the Functions. Throws if a file
 * or a whole source is missing, so that a deploy without its data fails instead
 * of answering every search with nothing.
 * @param {string} folder The folder of the data.
 * @param {string} manifestPath The list of its files.
 * @param {number} keptBytes How much stays in memory, unzipped.
 * @return {PlaceData} Reads and keeps the squares.
 */
export function openPlaceData(
  folder: string, manifestPath: string, keptBytes: number = KEPT_BYTES
): OpenPlaceData {
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as Manifest;
  if (!manifest.version.startsWith(`v${FORMAT_VERSION}_`)) {
    throw new Error(`The place data ${manifest.version} isn't in format ` +
      `${FORMAT_VERSION}. Build it again (README.md).`);
  }
  const files = new Set(Object.keys(manifest.files));
  const missing = [...files].filter((file) => !existsSync(join(folder, file)));
  const keysOf = (source: Source) => [...files].flatMap((file) =>
    file.startsWith(`${source}/`) ?
      [file.slice(source.length + 1, -".zst".length)] : []);
  const keys = {osm: keysOf("osm"), overture: keysOf("overture")};
  if (missing.length > 0 || !WHOLE_FILES.every((file) => files.has(file)) ||
      keys.osm.length === 0 || keys.overture.length === 0 ||
      ![...files].some((file) => file.startsWith("provinces/"))) {
    throw new Error("The place data is incomplete: " +
      `${missing.length} of ${files.size} files are missing. ` +
      `It has ${keys.osm.length} squares of OpenStreetMap and ` +
      `${keys.overture.length} of Overture. Run \`npm run fetch-data\`.`);
  }

  // A Map keeps the order in which its entries were added, so the first ones
  // are those that weren't used for the longest time.
  const kept = new Map<string, {square: Promise<Square>; bytes: number}>();
  let bytes = 0;

  const read = async (file: string) =>
    await unzip(await readFile(join(folder, file)));

  /**
   * @param {string} file A file that every search needs.
   * @param {Function} parse Reads it.
   * @return {Function} Reads it once. After an error it tries again.
   */
  const once = <T>(file: string, parse: (file: Buffer) => T) => {
    let value: Promise<T> | null = null;
    return () => value ??= read(file).then(parse).catch((error) => {
      value = null;
      throw error;
    });
  };

  return {
    keys: (source) => keys[source],
    keptBytes: () => bytes,
    async square(source, key) {
      const file = `${source}/${key}.zst`;
      if (!files.has(file)) return null;
      let entry = kept.get(file);
      if (entry) {
        kept.delete(file);
        kept.set(file, entry);
        return entry.square;
      }
      const added = {square: read(file).then(parseSquare), bytes: 0};
      entry = added;
      kept.set(file, added);
      try {
        const square = await added.square;
        // It may have been dropped while it was read.
        if (kept.get(file) !== added) return square;
        added.bytes = square.search.length + square.show.length +
          square.searchStarts.byteLength + square.nameEnds.byteLength +
          square.showStarts.byteLength;
        bytes += added.bytes;
        for (const [other, {bytes: size}] of kept) {
          if (bytes <= keptBytes) break;
          // One without a size is still being read.
          if (other === file || size === 0) continue;
          kept.delete(other);
          bytes -= size;
        }
        return square;
      } catch (error) {
        if (kept.get(file) === added) kept.delete(file);
        throw error;
      }
    },
    borders: once("borders.zst",
      (file) => JSON.parse(file.toString()) as Borders),
    cities: once("cities.zst", parseCities),
    countries: once("countries.zst",
      (file) => JSON.parse(file.toString()) as Country[]),
    landmarks: once("landmarks.zst",
      (file) => JSON.parse(file.toString()) as Landmark[]),
    // They aren't kept: few positions are far from every town.
    async provinces(country) {
      const file = `provinces/${country}.zst`;
      return files.has(file) ?
        JSON.parse((await read(file)).toString()) as Province[] : [];
    },
  };
}
