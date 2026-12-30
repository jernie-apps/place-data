import {
  ADDRESS_SEPARATOR, NAME_SEPARATOR, SQUARES_PER_DEGREE, decodePlace,
  decodeSearchText, encodeSearchText,
} from "./format.js";
import type {Source, StoredPlace} from "./format.js";
import {isLandmark} from "./kinds.js";
import {lineAt, lineOf} from "./lines.js";
import type {PlaceData, Square} from "./placeData.js";

export interface Box {
  south: number;
  north: number;
  west: number;
  east: number;
}

/** A place that fits the search. */
export interface Match extends StoredPlace {
  source: Source;
  score: number;
  /** All its names, normalized. */
  names: string[];
}

export interface SourceResult {
  matches: Match[];
  /** Whether the time was over before all squares were read. */
  late: boolean;
}

/** A search has at most this many pieces, because each is a bit of a number. */
const MAX_PIECES = 30;
/** A place needs this part of the search, by weight, to be looked at. */
const LEAST_COVERED = .5;
/** Below this score a place isn't shown. */
const LEAST_SCORE = .55;
/**
 * At most this many places of a square are read in full. A square in Bangkok
 * has 100,000, and a short search is in thousands of their names.
 */
const MOST_OF_A_SQUARE = 500;
/** At most this many matches stay in memory, in a region like a country. */
const MOST_KEPT = 2000;

/** What a place's score is made of. The covered part of the name counts 1. */
const SCORE = {
  /** For the whole name, typed in full: "Sorn" isn't "Gaysorn". */
  exact: .2,
  /** For a name that isn't longer than the search. */
  length: .15,
  /** For words of the search that are in the address and not in the name. */
  address: .4,
  /** For an entry in Wikipedia or Wikidata, or Overture's confidence. */
  trust: .1,
  /** For OpenStreetMap's landmarks: Overture often has them misplaced. */
  landmark: .15,
};

/**
 * @param {string} search The normalized search.
 * @return {string[]} All pieces of three letters in it, each once.
 */
export function piecesOf(search: string): string[] {
  const letters = [...search];
  const size = Math.min(3, letters.length);
  const pieces = new Set<string>();
  for (let i = 0; i + size <= letters.length; i++) {
    pieces.add(letters.slice(i, i + size).join(""));
  }
  return [...pieces].slice(0, MAX_PIECES);
}

/**
 * @param {string[]} keys The squares that a source has.
 * @param {Box} box The region.
 * @return {string[]} The squares it touches, the ones in the middle first, so
 *   that those at the edge are missing when the time is over.
 */
export function squaresIn(keys: readonly string[], box: Box): string[] {
  const at = (degrees: number) => Math.floor(degrees * SQUARES_PER_DEGREE);
  const [south, north] = [at(box.south), at(box.north)];
  const [west, east] = [at(box.west), at(box.east)];
  const middle = {
    y: (box.south + box.north) / 2 * SQUARES_PER_DEGREE - .5,
    x: (box.west + box.east) / 2 * SQUARES_PER_DEGREE - .5,
  };
  return keys.flatMap((key) => {
    const [y, x] = key.split("_").map(Number);
    if (y < south || y > north || x < west || x > east) return [];
    return [{key, distance: Math.hypot(y - middle.y, x - middle.x)}];
  }).sort((a, b) => a.distance - b.distance).map(({key}) => key);
}

/** Which pieces of the search a line has, as bits. */
export interface Found {
  /** In its names or its address. */
  bits: number;
  /** In its names. */
  inNames: number;
}

/**
 * @param {object} square A square, or anything with such lines.
 * @param {Buffer[]} pieces The pieces of the search.
 * @param {Int32Array} counts For each piece, in how many places it is. Grows.
 * @return {Map<number, Found>} The lines with a piece, and which they have.
 */
export function linesWith(
  square: Pick<Square, "search" | "searchStarts" | "nameEnds">,
  pieces: Buffer[], counts: Int32Array
): Map<number, Found> {
  const {search, searchStarts, nameEnds} = square;
  const found = new Map<number, Found>();
  pieces.forEach((piece, i) => {
    let position = search.indexOf(piece);
    while (position >= 0) {
      const line = lineAt(searchStarts, position);
      let has = found.get(line);
      if (!has) found.set(line, has = {bits: 0, inNames: 0});
      has.bits |= 1 << i;
      // The names come first, so this is where the line has it first.
      if (position < nameEnds[line]) has.inNames |= 1 << i;
      counts[i]++;
      position = search.indexOf(piece, searchStarts[line + 1]);
    }
  });
  return found;
}

/** A line of a square that is worth reading, and what it has of the search. */
type Candidate = {line: number; bits: number; part: number; exact: boolean};

/**
 * @param {Square} square A square.
 * @param {Buffer} search The whole search.
 * @return {Set<number>} The lines that have it as a whole name.
 */
