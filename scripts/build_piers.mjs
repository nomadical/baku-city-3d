// Piers and breakwaters -> data/piers.json. Areas become platforms, lines become 6 m wide walkways.
// Input: GeoJSON from `osmium export` of man_made=pier|breakwater|groyne (see fetch_osm.sh).
import fs from 'fs'
const [,, inp, out] = process.argv
const r6 = v => +v.toFixed(6)
const BB = { s: 40.25, n: 40.5, w: 49.7, e: 50.1 }
const inBB = ([lon, lat]) => lat > BB.s && lat < BB.n && lon > BB.w && lon < BB.e
const areas = [], lines = []
for (const f of JSON.parse(fs.readFileSync(inp)).features) {
	const g = f.geometry, kind = f.properties.man_made
	if (!kind) continue
	if (g.type === 'MultiPolygon') for (const poly of g.coordinates) { if (poly[0].some(inBB)) areas.push(poly[0].map(p => p.map(r6))) }
	else if (g.type === 'Polygon') { if (g.coordinates[0].some(inBB)) areas.push(g.coordinates[0].map(p => p.map(r6))) }
	else if (g.type === 'LineString' && g.coordinates.some(inBB)) lines.push({ p: g.coordinates.map(p => p.map(r6)), w: kind === 'pier' ? 6 : 8 })
}
fs.writeFileSync(out, JSON.stringify({ source: 'OpenStreetMap contributors (ODbL)', areas, lines }))
console.log('piers: areas', areas.length, 'lines', lines.length)
