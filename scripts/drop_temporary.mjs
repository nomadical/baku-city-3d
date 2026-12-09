// drop_temporary.mjs — remove buildings that are not really there from data/buildings.json and
// data/buildings_gba.json: anything whose centroid lies inside one of the CLEAR areas.
//
//   node scripts/drop_temporary.mjs data/buildings.json data/buildings_gba.json
//
// Freedom Square and Neftchilar Avenue in front of the House of Government: OSM (and the satellite
// footprints) carry the Baku City Circuit's temporary F1 pit garages and stands, traced from imagery
// taken during a race. The square is open the rest of the year.
import fs from 'node:fs'

const CLEAR = [
	{ name: 'Freedom Square (F1 pit lane)', ring: [[49.8511, 40.372949], [49.854549, 40.374121], [49.855554, 40.37238], [49.852106, 40.371208]] },
	// satellite footprints that cut the House of Government and its podium into separate houses
	// (GBA only: the OSM outline there is the building itself)
	{ name: 'House of Government', gbaOnly: true, ring: [[49.851576, 40.373867], [49.853343, 40.374468], [49.853709, 40.373835], [49.851941, 40.373234]] },
]

function pointInRing([x, y], ring) {
	let inside = false
	for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
		const [xi, yi] = ring[i], [xj, yj] = ring[j]
		if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
	}
	return inside
}
const cleared = (c, gba = false) => CLEAR.some(a => (gba || !a.gbaOnly) && pointInRing(c, a.ring))

const [osmPath, gbaPath] = process.argv.slice(2)
const osm = JSON.parse(fs.readFileSync(osmPath, 'utf8'))
const n0 = osm.buildings.length
osm.buildings = osm.buildings.filter(b => {
	const P = b.r.slice(0, -1), c = P.reduce((a, p) => [a[0] + p[0] / P.length, a[1] + p[1] / P.length], [0, 0])
	return !cleared(c)
})
fs.writeFileSync(osmPath, JSON.stringify(osm))
console.log('OSM buildings dropped:', n0 - osm.buildings.length)

if (gbaPath) {
	const gba = JSON.parse(fs.readFileSync(gbaPath, 'utf8')), [cx, cy] = gba.center, q = gba.q
	const g0 = gba.buildings.length
	gba.buildings = gba.buildings.filter(a => {
		let x = 0, y = 0, sx = 0, sy = 0, n = 0
		for (let i = 1; i < a.length; i += 2) { x += a[i]; y += a[i + 1]; sx += x; sy += y; n++ }
		return !cleared([cx + sx / n * q, cy + sy / n * q], true)
	})
	fs.writeFileSync(gbaPath, JSON.stringify(gba))
	console.log('GBA houses dropped:', g0 - gba.buildings.length)
}
