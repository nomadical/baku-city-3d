// The satellite-traced houses (data/buildings_gba.json) include the roofs over some metro entrances: a low
// box drawn over the stairs of data/metro_entrances.json. Drop any small, low footprint (under 400 m², 6 m)
// that an underpass flight runs into; the entrance's own canopy stands there instead.
//   node scripts/clear_metro_canopies.mjs   (after any rebuild of data/buildings_gba.json)
import fs from 'fs'

const LAT0 = 40.375, KX = Math.cos(LAT0 * Math.PI / 180) * 111320, KY = 110540
const E = JSON.parse(fs.readFileSync('data/metro_entrances.json')).entrances.filter(e => e.k === 'stair')
const X = JSON.parse(fs.readFileSync('data/buildings_gba.json', 'utf8')), [cx, cy] = X.center, q = X.q
const inside = ([x, y], R) => { let s = false; for (let i = 0, j = R.length - 1; i < R.length; j = i++) { const [xi, yi] = R[i], [xj, yj] = R[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) s = !s } return s }
const area = R => { let a = 0; for (let i = 0, j = R.length - 1; i < R.length; j = i++) a += (R[j][0] - R[i][0]) * KX * (R[j][1] + R[i][1]) * KY / 2; return Math.abs(a) }
// points along each flight, from just before its open end to just past its far end
const P = E.flatMap(e => [-1, 1, 3, 5, 7].map(t => [e.lon + Math.sin(e.a) * t / KX, e.lat - Math.cos(e.a) * t / KY]))
const n0 = X.buildings.length
X.buildings = X.buildings.filter(a => {
	if (a[0] > 60) return true // height in dm
	let x = a[1], y = a[2]
	const R = [[cx + x * q, cy + y * q]]
	for (let i = 3; i < a.length; i += 2) { x += a[i]; y += a[i + 1]; R.push([cx + x * q, cy + y * q]) }
	if (!P.some(p => Math.abs(p[0] - R[0][0]) < 0.002 && Math.abs(p[1] - R[0][1]) < 0.002 && inside(p, R))) return true
	return area(R) >= 400
})
fs.writeFileSync('data/buildings_gba.json', JSON.stringify(X))
console.log(`dropped ${n0 - X.buildings.length} footprints over metro stairs`)
