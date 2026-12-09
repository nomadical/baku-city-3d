// City detail -> data/city_detail.json: the Old City's fortress walls (its outline, w152190481, plus
// barrier=city_wall such as the Shirvanshahs' Palace enclosure), mosques (one point each, the
// renderer puts a dome and a minaret on the building there), the Carpet Museum's outline and glass
// pyramids (roof:shape=pyramidal on glass buildings).
// Input: GeoJSON from `osmium export` of wikidata=Q344569 (İçərişəhər), barrier=city_wall, building=mosque, amenity=place_of_worship
// and museum=carpet_museum (see fetch_osm.sh).
import fs from 'fs'
const [,, inp, out] = process.argv
const r6 = v => +v.toFixed(6)
const BB = { s: 40.25, n: 40.5, w: 49.7, e: 50.1 }
const inBB = ([lon, lat]) => lat > BB.s && lat < BB.n && lon > BB.w && lon < BB.e
const centroid = r => { const n = r.length - (r.length > 1 && r[0][0] === r.at(-1)[0] && r[0][1] === r.at(-1)[1] ? 1 : 0); return r.slice(0, n).reduce((a, p) => [a[0] + p[0] / n, a[1] + p[1] / n], [0, 0]) }
const outer = g => g.type === 'Polygon' ? g.coordinates[0] : g.type === 'MultiPolygon' ? g.coordinates[0][0] : null

const walls = [], mosques = [], pyramids = [], seen = new Set()
let carpet = null
for (const f of JSON.parse(fs.readFileSync(inp)).features) {
	const t = f.properties, g = f.geometry
	// the Old City's fortress walls are not mapped as walls; its neighbourhood outline traces them
	const oldCity = t.wikidata === 'Q344569' && t.place
	if (t.barrier === 'city_wall' || oldCity) {
		// k: 'fortress' = the Old City's outer wall with bastions; 'enclosure' = a plain inner wall
		// (the Shirvanshahs' Palace is the one barrier=city_wall in town)
		if (oldCity && outer(g)) { walls.push({ k: 'fortress', p: outer(g).map(p => p.map(r6)) }); continue }
		// closed walls come out both as a line and as an area: keep the line
		if (g.type === 'LineString' && g.coordinates.some(inBB)) walls.push({ k: 'enclosure', p: g.coordinates.map(p => p.map(r6)) })
		continue
	}
	// glass pyramids (İçərişəhər metro's Louvre-style entrance): pyramidal roof, glass building
	if (t['roof:shape'] === 'pyramidal' && (t['building:material'] === 'glass' || t['roof:material'] === 'glass')) {
		if (outer(g) && outer(g).some(inBB)) pyramids.push({ r: outer(g).map(p => p.map(r6)), h: t.height ? parseFloat(t.height) : null })
		continue
	}
	if (t.museum === 'carpet_museum') { if (outer(g)) carpet = outer(g).map(p => p.map(r6)); continue }
	const muslim = t.building === 'mosque' || t.religion === 'muslim'
	if (!muslim) continue
	const p = g.type === 'Point' ? g.coordinates : outer(g) ? centroid(outer(g)) : null
	if (!p || !inBB(p)) continue
	const key = p.map(v => v.toFixed(4)).join()
	if (seen.has(key)) continue
	seen.add(key)
	mosques.push(p.map(r6))
}
fs.writeFileSync(out, JSON.stringify({ source: 'OpenStreetMap contributors (ODbL)', walls, mosques, carpet, pyramids }))
console.log('city detail: walls', walls.length, 'mosques', mosques.length, 'carpet museum', !!carpet, 'glass pyramids', pyramids.length)
