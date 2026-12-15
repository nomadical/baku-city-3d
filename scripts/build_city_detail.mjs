// City detail -> data/city_detail.json: the Old City's fortress walls (its outline, w152190481, plus
// barrier=city_wall such as the Shirvanshahs' Palace enclosure), mosques (one point each, the
// renderer puts a dome and a minaret on the building there), the Carpet Museum's outline and glass
// pyramids (roof:shape=pyramidal on glass buildings, and Koroğlu station).
// Input: GeoJSON from `osmium export` of wikidata=Q344569 (İçərişəhər), barrier=city_wall, building=mosque, amenity=place_of_worship
// and museum=carpet_museum (see fetch_osm.sh).
import fs from 'fs'
const [,, inp, out, waysInp] = process.argv // waysInp: optional, highways around the Old City (for gates)
const r6 = v => +v.toFixed(6)
const BB = { s: 40.25, n: 40.5, w: 49.7, e: 50.1 }
const inBB = ([lon, lat]) => lat > BB.s && lat < BB.n && lon > BB.w && lon < BB.e
const centroid = r => { const n = r.length - (r.length > 1 && r[0][0] === r.at(-1)[0] && r[0][1] === r.at(-1)[1] ? 1 : 0); return r.slice(0, n).reduce((a, p) => [a[0] + p[0] / n, a[1] + p[1] / n], [0, 0]) }
const outer = g => g.type === 'Polygon' ? g.coordinates[0] : g.type === 'MultiPolygon' ? g.coordinates[0][0] : null

// The outline follows the whole medieval circuit, but only the north and west walls still stand: the
// seaward south and east walls came down in the 19th century, and the Maiden Tower now stands in the
// open. Keep the arc between the two ends of the surviving wall (aerial imagery): the north-east
// corner past the Double Gates, and the south-west corner below the Old City's lower gate. The
// centroid of the whole circuit stays with the arc, so the renderer still knows which side is outside.
const WALL_ENDS = [[49.836804, 40.368772], [49.832644, 40.364289]], MAIDEN = [49.83716, 40.36613]
function survivingWall(ring) {
	const R = ring.length > 1 && ring[0][0] === ring.at(-1)[0] && ring[0][1] === ring.at(-1)[1] ? ring.slice(0, -1) : ring
	const near = q => R.reduce((b, p, i) => (Math.hypot(p[0] - q[0], p[1] - q[1]) < Math.hypot(R[b][0] - q[0], R[b][1] - q[1]) ? i : b), 0)
	const [a, b] = WALL_ENDS.map(near), m = near(MAIDEN)
	const arc = (i, j) => { const out = []; for (let k = i; ; k = (k + 1) % R.length) { out.push(R[k]); if (k === j) return out } }
	const c = centroid(R).map(r6)
	// of the two arcs between the ends, keep the one away from the Maiden Tower
	const ab = arc(a, b), keep = ab.some(p => p === R[m]) ? arc(b, a) : ab
	return { k: 'fortress', p: keep, c }
}
const walls = [], mosques = [], pyramids = [], seen = new Set()
let carpet = null
for (const f of JSON.parse(fs.readFileSync(inp)).features) {
	const t = f.properties, g = f.geometry
	// the Old City's fortress walls are not mapped as walls; its neighbourhood outline traces them
	const oldCity = t.wikidata === 'Q344569' && t.place
	if (t.barrier === 'city_wall' || oldCity) {
		// k: 'fortress' = the Old City's outer wall with bastions; 'enclosure' = a plain inner wall
		// (the Shirvanshahs' Palace is the one barrier=city_wall in town)
		if (oldCity && outer(g)) { walls.push(survivingWall(outer(g).map(p => p.map(r6)))); continue }
		// closed walls come out both as a line and as an area: keep the line
		if (g.type === 'LineString' && g.coordinates.some(inBB)) walls.push({ k: 'enclosure', p: g.coordinates.map(p => p.map(r6)) })
		continue
	}
	// glass pyramids (İçərişəhər metro's Louvre-style entrance): pyramidal roof, glass building; Koroğlu
	// station gets the same entrance (OSM has only its triangular building outline, untagged)
	const pyramidal = t['roof:shape'] === 'pyramidal' && (t['building:material'] === 'glass' || t['roof:material'] === 'glass')
	if (pyramidal || t.building && t.name === 'Koroğlu metro stansiyası') {
		if (outer(g) && outer(g).some(inBB)) pyramids.push({ r: outer(g).map(p => p.map(r6)), h: t.height ? parseFloat(t.height) : null })
		continue
	}
	// the Carpet Museum is Tural C.'s 3D Warehouse model now (data/warehouse.json): no drawn carpet
	if (t.museum === 'carpet_museum') continue
	const muslim = t.building === 'mosque' || t.religion === 'muslim'
	if (!muslim) continue
	const p = g.type === 'Point' ? g.coordinates : outer(g) ? centroid(outer(g)) : null
	if (!p || !inBB(p)) continue
	const key = p.map(v => v.toFixed(4)).join()
	if (seen.has(key)) continue
	seen.add(key)
	mosques.push(p.map(r6))
}
// gates: where a street or footpath crosses the fortress wall (OSM has no gate geometry on the wall
// itself); crossings closer than 12 m along the wall count as one gate
const gates = []
if (waysInp) {
	const cross = (a, b, c, d) => {
		const cr = (o, p, q) => (p[0] - o[0]) * (q[1] - o[1]) - (p[1] - o[1]) * (q[0] - o[0])
		const d1 = cr(c, d, a), d2 = cr(c, d, b), d3 = cr(a, b, c), d4 = cr(a, b, d)
		if ((d1 > 0) === (d2 > 0) || (d3 > 0) === (d4 > 0)) return null
		const t = d1 / (d1 - d2)
		return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
	}
	const M = 111320 * Math.cos(40.37 * Math.PI / 180), N = 110540
	const near = (p, q) => Math.hypot((p[0] - q[0]) * M, (p[1] - q[1]) * N) < 12
	const skip = new Set(['motorway', 'trunk', 'primary', 'secondary', 'proposed', 'construction', 'corridor'])
	for (const w of walls.filter(w => w.k === 'fortress')) {
		for (const f of JSON.parse(fs.readFileSync(waysInp, 'utf8')).features) {
			if (f.geometry.type !== 'LineString' || skip.has(f.properties.highway) || f.properties.tunnel || f.properties.bridge) continue
			const P = f.geometry.coordinates
			for (let i = 0; i < P.length - 1; i++)
				for (let j = 0; j < w.p.length - 1; j++) {
					const x = cross(P[i], P[i + 1], w.p[j], w.p[j + 1])
					if (x && !gates.some(g => near(g, x))) gates.push(x.map(r6))
				}
		}
	}
}
fs.writeFileSync(out, JSON.stringify({ source: 'OpenStreetMap contributors (ODbL)', walls, mosques, carpet, pyramids, gates }))
console.log('city detail: walls', walls.length, 'mosques', mosques.length, 'carpet museum', !!carpet, 'glass pyramids', pyramids.length, 'gates', gates.length)
