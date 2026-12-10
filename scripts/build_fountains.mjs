// OSM fountains (amenity=fountain) -> data/fountains.json: basins (mapped outlines) and points (round
// basins of an assumed size; a point inside a mapped basin marks a jet in it instead).
// usage: node scripts/build_fountains.mjs raw/fountains.geojson data/fountains.json
import fs from 'fs'
const [inp, out] = process.argv.slice(2)
const r6 = v => +v.toFixed(6)
const basins = [], points = []
for (const f of JSON.parse(fs.readFileSync(inp)).features) {
	const g = f.geometry
	if (g.type === 'Point') points.push(g.coordinates.map(r6))
	else if (g.type === 'Polygon') basins.push({ r: g.coordinates[0].map(p => p.map(r6)) })
	else if (g.type === 'MultiPolygon') for (const poly of g.coordinates) basins.push({ r: poly[0].map(p => p.map(r6)) })
}
fs.writeFileSync(out, JSON.stringify({ source: 'OpenStreetMap contributors (ODbL)', basins, points }))
console.log('fountain basins', basins.length, 'points', points.length, 'bytes', fs.statSync(out).size)
