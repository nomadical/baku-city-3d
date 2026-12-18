// No houses in parks. scripts/build_detail.mjs drops satellite-traced (GBA) footprints only inside
// leisure=park/garden of 1 ha or more; this clears the rest:
// - park outlines: every leisure=park/garden (data/park_detail.json), and the groves OSM maps as
//   landuse=forest in town (data/green.json k 1, under 30 ha: the Philharmonic Garden is one)
// - GBA footprints (data/buildings_gba.json) whose centre or half its corners are in one: all of them (kiosks, tents, fountain
//   basins and crowns read as roofs)
// - OSM buildings (data/buildings.json) likewise, if small and low (under 300 m², 8 m):
//   kiosks, toilets, sheds; theatres, museums and the like stay
//   node scripts/clear_parks.mjs   (after any rebuild of data/buildings*.json; then node scripts/pack_data.mjs)
import fs from 'fs'

const LAT0 = 40.375, KX = Math.cos(LAT0 * Math.PI / 180) * 111320, KY = 110540
const inside = ([x, y], R) => { let s = false; for (let i = 0, j = R.length - 1; i < R.length; j = i++) { const [xi, yi] = R[i], [xj, yj] = R[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) s = !s } return s }
const area = R => { let a = 0; for (let i = 0, j = R.length - 1; i < R.length; j = i++) a += (R[j][0] - R[i][0]) * KX * (R[j][1] + R[i][1]) * KY / 2; return Math.abs(a) }
const centre = R => R.reduce((s, p) => [s[0] + p[0] / R.length, s[1] + p[1] / R.length], [0, 0])

const rings = [
	...JSON.parse(fs.readFileSync('data/park_detail.json')).parks,
	...JSON.parse(fs.readFileSync('data/green.json')).parks.filter(p => p.k === 1 && area(p.r) < 300000).map(p => p.r),
]
const box = rings.map(R => { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const [x, y] of R) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y) } return [x0, y0, x1, y1] })
const inAny = p => rings.some((R, i) => p[0] >= box[i][0] && p[0] <= box[i][2] && p[1] >= box[i][1] && p[1] <= box[i][3] && inside(p, R))

// centre in a park, or half its corners (a kiosk on the park's edge)
const inPark = R => inAny(centre(R)) || R.filter(inAny).length * 2 >= R.length

const G = JSON.parse(fs.readFileSync('data/buildings_gba.json', 'utf8')), [cx, cy] = G.center, q = G.q
const g0 = G.buildings.length
G.buildings = G.buildings.filter(a => {
	let x = a[1], y = a[2]
	const R = [[cx + x * q, cy + y * q]]
	for (let i = 3; i < a.length; i += 2) { x += a[i]; y += a[i + 1]; R.push([cx + x * q, cy + y * q]) }
	return !inPark(R)
})
fs.writeFileSync('data/buildings_gba.json', JSON.stringify(G))

const O = JSON.parse(fs.readFileSync('data/buildings.json', 'utf8')), o0 = O.buildings.length
O.buildings = O.buildings.filter(b => {
	const R = b.r.slice(0, -1)
	return b.h >= 8 || area(R) >= 300 || !inPark(R)
})
fs.writeFileSync('data/buildings.json', JSON.stringify(O))
console.log(`dropped ${g0 - G.buildings.length} GBA and ${o0 - O.buildings.length} OSM footprints in parks`)
