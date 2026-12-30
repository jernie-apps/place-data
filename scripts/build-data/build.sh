#!/usr/bin/env bash
# Makes a new version of the Thai place data on a Mac (README.md).
#
#   scripts/build-data/build.sh <work-folder> <osm-date> <overture-release>
#   scripts/build-data/build.sh ~/place-data-work 261228 2026-12-16.0
#
# Needs osmium-tool and duckdb (brew install osmium-tool duckdb) and Node 24.
# Writes data/ and data-manifest.json. A download that is already
# in the work folder is used again.
#
# The licence of OpenStreetMap (ODbL 1.0, 4.6) asks for the changed data or the way it is
# made. This is the way. Keep secrets out of this repository.
set -euo pipefail

WORK="${1:?work folder}" OSM_DATE="${2:?date of the OpenStreetMap extract, such as 261228}"
OVERTURE="${3:?Overture release, such as 2026-12-16.0}"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
mkdir -p "$WORK" && cd "$WORK"
EXTRACT="thailand-$OSM_DATE.osm.pbf"

if [[ ! -f "$EXTRACT" ]]; then
  URL="https://download.geofabrik.de/asia/thailand/$EXTRACT"
  curl -fsSL -o "$EXTRACT.part" "$URL"
  [[ "$(curl -fsSL "$URL.md5" | cut -d' ' -f1)" == "$(md5 -q "$EXTRACT.part")" ]] ||
    { echo "The checksum of $EXTRACT is wrong."; exit 1; }
  mv "$EXTRACT.part" "$EXTRACT"
fi

# Named things only, then the kinds of things that can be a place. Closed ways
# and relations (large temples, parks, islands) become areas.
osmium tags-filter --no-progress -O -o osm-named.osm.pbf "$EXTRACT" \
  nwr/name nwr/name:th nwr/name:en
osmium tags-filter --no-progress -O -o osm-places.osm.pbf osm-named.osm.pbf \
  nwr/tourism nwr/historic nwr/amenity nwr/leisure nwr/natural nwr/shop \
  nwr/place nwr/waterway=waterfall nwr/railway=station,halt \
  nwr/public_transport=station nwr/aeroway=aerodrome nwr/aerialway=station \
  nwr/man_made nwr/building nwr/attraction nwr/landuse=religious \
  nwr/boundary=national_park,protected_area nwr/wikidata nwr/wikipedia \
  w/highway=pedestrian,living_street
osmium export --no-progress -O -f geojsonseq -x print_record_separator=false \
  -u type_id -o osm-places.geojsonseq osm-places.osm.pbf
osmium tags-filter --no-progress -O -o osm-borders.osm.pbf "$EXTRACT" \
  r/admin_level=2,4,6
osmium export --no-progress -O -f geojsonseq -x print_record_separator=false \
  -u type_id --geometry-types=polygon -o osm-borders.geojsonseq osm-borders.osm.pbf

if [[ ! -f "overture-$OVERTURE.db" ]]; then
  duckdb "overture-$OVERTURE.part.db" -no-agent -bail \
    -cmd "set variable release='$OVERTURE'" -f "$HERE/overture-download.sql"
  mv "overture-$OVERTURE.part.db" "overture-$OVERTURE.db"
fi

if [[ ! -f "cities-$OVERTURE.db" ]]; then
  duckdb "cities-$OVERTURE.part.db" -no-agent -bail \
    -cmd "set variable release='$OVERTURE'" -f "$HERE/cities-download.sql"
  mv "cities-$OVERTURE.part.db" "cities-$OVERTURE.db"
fi

# Wikidata has no versions: this is how it was on the day of the download. Raise the number at the
# end with each change of what landmarks-download.ts writes, so that no older file is used.
WIKIDATA="$WORK/wikidata-$OSM_DATE-4.jsonl"
if [[ ! -f "$WIKIDATA" ]]; then
  node "$HERE/landmarks-download.ts" "$WIKIDATA"
fi

rm -f osm.db
duckdb osm.db -no-agent -bail -f "$HERE/osm.sql" &
OSM_PID=$!
duckdb -readonly "overture-$OVERTURE.db" -no-agent -bail -f "$HERE/overture.sql"
duckdb -readonly "cities-$OVERTURE.db" -no-agent -bail \
  -cmd "set variable spellings='$HERE/../../src/data/spellings.json'" -f "$HERE/cities.sql"
wait "$OSM_PID"

node "$HERE/write-data.ts" "$WORK" "osm-${OSM_DATE}_overture-$OVERTURE" \
  "$WIKIDATA"
