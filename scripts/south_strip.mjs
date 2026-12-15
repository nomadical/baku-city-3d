// The strip south of the city's first extract (lat 40.29-40.33: Bibiheybat, the mosque and the cliff
// villages above the coast road), added to the buildings and greenery built from raw/osm_detail.json.
// That file was one Overpass download for lat >= 40.33; this reads the same kinds of features from the
// Geofabrik extract instead (raw/baku.osm.pbf, needs osmium) and keeps those whose centre lies south of
// 40.33, so nothing the first extract already holds comes in twice.
//   node scripts/south_strip.mjs raw/baku.osm.pbf raw/osm_detail_south.json
// then build_detail.mjs on it into separate files and merge them (see fetch_osm.sh).
import fs from 'node:fs'
import { execFileSync } from 'node:child_process'

const [pbf, out] = process.argv.slice(2)
const BOX = [49.76, 40.29, 50.02, 40.33], EDGE = 40.33 // the first extract's southern edge
const tmp = fs.mkdtempSync('/tmp/south-')
const sh = (...a) => execFileSync('osmium', a, { stdio: ['ignore', 'pipe', 'inherit'], maxBuffer: 1 << 30 })
sh('extract', '-b', BOX.join(','), pbf, '-o', `${tmp}/s.osm.pbf`, '--overwrite', '-s', 'complete_ways')
sh('tags-filter', `${tmp}/s.osm.pbf`, 'wr/building', 'w/leisure=park,garden', 'w/landuse=grass,forest,recreation_ground,village_green,cemetery,meadow',
	'r/leisure=park', 'n/natural=tree', 'w/natural=tree_row', '-o', `${tmp}/f.osm.pbf`, '--overwrite')
const lines = sh('export', `${tmp}/f.osm.pbf`, '-f', 'geojsonseq', '-a', 'type,id').toString().split('\n')
fs.rmSync(tmp, { recursive: true })

const geom = ring => ring.map(([lon, lat]) => ({ lat, lon }))
const mean = P => P.reduce((s, p) => s + p[1], 0) / P.length
// osmium exports a closed way twice, as a line and as an area: keyed by type and id, the area wins
const byId = new Map()
for (const l of lines) {
	if (!l.trim()) continue
	const f = JSON.parse(l.replace(/^\x1e/, '')), g = f.geometry, p = f.properties
	const tags = Object.fromEntries(Object.entries(p).filter(([k]) => !k.startsWith('@')))
	const type = p['@type'], id = p['@id']
	if (g.type === 'Point') { if (g.coordinates[1] < EDGE) byId.set(`n${id}`, { type: 'node', id, tags, lat: g.coordinates[1], lon: g.coordinates[0] }); continue }
	if (g.type === 'LineString') { if (mean(g.coordinates) < EDGE && !byId.has(`${type}${id}`)) byId.set(`${type}${id}`, { type: 'way', id, tags, geometry: geom(g.coordinates) }); continue }
	const polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : []
	if (!polys.length || mean(polys[0][0]) >= EDGE) continue
	if (type === 'way' && polys.length === 1 && polys[0].length === 1) byId.set(`${type}${id}`, { type: 'way', id, tags, geometry: geom(polys[0][0]) })
	else byId.set(`${type}${id}`, { type: 'relation', id, tags, members: polys.flatMap(P => P.map((r, i) => ({ type: 'way', role: i ? 'inner' : 'outer', geometry: geom(r) }))) })
}
const elements = [...byId.values()]
fs.writeFileSync(out, JSON.stringify({ elements }))
const n = k => elements.filter(e => e.tags[k]).length
console.log('south strip:', elements.length, 'features;', n('building'), 'buildings,', n('leisure') + n('landuse'), 'green,', n('natural'), 'trees')
