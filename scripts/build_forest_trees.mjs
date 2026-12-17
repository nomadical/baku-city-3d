// Trees for the woods the city's tree register skips: the canopy map's crowns (data/trees.bin) inside
// forest-like green areas only, drawn together with data/tree_inventory.json; everywhere else only registered
// trees stand. Forest-like: OSM landuse=forest from 1 ha, or a park from 2 ha whose crowns cover 40% of it.
// Left out: areas the register has surveyed (at least a quarter as many registered trees as crowns), and
// crowns over a registered tree.
//   node scripts/build_forest_trees.mjs   (after build_trees.mjs and build_tree_inventory.mjs)
// Output: data/forest_trees.bin, in the format of data/trees.bin.
import fs from 'fs'
const LON0 = 49.85, LAT0 = 40.375, KX = 111320 * Math.cos(LAT0 * Math.PI / 180), KY = 110540 // as index.html's proj
const proj = ([lon, lat]) => [(lon - LON0) * KX, -(lat - LAT0) * KY]
const FOREST_HA = 1, PARK_HA = 2, PARK_COVER = 0.4, SURVEYED = 0.25

const buf = fs.readFileSync('data/trees.bin'), n = buf.readUInt32LE(4), x0 = buf.readFloatLE(8), z0 = buf.readFloatLE(12)
const crowns = Array.from({ length: n }, (_, i) => ({ i, x: x0 + buf.readUInt16LE(16 + i * 4) / 2, z: z0 + buf.readUInt16LE(18 + i * 4) / 2, r: buf[16 + n * 5 + i] / 10 }))
const registered = JSON.parse(fs.readFileSync('data/tree_inventory.json')).trees.map(t => { const [x, z] = proj([t[1], t[2]]); return { x, z } })

const C = 50, cell = v => Math.floor(v / C)
const gridOf = list => { const g = new Map(); for (const t of list) { const k = cell(t.x) + ',' + cell(t.z); let a = g.get(k); if (!a) g.set(k, a = []); a.push(t) } return g }
function* within(g, ax, az, bx, bz) { for (let i = cell(ax); i <= cell(bx); i++) for (let j = cell(az); j <= cell(bz); j++) yield* g.get(i + ',' + j) || [] }
const inside = (x, z, P) => { let s = false; for (let a = 0, b = P.length - 1; a < P.length; b = a++) if ((P[a][1] > z) !== (P[b][1] > z) && x < (P[b][0] - P[a][0]) * (z - P[a][1]) / (P[b][1] - P[a][1]) + P[a][0]) s = !s; return s }
const gc = gridOf(crowns), gr = gridOf(registered), keep = new Set()
let areas = 0
for (const { k, r } of JSON.parse(fs.readFileSync('data/green.json')).parks) {
	if (k !== 0 && k !== 1) continue
	const P = r.map(proj), X = P.map(p => p[0]), Z = P.map(p => p[1]), box = [Math.min(...X), Math.min(...Z), Math.max(...X), Math.max(...Z)]
	const area = Math.abs(P.reduce((s, p, a) => { const q = P[(a + 1) % P.length]; return s + p[0] * q[1] - q[0] * p[1] }, 0)) / 2
	if (area < (k === 1 ? FOREST_HA : PARK_HA) * 1e4) continue
	const inArea = g => [...within(g, ...box)].filter(t => inside(t.x, t.z, P)), mine = inArea(gc)
	if (k === 0 && mine.reduce((s, t) => s + Math.PI * t.r ** 2, 0) < PARK_COVER * area) continue
	if (!mine.length || inArea(gr).length >= SURVEYED * mine.length) continue
	areas++
	for (const t of mine) {
		const R = t.r + 1
		if (![...within(gr, t.x - R, t.z - R, t.x + R, t.z + R)].some(o => Math.hypot(o.x - t.x, o.z - t.z) < R)) keep.add(t.i)
	}
}
const ids = [...keep].sort((a, b) => a - b), m = ids.length, out = Buffer.alloc(16 + m * 6)
buf.copy(out, 0, 0, 16); out.writeUInt32LE(m, 4)
ids.forEach((i, j) => { buf.copy(out, 16 + j * 4, 16 + i * 4, 20 + i * 4); out[16 + m * 4 + j] = buf[16 + n * 4 + i]; out[16 + m * 5 + j] = buf[16 + n * 5 + i] })
fs.writeFileSync('data/forest_trees.bin', out)
console.log(`${m} of ${n} crowns, in ${areas} forest-like areas`)
