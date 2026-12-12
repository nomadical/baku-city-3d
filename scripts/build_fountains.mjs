// OSM fountains (amenity=fountain) -> data/fountains.json: basins (mapped outlines) and points (round
// basins of an assumed size; a point inside a mapped basin marks a jet in it instead).
// Fountains OSM lacks come from scripts/fountain_extra.json (traced from aerial imagery): round basins
// with a radius, and rectangular basins (still pools when jets is false).
// usage: node scripts/build_fountains.mjs raw/fountains.geojson data/fountains.json [scripts/fountain_extra.json]
import fs from 'fs'
const [inp, out, extraPath] = process.argv.slice(2)
const r6 = v => +v.toFixed(6)
const basins = [], points = []
for (const f of JSON.parse(fs.readFileSync(inp)).features) {
	const g = f.geometry
	if (g.type === 'Point') points.push(g.coordinates.map(r6))
	else if (g.type === 'Polygon') basins.push({ r: g.coordinates[0].map(p => p.map(r6)) })
	else if (g.type === 'MultiPolygon') for (const poly of g.coordinates) basins.push({ r: poly[0].map(p => p.map(r6)) })
}
if (extraPath) {
	const ex = JSON.parse(fs.readFileSync(extraPath))
	const KX = Math.cos(40.375 * Math.PI / 180) * 111320, KY = 110540
	for (const p of ex.points || []) points.push([...p.at.map(r6), p.r])
	for (const q of ex.circles || []) {
		const ring = []
		for (let i = 0; i <= 48; i++) { const a = (i % 48) / 48 * Math.PI * 2, r = q.lobes ? q.r * (0.75 + 0.25 * Math.cos(q.lobes * a)) : q.r; ring.push([r6(q.at[0] + Math.cos(a) * r / KX), r6(q.at[1] + Math.sin(a) * r / KY)]) }
		basins.push({ r: ring })
		for (let i = 0; i < (q.jets || 0); i++) { const a = (q.lobes ? i : i + 0.5) / q.jets * Math.PI * 2; points.push([r6(q.at[0] + Math.cos(a) * q.r * 0.7 / KX), r6(q.at[1] + Math.sin(a) * q.r * 0.7 / KY), 0, 1.6]) }
	}
	for (const q of ex.rects || []) {
		const a = (q.rot || 0) * Math.PI / 180, c = Math.cos(a), s = Math.sin(a), ring = []
		for (const [u, w] of [[-1, -1], [1, -1], [1, 1], [-1, 1], [-1, -1]]) {
			const x = u * q.w / 2, y = w * q.d / 2 // metres east, north
			ring.push([r6(q.at[0] + (x * c - y * s) / KX), r6(q.at[1] + (x * s + y * c) / KY)])
		}
		basins.push(q.jets === false ? { r: ring, still: 1 } : { r: ring })
	}
}
fs.writeFileSync(out, JSON.stringify({ source: 'OpenStreetMap contributors (ODbL)', basins, points }))
console.log('fountain basins', basins.length, 'points', points.length, 'bytes', fs.statSync(out).size)
