#!/usr/bin/env bash
# Download the OpenStreetMap extracts the build scripts expect, into raw/.
# Uses a public Overpass mirror; be gentle (one run, not in a loop).
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p raw
OVERPASS=${OVERPASS:-https://overpass.openstreetmap.fr/api/interpreter}  # public mirrors may refuse; set your own
q() { curl -s --max-time 300 "$OVERPASS" --data-urlencode "data=$1" -o "$2"; echo "wrote $2"; }

q '[out:json][timeout:180];(way["natural"="coastline"](40.15,49.70,40.66,50.30);way["natural"="water"](40.15,49.70,40.66,50.30);relation["natural"="water"](40.15,49.70,40.66,50.30););out body geom;' raw/osm_water.json
q '[out:json][timeout:90];(relation["route"="subway"](40.30,49.75,40.50,50.05);way["railway"="subway"](40.30,49.75,40.50,50.05);node["station"="subway"](40.30,49.75,40.50,50.05);node["railway"="station"]["subway"="yes"](40.30,49.75,40.50,50.05););out body geom;' raw/osm_metro.json
q '[out:json][timeout:280];(way["building"](40.33,49.76,40.46,50.02);relation["building"](40.33,49.76,40.46,50.02);way["leisure"~"^(park|garden)$"](40.33,49.76,40.46,50.02);way["landuse"~"^(grass|forest|recreation_ground|village_green|cemetery|meadow)$"](40.33,49.76,40.46,50.02);relation["leisure"="park"](40.33,49.76,40.46,50.02);node["natural"="tree"](40.33,49.76,40.46,50.02);way["natural"="tree_row"](40.33,49.76,40.46,50.02););out body geom;' raw/osm_detail.json

node scripts/build_water.mjs raw/osm_water.json data/water.json
node scripts/despike_water.mjs data/water.json
node scripts/build_metro.mjs raw/osm_metro.json data/metro.json
node scripts/build_detail.mjs raw/osm_detail.json data/buildings.json data/green.json
# temporary structures mapped as buildings (F1 pit garages on Freedom Square); run again after GBA is rebuilt
node scripts/drop_temporary.mjs data/buildings.json data/buildings_gba.json

# Buses, railways, landmarks: from the Geofabrik extract (needs osmium-tool)
curl -sL --max-time 600 https://download.geofabrik.de/asia/azerbaijan-latest.osm.pbf -o raw/azerbaijan.osm.pbf
osmium extract -b 49.70,40.15,50.30,40.66 raw/azerbaijan.osm.pbf -o raw/baku.osm.pbf --overwrite -s smart
osmium tags-filter raw/baku.osm.pbf r/route=bus,trolleybus,minibus,share_taxi r/route_master=bus -o raw/bus.osm.pbf --overwrite
osmium cat raw/bus.osm.pbf -f opl -o raw/bus.opl --overwrite
node scripts/build_bus_osm.mjs raw/bus.opl data/bus_routes_osm.json
# streets, footpaths, crossings and signals (lanes, one-way; tunnels dropped)
# (south to 40.29: the strip with Bibiheybat; the buildings' Overpass box above stops at 40.33, see south_strip.mjs)
osmium extract -b 49.76,40.29,50.02,40.46 raw/baku.osm.pbf -o raw/city.osm.pbf --overwrite -s complete_ways
osmium tags-filter raw/city.osm.pbf w/highway n/highway=crossing,traffic_signals -o raw/highways.osm.pbf --overwrite
osmium export raw/highways.osm.pbf -f geojsonseq -a type,id -o raw/highways.geojsonseq --overwrite
node scripts/build_roads.mjs raw/highways.geojsonseq data/roads.json
# buildings and greenery of the strip south of the Overpass box (40.29-40.33: Bibiheybat), from this extract
node scripts/south_strip.mjs raw/baku.osm.pbf raw/osm_detail_south.json
node scripts/build_detail.mjs raw/osm_detail_south.json raw/south_buildings.json raw/south_green.json raw/gba_baku.json raw/south_gba.json
node scripts/drop_temporary.mjs raw/south_buildings.json raw/south_gba.json
node scripts/merge_south.mjs raw/south_buildings.json raw/south_green.json raw/south_gba.json
node scripts/build_oil_tanks.mjs # the Black City's tanks, refinery units and sheds, traced on imagery
# fountains (basins and points)
osmium tags-filter raw/city.osm.pbf nwr/amenity=fountain -o raw/fountains.osm.pbf --overwrite
osmium export raw/fountains.osm.pbf -f geojson -a type,id -o raw/fountains.geojson --overwrite
node scripts/build_fountains.mjs raw/fountains.geojson data/fountains.json scripts/fountain_extra.json
# statues, busts and memorials (forms and sizes from scripts/monument_specs.json)
osmium tags-filter raw/city.osm.pbf n/historic=memorial,monument n/tourism=artwork n/man_made=obelisk -o raw/monuments.osm.pbf --overwrite
osmium export raw/monuments.osm.pbf -f geojson -a type,id -o raw/monuments.geojson --overwrite
node scripts/build_monuments.mjs raw/monuments.geojson data/roads.json scripts/monument_specs.json data/monuments.json
# park furniture, playgrounds, pitches, outdoor gyms, hedges and park outlines
osmium tags-filter raw/city.osm.pbf nwr/amenity=bench,waste_basket,drinking_water n/highway=street_lamp nwr/leisure=playground,pitch,fitness_station,park,garden w/barrier=hedge wr/natural=water -o raw/park_detail.osm.pbf --overwrite
osmium export raw/park_detail.osm.pbf -f geojson -a type,id -o raw/park_detail.geojson --overwrite
node scripts/build_park_detail.mjs raw/park_detail.geojson data/park_detail.json data/water.json
osmium tags-filter raw/baku.osm.pbf w/railway=rail r/route=train -o raw/rail.osm.pbf --overwrite
osmium cat raw/rail.osm.pbf -f opl -o raw/rail.opl --overwrite
node scripts/build_rail.mjs raw/rail.opl data/rail.json
osmium getid -r raw/baku.osm.pbf w249204041 w1375055417 r19380164 n2632141262 n3745028382 w901738189 w299418016 w357399633 w152193991 w997697649 w153131528 r2864616 w674677959 w687226634 w687226633 w178464252 w178464250 w1124802925 w178464251 w1124802926 w1124802924 w732972138 w152301644 w399442046 w387570161 w387570160 w1312434909 w1312434907 w152192792 w152192493 w1376705837 w356483868 w174900792 w299418024 w337131956 -o raw/landmarks.osm.pbf --overwrite
osmium export raw/landmarks.osm.pbf -f geojson -a type,id -o raw/landmarks.geojson --overwrite
node scripts/build_landmarks.mjs raw/landmarks.geojson data/landmarks.json
# Piers and breakwaters (platforms under buildings on piers)
osmium tags-filter raw/baku.osm.pbf wr/man_made=pier,breakwater,groyne -o raw/piers.osm.pbf --overwrite
osmium export raw/piers.osm.pbf -f geojson -o raw/piers.geojson --overwrite
node scripts/build_piers.mjs raw/piers.geojson data/piers.json
# Old City walls (its outline traces them), mosques, Carpet Museum
osmium tags-filter raw/baku.osm.pbf nwr/barrier=city_wall w/wikidata=Q344569 w/roof:shape=pyramidal "w/name=Koroğlu metro stansiyası" wr/building=mosque wr/amenity=place_of_worship wr/museum=carpet_museum -o raw/city_detail.osm.pbf --overwrite
osmium export raw/city_detail.osm.pbf -f geojson -o raw/city_detail.geojson --overwrite
# streets and footpaths around the Old City: where they cross its wall are the gates
osmium extract -b 49.828,40.362,49.840,40.370 raw/baku.osm.pbf -o raw/oldcity.osm.pbf --overwrite
osmium tags-filter raw/oldcity.osm.pbf w/highway -o raw/oldcity_ways.osm.pbf --overwrite
osmium export raw/oldcity_ways.osm.pbf -f geojson -o raw/oldcity_ways.geojson --overwrite
node scripts/build_city_detail.mjs raw/city_detail.geojson data/city_detail.json raw/oldcity_ways.geojson
# sightseeing stops re-modelled from photos: their OSM outlines and points (adds `sights` to city_detail.json)
osmium getid -r raw/baku.osm.pbf w152190848 w152191003 w152809510 w174900792 w211468839 w273101274 w299450008 w357033239 w387070885 w249230198 n4432864367 n4452302341 n4618962458 n4827120023 w153876715 w170047092 w152184311 w25359715 w152190583 w174900796 w179120750 n3745104603 n4417690790 w249004049 w25402557 -o raw/sights.osm.pbf --overwrite
osmium export raw/sights.osm.pbf -f geojson -a type,id -o raw/sights.geojson --overwrite
node scripts/build_sight_detail.mjs raw/sights.geojson data/buildings.json data/city_detail.json
