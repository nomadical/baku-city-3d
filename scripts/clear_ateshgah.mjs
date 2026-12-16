// Ateşgah's ring of cells is drawn by src/outlyingSights.mjs: the houses GlobalBuildingAtlas and OSM trace
// over it (centroid inside the courtyard, or within the 8.5 m depth of the cells round it, + 1 m) go.
//   node scripts/clear_ateshgah.mjs data/buildings.json data/buildings_gba.json
import fs from 'node:fs'
const COURT = [[50.0087492, 40.4156705], [50.0087939, 40.4153589], [50.0086575, 40.4152688], [50.0083005, 40.4155097], [50.0084288, 40.4156315]]
const KX = Math.cos(40.375 * Math.PI / 180) * 111320, KY = 110540
const m = ([lon, lat]) => [lon * KX, lat * KY], C = COURT.map(m)
const inside = ([x, y]) => { let s = false; for (let i = 0, j = C.length - 1; i < C.length; j = i++) { const [xi, yi] = C[i], [xj, yj] = C[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) s = !s } return s }
const dist = ([x, y]) => Math.min(...C.map((p, i) => { const q = C[(i + 1) % C.length], dx = q[0] - p[0], dy = q[1] - p[1], t = Math.max(0, Math.min(1, ((x - p[0]) * dx + (y - p[1]) * dy) / (dx * dx + dy * dy))); return Math.hypot(x - p[0] - dx * t, y - p[1] - dy * t) }))
const on = c => { const p = m(c); return inside(p) || dist(p) < 9.5 }
const [osmPath, gbaPath] = process.argv.slice(2)
const B = JSON.parse(fs.readFileSync(osmPath, 'utf8')), n0 = B.buildings.length
B.buildings = B.buildings.filter(b => { const r = b.r.slice(0, -1); return !on([r.reduce((a, p) => a + p[0], 0) / r.length, r.reduce((a, p) => a + p[1], 0) / r.length]) })
fs.writeFileSync(osmPath, JSON.stringify(B))
const G = JSON.parse(fs.readFileSync(gbaPath, 'utf8')), g0 = G.buildings.length, q = G.q, [c0, c1] = G.center
// packed: [height dm, x0, y0, dx, dy, ...] in q-degree steps from the centre
G.buildings = G.buildings.filter(r => {
	let x = r[1], y = r[2], sx = x, sy = y, n = 1
	for (let i = 3; i + 1 < r.length; i += 2) { x += r[i]; y += r[i + 1]; sx += x; sy += y; n++ }
	return !on([c0 + sx / n * q, c1 + sy / n * q])
})
fs.writeFileSync(gbaPath, JSON.stringify(G))
console.log('Ateşgah: OSM buildings dropped', n0 - B.buildings.length, '· GBA houses dropped', g0 - G.buildings.length)