function linesNamed(square: Square, search: Buffer): Set<number> {
  const text = square.search;
  const lines = new Set<number>();
  // Below a space are only the separators and the line break.
  const isEdge = (byte: number | undefined) => byte === undefined || byte < 32;
  let position = text.indexOf(search);
  while (position >= 0) {
    const end = position + search.length;
    if (isEdge(text[position - 1]) && isEdge(text[end]) &&
        text[position - 1] !== ADDRESS_SEPARATOR.charCodeAt(0)) {
      lines.add(lineAt(square.searchStarts, position));
    }
    position = text.indexOf(search, end);
  }
  return lines;
}

/** One search in one source. It can be asked for its matches at any time. */
export interface SourceSearch {
  /** Reads the squares of the region until all are read or the time is over. */
  run(isLate: () => boolean): Promise<void>;
  /** What was found so far, the best first. */
  result(): SourceResult;
}

/**
 * Searches one source. It compares pieces of three letters, so a search that
 * isn't finished, a missing word or another spelling still finds the place.
 * Rare pieces count more than those that half of the places have.
 * @param {PlaceData} data The place data.
 * @param {Source} source Which source.
 * @param {string} search The normalized search.
 * @param {Box} box The region. Places outside aren't found.
 * @return {SourceSearch} The search, not started yet.
 */
export function sourceSearch(
  data: PlaceData, source: Source, search: string, box: Box
): SourceSearch {
  const pieces = piecesOf(search);
  const buffers = pieces.map(encodeSearchText);
  const whole = encodeSearchText(search);
  const counts = new Int32Array(pieces.length);
  let weights: number[] = [];
  let places = 0;
  let done = false;
  let found: (Match & {bits: number})[] = [];

  const covered = (has: (i: number) => boolean) => {
    let part = 0;
    let all = 0;
    weights.forEach((weight, i) => {
      all += weight;
      if (has(i)) part += weight;
    });
    return part / all;
  };
  const coveredBy = (bits: number) => covered((i) => (bits >> i & 1) === 1);

  const scoreOf = (match: Match & {bits: number}) => {
    const inLine = coveredBy(match.bits);
    const best = Math.max(...match.names.map((name) => {
      const inName = covered((i) => name.includes(pieces[i]));
      return inName + SCORE.address * (inLine - inName) +
        (name === search ? SCORE.exact : 0) +
        SCORE.length * inName * Math.min(1, search.length / name.length);
    }));
    return best + SCORE.trust * match.trust +
      (source === "osm" && isLandmark(match.kind) ? SCORE.landmark : 0);
  };
  // The weights change with each square, so the scores do too.
  const rank = () => {
    for (const match of found) match.score = scoreOf(match);
    found.sort((a, b) => b.score - a.score);
  };

  const readSquare = (square: Square) => {
    places += square.searchStarts.length - 1;
    const lines = linesWith(square, buffers, counts);
    weights = [...counts].map((count) => Math.log(1 + places / (1 + count)));

    const parts = new Map<number, number>();
    const partOf = (bits: number) => {
      let part = parts.get(bits);
      if (part === undefined) parts.set(bits, part = coveredBy(bits));
      return part;
    };
    const named = linesNamed(square, whole);
    const candidates: Candidate[] = [];
    for (const [line, {bits, inNames}] of lines) {
      const inLine = partOf(bits);
      if (inLine < LEAST_COVERED) continue;
      // As in the score: a name counts more than an address.
      const inName = partOf(inNames);
      const part = inName + SCORE.address * (inLine - inName);
      candidates.push({line, bits, part, exact: named.has(line)});
    }
    // Of those that have equally much of the search, the first lines are the
    // best: that is how the files are sorted.
    candidates.sort((a, b) =>
      Number(b.exact) - Number(a.exact) || b.part - a.part || a.line - b.line);

    let read = 0;
    for (const {line, bits} of candidates) {
      if (read >= MOST_OF_A_SQUARE) break;
      const place = decodePlace(
        lineOf(square.show, square.showStarts, line).toString()
      );
      if (place.latitude < box.south || place.latitude > box.north ||
          place.longitude < box.west || place.longitude > box.east) continue;
      read++;
      const [names] = decodeSearchText(
        lineOf(square.search, square.searchStarts, line)
      ).split(ADDRESS_SEPARATOR);
      found.push({
        ...place, source, bits, score: 0, names: names.split(NAME_SEPARATOR),
      });
    }
    if (found.length > 2 * MOST_KEPT) {
      rank();
      found = found.slice(0, MOST_KEPT);
    }
  };

  return {
    async run(isLate) {
      for (const key of squaresIn(data.keys(source), box)) {
        const square = isLate() ? null : await data.square(source, key);
        if (isLate()) return;
        if (square) readSquare(square);
      }
      done = true;
    },
    result() {
      rank();
      return {
        matches: found.filter((match) => match.score >= LEAST_SCORE),
        late: !done,
      };
    },
  };
}
