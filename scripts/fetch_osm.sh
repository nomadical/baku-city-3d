#!/usr/bin/env bash
# Download the OpenStreetMap extracts the build scripts expect, into raw/.
# Uses a public Overpass mirror; be gentle (one run, not in a loop).
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p raw
OVERPASS=${OVERPASS:-https://overpass.openstreetmap.fr/api/interpreter}
q() { curl -s --max-time 300 "$OVERPASS" --data-urlencode "data=$1" -o "$2"; echo "wrote $2"; }

q '[out:json][timeout:180];(way["natural"="coastline"](40.15,49.70,40.66,50.30);way["natural"="water"](40.15,49.70,40.66,50.30);relation["natural"="water"](40.15,49.70,40.66,50.30););out body geom;' raw/osm_water.json
q '[out:json][timeout:90];(relation["route"="subway"](40.30,49.75,40.50,50.05);way["railway"="subway"](40.30,49.75,40.50,50.05);node["station"="subway"](40.30,49.75,40.50,50.05);node["railway"="station"]["subway"="yes"](40.30,49.75,40.50,50.05););out body geom;' raw/osm_metro.json
q '[out:json][timeout:150];(way["highway"~"^(motorway|trunk|primary|secondary|tertiary|residential|unclassified|motorway_link|trunk_link|primary_link|secondary_link|living_street)$"](40.33,49.76,40.46,50.02););out geom;' raw/osm_roads.json
q '[out:json][timeout:280];(way["building"](40.33,49.76,40.46,50.02);relation["building"](40.33,49.76,40.46,50.02);way["leisure"~"^(park|garden)$"](40.33,49.76,40.46,50.02);way["landuse"~"^(grass|forest|recreation_ground|village_green|cemetery|meadow)$"](40.33,49.76,40.46,50.02);relation["leisure"="park"](40.33,49.76,40.46,50.02);node["natural"="tree"](40.33,49.76,40.46,50.02);way["natural"="tree_row"](40.33,49.76,40.46,50.02););out body geom;' raw/osm_detail.json

node scripts/build_water.mjs raw/osm_water.json data/water.json
node scripts/build_metro.mjs raw/osm_metro.json data/metro.json
node scripts/build_roads.mjs raw/osm_roads.json data/roads.json
node scripts/build_detail.mjs raw/osm_detail.json data/buildings.json data/green.json
