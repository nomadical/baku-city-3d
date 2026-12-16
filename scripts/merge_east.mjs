// The east edge (50.00-50.025°E: Bülbülə, Qaraçuxur's east, towards the Absheron side): the first GBA tile
// (e045_n45_e050_n40) stops at 50°E, so the city's last ~2 km had only OSM's few outlines there, at guessed
// heights. Its neighbour, e050_n45_e055_n40, from the same Hugging Face releases (see clip_gba.mjs):
//   node --max-old-space-size=8192 scripts/clip_gba.mjs raw/gba_e050 raw/gba_e050/clip.json
//   node --max-old-space-size=8192 scripts/build_detail.mjs raw/osm_detail.json <tmp>/b.json <tmp>/g.json raw/gba_e050/clip.json <tmp>/x.json
//   node scripts/merge_east.mjs <tmp>/b.json <tmp>/x.json
//   node scripts/drop_temporary.mjs data/buildings.json data/buildings_gba.json   (vehicles, houses across roads)
// Adds the footprints OSM lacks to data/buildings_gba.json (skipping any an existing house already covers),
// and gives untagged OSM buildings east of 50°E their satellite height in place of the footprint guess.
import fs from 'node:fs'
const [sb, sx] = process.argv.slice(2), EDGE = 50.0
const key = r => r.slice(0, -1).map(p => p.join(',')).sort().join(';')

// OSM buildings: the build with the east tile differs only in the heights it found there
const B = JSON.parse(fs.readFileSync('data/buildings.json', 'utf8'))
const fresh = new Map(JSON.parse(fs.readFileSync(sb, 'utf8')).buildings.map(b => [key(b.r), b.h]))
let heights = 0
for (const b of B.buildings) {
	if (!b.r.some(p => p[0] >= EDGE)) continue
	const h = fresh.get(key(b.r))
	if (h != null && Math.abs(h - b.h) > 0.05) { b.h = h; heights++ }
}
fs.writeFileSync('data/buildings.json', JSON.stringify(B))

// GBA houses: [height dm, x0, y0, dx, dy, ...] in q deg relative to the centre (build_detail.mjs)
const X = JSON.parse(fs.readFileSync('data/buildings_gba.json', 'utf8')), S = JSON.parse(fs.readFileSync(sx, 'utf8'))
if (S.center[0] !== X.center[0] || S.center[1] !== X.center[1] || S.q !== X.q) throw new Error('GBA packing differs')
const ring = a => { const out = []; let x = a[1], y = a[2]; out.push([x, y]); for (let i = 3; i < a.length; i += 2) { x += a[i]; y += a[i + 1]; out.push([x, y]) } return out }
const inside = ([x, y], P) => { let s = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const [xi, yi] = P[i], [xj, yj] = P[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) s = !s } return s }
const C = 2000, grid = new Map(), cell = (x, y) => Math.floor(x / C) + ':' + Math.floor(y / C) // 2000 q = 0.002°
for (const a of X.buildings) {
	const P = ring(a)
	if (P[0][0] * X.q + X.center[0] < EDGE - 0.01) continue // only the old tile's last kilometre can meet the new one
	for (const p of P) { const k = cell(...p); if (!grid.has(k)) grid.set(k, new Set()); grid.get(k).add(P) }
}
let added = 0, dup = 0
for (const a of S.buildings) {
	const P = ring(a), c = P.reduce((s, p) => [s[0] + p[0] / P.length, s[1] + p[1] / P.length], [0, 0])
	const cand = grid.get(cell(...c)) || new Set()
	if ([...cand].some(Q => inside(c, Q) || inside(Q[0], P))) { dup++; continue }
	X.buildings.push(a); added++
}
fs.writeFileSync('data/buildings_gba.json', JSON.stringify(X))
console.log('east edge:', heights, 'OSM heights from GBA,', added, 'GBA houses added,', dup, 'already there')
