# Place data

This makes the place data that the search of the Jernie app uses: places in Thailand, and cities,
provinces and islands of the whole world. The files are made from open data, and nothing in them
comes from the people who use the app.

| Part of `data/` | From | Licence |
|---|---|---|
| `osm/` | [OpenStreetMap](https://www.openstreetmap.org/copyright), the Thai extract of [Geofabrik](https://download.geofabrik.de/asia/thailand.html) | ODbL 1.0 |
| `overture/` | [Overture Maps](https://docs.overturemaps.org/attribution/), places | CDLA Permissive 2.0, Apache 2.0 (Foursquare), CC0 (AllThePlaces) |
| `borders.zst` | OpenStreetMap's borders of Thailand, its provinces and districts | ODbL 1.0 |
| `cities.zst`, `countries.zst`, `provinces/` | Overture's divisions, and OpenStreetMap's districts, islands and national parks of Thailand | ODbL 1.0, small parts CC BY 4.0 (geoBoundaries, Esri, LINZ) |
| `landmarks.zst` | [Wikidata](https://www.wikidata.org/), and the list `src/data/landmarkNames.json` | CC0 1.0 |

OpenStreetMap's data is © OpenStreetMap contributors. OpenStreetMap's and Overture's places stay in
files of their own.

## Build it

On a Mac with [Homebrew](https://brew.sh) and Node 24. It takes about 15 minutes and 1.5 GB.

    brew install osmium-tool duckdb
    npm ci
    npm run build
    scripts/build-data/build.sh ~/place-data-work 261228 2026-12-16.0

The two versions are the date of a `thailand-<date>.osm.pbf` at Geofabrik and a
[release of Overture](https://docs.overturemaps.org/release-calendar/). Both sites remove old
versions, so take the newest ones. Wikidata has no versions, and is often busy: if its download
stops, start the script again. It uses the downloads that are already in the folder.

The result is in `data/`. `data-manifest.json` has a SHA-256 for each file, and
`src/data/format.ts` explains the format.

## Licence

The scripts in this repository are under the [MIT licence](LICENSE). The data that they make is
not: each part keeps the licence of its source, as in the table above.
