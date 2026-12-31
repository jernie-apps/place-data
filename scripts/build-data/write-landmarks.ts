/**
 * Writes `landmarks.zst`: a `Landmark` for each place outside Thailand that
 * Wikidata or our own list has a Thai name for. Called by write-data.ts.
 */
import {readFileSync} from "node:fs";
import {writeFile} from "node:fs/promises";
import {join} from "node:path";

import {findBorder} from "../../lib/data/borders.js";
import type {Borders} from "../../lib/data/borders.js";
import type {Landmark} from "../../lib/data/landmark.js";
import {hasThai} from "../../lib/data/normalize.js";
import {compress, lines} from "./files.ts";

interface LandmarkRow {
  id: string; en: string; th: string; others: string[]; links: number; lat: number; lon: number;
  isTown: boolean;
}

/** Well-known places that Wikidata has no Thai name for, or not the one people use. */
const OWN = JSON.parse(readFileSync(
  join(import.meta.dirname, "../../src/data/landmarkNames.json"), "utf8"
)) as {name: string; ask?: string; at: [number, number]; thai: string[]; isTown?: boolean}[];

/** "Dragon Bridge (Da Nang)" and "Hyde Park, London" have a shorter name on a map. */
const withoutNote = (name: string) => name.replace(/\s*\([^)]*\)$/, "").replace(/,.*$/, "");

export async function writeLandmarks(path: string, folder: string, borders: Borders) {
  const rows: LandmarkRow[] = [];
  for await (const row of lines<LandmarkRow>(path)) {
    if (typeof row.isTown !== "boolean") throw new Error(`${path} is of an older script. Delete it.`);
    if (!findBorder([borders.country], row.lat, row.lon)) rows.push(row);
  }
  // The number of Wikipedias with an article says how well known it is.
  rows.sort((a, b) => b.links - a.links || (a.id < b.id ? -1 : 1));
  const landmarks = OWN.map(({at: [latitude, longitude], ...own}): Landmark =>
    ({...own, latitude, longitude}));
  for (const {en, th, others, lat, lon, isTown} of rows) {
    const name = withoutNote(en);
    const thai = [...new Set([th, ...others].map(withoutNote).filter(hasThai))];
    if (thai.length === 0) continue;
    landmarks.push({
      name, thai, latitude: Number(lat.toFixed(4)), longitude: Number(lon.toFixed(4)),
      ...(isTown && {isTown}),
    });
  }
  await writeFile(join(folder, "landmarks.zst"), await compress(JSON.stringify(landmarks)));
}
