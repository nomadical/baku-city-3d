import fs from 'fs'
import { gbaSpatial } from './lib/gbaMatch.mjs'
const [,, inp, outB, outG, gbaIn = 'raw/gba_baku.json', outX = 'data/buildings_gba.json'] = process.argv
const d = JSON.parse(fs.readFileSync(inp))
// GlobalBuildingAtlas (TUM, CC BY-NC 4.0), clipped to Baku by scripts/clip_gba.mjs: satellite-derived heights
// for every footprint (OSM + Microsoft). Used for OSM buildings without height/levels tags, and for the
// footprints OSM lacks. Absent file: footprint-size heuristic only.
const gba = fs.existsSync(gbaIn) ? JSON.parse(fs.readFileSync(gbaIn)) : null
const gbaById = new Map((gba || []).filter(g => g.s === 'osm').map(g => [g.id, g]))
if (gba) for (const g of gba) { const r = g.r[0]; g.c = [r.reduce((a, p) => a + p[0], 0) / r.length, r.reduce((a, p) => a + p[1], 0) / r.length] }
const gbaUnder = gba ? gbaSpatial(gba) : () => NaN // GBA footprints inside an outline GBA does not know by id
let fromGbaSpatial = 0
const r6 = v => +v.toFixed(6)
const ring = g => g.map(p => [r6(p.lon), r6(p.lat)])
const closed = r => r.length > 3 && r[0][0] === r.at(-1)[0] && r[0][1] === r.at(-1)[1]
const num = v => { const m = String(v ?? '').replace(',', '.').match(/[\d.]+/); return m ? parseFloat(m[0]) : NaN }
// building type -> [class, default height m]
const TYPE = {
	house: [1, 6.5], detached: [1, 6.5], semidetached_house: [1, 6.5], terrace: [1, 7], hut: [5, 3], bungalow: [1, 4],
	apartments: [1, 16], residential: [1, 15], dormitory: [1, 15],
	commercial: [2, 12], retail: [2, 8], office: [2, 24], hotel: [2, 30], supermarket: [2, 8], kiosk: [5, 3],
	industrial: [3, 9], warehouse: [3, 9], factory: [3, 11], hangar: [3, 10], service: [3, 4], storage_tank: [3, 10],
	garage: [5, 3], garages: [5, 3], shed: [5, 3], roof: [5, 4], carport: [5, 3], container: [5, 3],
	mosque: [4, 14], church: [4, 16], government: [4, 18], public: [4, 14], civic: [4, 14], university: [4, 18],
	school: [4, 12], kindergarten: [4, 7], hospital: [4, 18], train_station: [4, 14], stadium: [4, 25], sports_hall: [4, 14], museum: [4, 14]
}
// Heuristic for untagged buildings in Baku: small footprints are houses/sheds, large ones Soviet-era
// apartment blocks. Deterministic jitter (hash of the first vertex) so the skyline is not a flat carpet.
function estimateFromFootprint(r) {
	let a = 0
	for (let i = 1; i < r.length; i++) a += (r[i - 1][0] * r[i][1] - r[i][0] * r[i - 1][1])
	const area = Math.abs(a) / 2 * 84800 * 110540
	const j = (Math.sin(r[0][0] * 12345.678 + r[0][1] * 98765.432) * 43758.5453) % 1
	const jit = 0.8 + Math.abs(j) * 0.4
	const base = area < 60 ? 3.5 : area < 150 ? 6.5 : area < 400 ? 10 : area < 1200 ? 16 : area < 3000 ? 19 : 14
	return base * jit
}
// ray-cast point-in-polygon on [lon, lat] rings
function pointIn([x, y], ring) {
	let inside = false
	for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
		const [xi, yi] = ring[i], [xj, yj] = ring[j]
		if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
	}
	return inside
}
const buildings = []
let tagged = 0
const osmIds = new Set(d.elements.filter(e => e.tags?.building).map(e => String(e.id)))
// The sea, so outlines of things under water (Sabayil Castle's submerged ruins in Baku Bay are mapped
// as building=yes + tourism=attraction) aren't raised as buildings. Needs data/water.json (build_water).
const water = fs.existsSync('data/water.json') ? JSON.parse(fs.readFileSync('data/water.json')) : null
const inSea = r => {
	if (!water) return false
	const c = [r.reduce((a, p) => a + p[0], 0) / r.length, r.reduce((a, p) => a + p[1], 0) / r.length]
	return pointIn(c, water.sea) && !water.islands.some(i => pointIn(c, i))
}
let submerged = 0
let fromGba = 0
const osmRings = [] // every OSM building ring, to drop GBA footprints that overlap one
// GBA height of an OSM building, matched by OSM id (way or relation)
const gbaHeight = id => gbaById.get(String(id))?.h ?? NaN
function addBuilding(t, r, holes, id) {
	if (!closed(r) || r.length < 4) return
	// a sight in the sea with no levels or height is ruins under water, not a building (piers keep theirs)
	if ((t.tourism || t.historic || t.ruins) && isNaN(num(t.height)) && isNaN(num(t['building:levels'])) && inSea(r)) { submerged++; return }
	const [k, defH] = TYPE[t.building] || [0, 9]
	let h = num(t.height)
	if (isNaN(h)) {
		const lv = num(t['building:levels'])
		if (!isNaN(lv)) h = lv * 3.2 + (k === 2 ? 1.5 : 0)
		else if (gbaHeight(id) >= 1) { h = gbaHeight(id); fromGba++ } // satellite estimate (GBA), not surveyed
		else if (t.building === 'yes' && gbaUnder(r) >= 1) { h = gbaUnder(r); fromGbaSpatial++ } // the same, by the footprints inside it
		else if (t.building === 'yes') h = estimateFromFootprint(r) // untagged: guess from footprint size (estimate, not data)
		else h = defH
	} else tagged++
	h = Math.max(2.5, Math.min(h, 260))
	let mh = num(t.min_height)
	if (isNaN(mh)) { const ml = num(t['building:min_level']); mh = isNaN(ml) ? 0 : ml * 3.2 }
	if (t.building === 'roof' && !mh) mh = Math.max(h - 1, 0)
	osmRings.push(r)
	const b = { h: +h.toFixed(1), k, r }
	if (holes?.length) b.i = holes // courtyards (multipolygon inner rings)
	if (mh > 0 && mh < h) b.mh = +mh.toFixed(1)
	buildings.push(b)
}
const parks = [], trees = []
for (const e of d.elements) {
	const t = e.tags || {}
	if (e.type === 'way' && t.building && e.geometry) addBuilding(t, ring(e.geometry), null, e.id)
	else if (e.type === 'relation' && t.building) {
		// each closed outer ring is a building; inner rings become holes of the outer that contains them
		const outers = e.members.filter(m => m.role === 'outer' && m.geometry).map(m => ring(m.geometry))
		const inners = e.members.filter(m => m.role === 'inner' && m.geometry).map(m => ring(m.geometry)).filter(closed)
		for (const o of outers) addBuilding(t, o, inners.filter(r => pointIn(r[0], o)), e.id)
	}
	else if (e.type === 'way' && (t.leisure || t.landuse) && e.geometry) { const r = ring(e.geometry); if (closed(r)) parks.push({ k: t.landuse === 'forest' ? 1 : t.landuse === 'cemetery' ? 2 : 0, r, park: t.leisure === 'park' || t.leisure === 'garden', grass: t.landuse === 'grass' }) }
	else if (e.type === 'relation' && t.leisure) for (const m of e.members) { if (m.role === 'outer' && m.geometry) { const r = ring(m.geometry); if (closed(r)) parks.push({ k: 0, r, park: t.leisure === 'park' || t.leisure === 'garden' }) } }
	else if (e.type === 'node' && t.natural === 'tree') trees.push([r6(e.lon), r6(e.lat)])
	else if (e.type === 'way' && t.natural === 'tree_row' && e.geometry) {
		// one tree every ~8 m along the row
		const g = ring(e.geometry)
		for (let i = 1; i < g.length; i++) {
			const [a, b] = [g[i - 1], g[i]]
			const L = Math.hypot((b[0] - a[0]) * 84800, (b[1] - a[1]) * 110540), n = Math.max(1, Math.round(L / 8))
			for (let j = 0; j < n; j++) trees.push([r6(a[0] + (b[0] - a[0]) * j / n), r6(a[1] + (b[1] - a[1]) * j / n)])
		}
	}
}
// Parks (leisure=park/garden, 1 ha or more). A park whose lawns are mapped one by one (15+
// landuse=grass inside, as on the Seaside Boulevard) is paved between them: k 3, drawn as paving
// under the lawns. GBA footprints inside any of these parks are dropped: there they are mostly
// fountain basins, tents and tree crowns read as buildings, and the real pavilions are in OSM.
const areaM2 = r => { let a = 0; for (let i = 1; i < r.length; i++) a += r[i - 1][0] * r[i][1] - r[i][0] * r[i - 1][1]; return Math.abs(a) / 2 * 84800 * 110540 }
const centroid = r => [r.reduce((a, p) => a + p[0], 0) / r.length, r.reduce((a, p) => a + p[1], 0) / r.length]
const bigParks = parks.filter(p => p.park && areaM2(p.r) >= 10000)
let paved = 0
for (const p of bigParks) {
	const lawns = parks.filter(g => g.grass && pointIn(centroid(g.r), p.r))
	if (lawns.length >= 15 && lawns.reduce((a, g) => a + areaM2(g.r), 0) < 0.75 * areaM2(p.r)) { p.k = 3; paved++ }
}
const inBigPark = c => bigParks.some(p => pointIn(c, p.r))
for (const p of parks) { delete p.park; delete p.grass }
const GBA_SRC = 'GlobalBuildingAtlas, Zhu et al. 2025, doi:10.5194/essd-17-6647-2025 (CC BY-NC 4.0; footprints Microsoft/OSM, ODbL)'
fs.writeFileSync(outB, JSON.stringify({ center: [49.85, 40.375], source: 'OpenStreetMap contributors (ODbL)' + (gba ? '; heights of untagged buildings: ' + GBA_SRC : ''), buildings }))
if (gba) {
	// footprints OSM lacks (mostly low-rise private houses): GBA polygons with no overlap with an OSM building.
	// Overlap test: GBA vertex or centroid inside an OSM ring, or an OSM ring's first vertex inside the GBA ring.
	const CELL = 0.002, grid = new Map(), key = (x, y) => Math.floor(x / CELL) + ':' + Math.floor(y / CELL)
	osmRings.forEach((r, i) => {
		let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity
		for (const [x, y] of r) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y) }
		for (let gx = Math.floor(x0 / CELL); gx <= Math.floor(x1 / CELL); gx++)
			for (let gy = Math.floor(y0 / CELL); gy <= Math.floor(y1 / CELL); gy++) { const k = gx + ':' + gy; if (!grid.has(k)) grid.set(k, []); grid.get(k).push(i) }
	})
	const near = r => { const s = new Set(); for (const p of r) for (const i of grid.get(key(...p)) || []) s.add(i); return s }
	const [cx, cy] = [49.85, 40.375], Q = 1e6
	const extra = []
	let low = 0, overlap = 0, sea = 0, inPark = 0
	for (const g of gba) {
		if (g.s === 'osm' && osmIds.has(g.id)) continue
		if (g.h < 1) { low++; continue } // walls, rubble, false detections
		const r = g.r[0]
		const cand = near(r)
		if ([...cand].some(i => pointIn(g.c, osmRings[i]) || r.some(p => pointIn(p, osmRings[i])) || pointIn(osmRings[i][0], r))) { overlap++; continue }
		if (inSea(r)) { sea++; continue }
		if (inBigPark(g.c)) { inPark++; continue }
		// [height dm, x0, y0, dx, dy, ...] in 1e-6 deg relative to the centre; open ring
		const o = [Math.round(Math.max(g.h, 2.5) * 10)]
		let px = Math.round((r[0][0] - cx) * Q), py = Math.round((r[0][1] - cy) * Q)
		o.push(px, py)
		for (let i = 1; i < r.length - 1; i++) { const x = Math.round((r[i][0] - cx) * Q), y = Math.round((r[i][1] - cy) * Q); o.push(x - px, y - py); px = x; py = y }
		extra.push(o)
	}
	fs.writeFileSync(outX, JSON.stringify({ center: [cx, cy], q: 1 / Q, source: GBA_SRC, buildings: extra }))
	console.log('GBA: heights for', fromGba, 'untagged OSM buildings (by id), ', fromGbaSpatial, '(by footprints inside); extra footprints', extra.length, 'dropped low', low, 'overlapping OSM', overlap, 'in sea', sea, 'in parks', inPark, 'size', fs.statSync(outX).size)
}
fs.writeFileSync(outG, JSON.stringify({ source: 'OpenStreetMap contributors (ODbL)', parks, trees }))
const byK = [0, 0, 0, 0, 0, 0]; buildings.forEach(b => byK[b.k]++)
console.log('buildings', buildings.length, 'submerged skipped', submerged, 'with courtyards', buildings.filter(b => b.i).length, 'with height tag', tagged, 'by class', byK, 'tall>100m', buildings.filter(b => b.h > 100).length)
console.log('parks', parks.length, 'paved between lawns', paved, 'trees', trees.length)
console.log('sizes', fs.statSync(outB).size, fs.statSync(outG).size)
console.log('flame candidates', buildings.filter(b => b.h >= 150 && Math.abs(b.r[0][0] - 49.8264) < 0.002 && Math.abs(b.r[0][1] - 40.36) < 0.0015).map(b => b.h))
