/**
 * Downloads the landmarks that have an article in the Thai and the English
 * Wikipedia, with their names and position, from Wikidata (CC0). Battles and
 * languages have a position too, but aren't places.
 *
 *   node scripts/build-data/landmarks-download.ts <file>
 *
 * Wikidata has no versions, so build.sh keeps the file, with the date of the
 * OpenStreetMap extract in its name. One query for everything would take longer than it allows.
 */
import {rename, writeFile} from "node:fs/promises";

import {forEach} from "../for-each.ts";

type Row = Record<string, {value: string} | undefined>;

/** A query may take 60 seconds. This many items take one or two. */
const BATCH = 500;

/** Its servers are often busy for a while, so this doesn't give up soon. */
const ATTEMPTS = 10;

async function ask(query: string): Promise<Row[]> {
  for (let attempt = 1; ; attempt++) {
    let problem: string;
    let wait = 0;
    try {
      const response = await fetch("https://query.wikidata.org/sparql", {
        method: "POST", body: new URLSearchParams({query}),
        headers: {"Accept": "application/sparql-results+json", "User-Agent": "place-data-build/1.0"},
        signal: AbortSignal.timeout(90_000),
      });
      problem = `HTTP ${response.status}`;
      // Another 4xx is a broken query, which stays broken.
      if (response.status >= 400 && response.status < 500 && response.status !== 429) attempt = ATTEMPTS;
      wait = Number(response.headers.get("Retry-After")) * 1000 || 0;
      // Out of time, it stops in the middle of the answer, which isn't JSON then.
      if (response.ok) return (await response.json() as {results: {bindings: Row[]}}).results.bindings;
    } catch (error) {
      problem = (error as Error).message;
    }
    if (attempt >= ATTEMPTS) throw new Error(`Wikidata doesn't answer: ${problem}`);
    await new Promise((resolve) => setTimeout(resolve, wait || Math.min(attempt * 3000, 15_000)));
  }
}

const EVENT = "Q1190554";
/** Settlements, with their neighbourhoods, and administrative areas. */
const SETTLEMENT = "Q486972";
const TOWNS = [SETTLEMENT, "Q56061"];
/** Locations, structures, geographic features, facilities and schools. */
const PLACES = ["Q17334923", "Q811979", "Q618123", "Q13226383", "Q2385804"];
/** Countries of the past, such as the Weimar Republic. */
const FORMER = "Q3024240";

/** The kinds of each item, of those above, and "date" if it happened on one day. */
async function kindsOf(values: string): Promise<Map<string, string[]>> {
  const rows = await ask(`SELECT DISTINCT ?item ?kind WHERE {
    hint:Query hint:optimizer "None".
    VALUES ?item {${values}}
    {
      ?item wdt:P31 ?own. ?own wdt:P279* ?kind.
      VALUES ?kind {${[EVENT, FORMER, ...TOWNS, ...PLACES].map((id) => `wd:${id}`).join(" ")}}
    } UNION {?item wdt:P585 ?at. BIND("date" AS ?kind)}}`);
  const kinds = new Map<string, string[]>();
  for (const {item, kind} of rows) {
    if (!item || !kind) continue;
    kinds.set(item.value, [...kinds.get(item.value) ?? [], kind.value.split("/").at(-1) ?? ""]);
  }
  return kinds;
}

/**
 * Wikidata gives languages, battles and games a position too. It also calls a
 * metro or a tower an event. Those are a place as well, and have no date like a
 * cup final in a stadium.
 */
function isPlace(kinds: string[]): boolean {
  const has = (id: string) => kinds.includes(id);
  // Milan and Hamburg were states of their own once, but still are cities.
  if (has(FORMER) && !has(SETTLEMENT) || has(EVENT) && has("date")) return false;
  return PLACES.some(has) || TOWNS.some(has) && !has(EVENT);
}

const [path] = process.argv.slice(2);
if (!path) throw new Error("Pass the file to write.");

// With the hint, a query runs in the order it is written in, which is much faster here.
const found = await ask(`SELECT DISTINCT ?item WHERE {
  hint:Query hint:optimizer "None".
  ?thai schema:isPartOf <https://th.wikipedia.org/>; schema:about ?item. ?item wdt:P625 ?at.}`);
const items = found.map(({item}) => item?.value ?? "").sort();
const lines: string[] = [];
const batches: string[][] = [];
for (let i = 0; i < items.length; i += BATCH) batches.push(items.slice(i, i + BATCH));

await forEach(batches, 3, async (batch) => {
  const values = batch.map((item) => `<${item}>`).join(" ");
  const kindsOfItems = await kindsOf(values);
  const rows = await ask(`SELECT * WHERE {
    hint:Query hint:optimizer "None".
    VALUES ?item {${values}}
    ?item wdt:P625 ?at; wikibase:sitelinks ?links.
    ?thai schema:about ?item; schema:isPartOf <https://th.wikipedia.org/>; schema:name ?th.
    ?english schema:about ?item; schema:isPartOf <https://en.wikipedia.org/>; schema:name ?en.
    OPTIONAL {?item skos:altLabel ?other. FILTER(LANG(?other) = "th")}}`);
  for (const item of batch) {
    const kinds = kindsOfItems.get(item) ?? [];
    if (!isPlace(kinds)) continue;
    const own = rows.filter((row) => row.item?.value === item);
    // A position on Mars has the number of the planet before it.
    const [point] = own.map(({at}) => /^Point\((\S+) (\S+)\)$/.exec(at?.value ?? ""))
      .filter((match) => match !== null).sort((a, b) => a[0] < b[0] ? -1 : 1);
    if (!point) continue;
    lines.push(JSON.stringify({
      id: item.split("/").at(-1), en: own[0].en?.value, th: own[0].th?.value,
      others: [...new Set(own.flatMap(({other}) => other ? [other.value] : []))].sort(),
      links: Number(own[0].links?.value), lat: Number(point[2]), lon: Number(point[1]),
      isTown: TOWNS.some((town) => kinds.includes(town)),
    }));
  }
});
if (lines.length < 18_000) throw new Error(`Only ${lines.length} landmarks.`);
// A stricter filter once left these out: cities that were states, a tower, a park and a ruin.
for (const name of ["Milan", "Venice", "Hamburg", "Eiffel Tower", "Ueno Park", "Machu Picchu"]) {
  if (!lines.some((line) => line.includes(`"en":"${name}"`))) throw new Error(`${name} is missing.`);
}
await writeFile(`${path}.part`, lines.sort().join("\n") + "\n");
await rename(`${path}.part`, path);
console.log(`${lines.length} landmarks`);
