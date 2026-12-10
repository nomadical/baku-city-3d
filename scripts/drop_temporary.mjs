// drop_temporary.mjs — remove buildings that are not really there from data/buildings.json and
// data/buildings_gba.json: anything whose centroid lies inside one of the CLEAR areas; and correct a few
// heights that came out wrong, or mark glass buildings (HEIGHT).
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

// heights that come out wrong: OSM buildings without height tags that took a GlobalBuildingAtlas estimate,
// matched by the first vertex of their outline
const HEIGHT = [
	// Port Baku Mall (w286020273): untagged, GBA gives it 48 m, the height of the apartment block it
	// interlocks with, so the two read as one slab. It is a 3-storey mall (the sibling outline w152991868
	// by the South Tower is tagged 3 levels).
	{ name: 'Port Baku Mall', at: [49.859392, 40.37511], n: 24, h: 16 },
	// SOCAR Tower annex (w357399623): the 6-storey podium at the tower's foot is a glass building; g marks it
	// for the curtain-wall facade (otherwise only towers of 45 m and more get one)
	{ name: 'SOCAR Tower annex', at: [49.883219, 40.4057], n: 24, g: 1 },
]

const [osmPath, gbaPath] = process.argv.slice(2)
const osm = JSON.parse(fs.readFileSync(osmPath, 'utf8'))
const n0 = osm.buildings.length
osm.buildings = osm.buildings.filter(b => {
	const P = b.r.slice(0, -1), c = P.reduce((a, p) => [a[0] + p[0] / P.length, a[1] + p[1] / P.length], [0, 0])
	return !cleared(c)
})
let fixed = 0
for (const b of osm.buildings) for (const f of HEIGHT) {
	if (b.r.length !== f.n || b.r[0][0] !== f.at[0] || b.r[0][1] !== f.at[1]) continue
	if (f.h && b.h !== f.h) { b.h = f.h; fixed++ }
	if (f.g && !b.g) { b.g = 1; fixed++ }
}
fs.writeFileSync(osmPath, JSON.stringify(osm))
console.log('OSM buildings dropped:', n0 - osm.buildings.length, '· buildings fixed:', fixed)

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
