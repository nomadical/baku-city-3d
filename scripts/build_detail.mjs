import fs from 'fs'
const [,, inp, outB, outG] = process.argv
const d = JSON.parse(fs.readFileSync(inp))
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
// The sea, so outlines of things under water (Sabayil Castle's submerged ruins in Baku Bay are mapped
// as building=yes + tourism=attraction) aren't raised as buildings. Needs data/water.json (build_water).
const water = fs.existsSync('data/water.json') ? JSON.parse(fs.readFileSync('data/water.json')) : null
const inSea = r => {
	if (!water) return false
	const c = [r.reduce((a, p) => a + p[0], 0) / r.length, r.reduce((a, p) => a + p[1], 0) / r.length]
	return pointIn(c, water.sea) && !water.islands.some(i => pointIn(c, i))
}
let submerged = 0
function addBuilding(t, r, holes) {
	if (!closed(r) || r.length < 4) return
	// a sight in the sea with no levels or height is ruins under water, not a building (piers keep theirs)
	if ((t.tourism || t.historic || t.ruins) && isNaN(num(t.height)) && isNaN(num(t['building:levels'])) && inSea(r)) { submerged++; return }
	const [k, defH] = TYPE[t.building] || [0, 9]
	let h = num(t.height)
	if (isNaN(h)) {
		const lv = num(t['building:levels'])
		if (!isNaN(lv)) h = lv * 3.2 + (k === 2 ? 1.5 : 0)
		else if (t.building === 'yes') h = estimateFromFootprint(r) // untagged: guess from footprint size (estimate, not data)
		else h = defH
	} else tagged++
	h = Math.max(2.5, Math.min(h, 260))
	let mh = num(t.min_height)
	if (isNaN(mh)) { const ml = num(t['building:min_level']); mh = isNaN(ml) ? 0 : ml * 3.2 }
	if (t.building === 'roof' && !mh) mh = Math.max(h - 1, 0)
	const b = { h: +h.toFixed(1), k, r }
	if (holes?.length) b.i = holes // courtyards (multipolygon inner rings)
	if (mh > 0 && mh < h) b.mh = +mh.toFixed(1)
	buildings.push(b)
}
const parks = [], trees = []
for (const e of d.elements) {
	const t = e.tags || {}
	if (e.type === 'way' && t.building && e.geometry) addBuilding(t, ring(e.geometry))
	else if (e.type === 'relation' && t.building) {
		// each closed outer ring is a building; inner rings become holes of the outer that contains them
		const outers = e.members.filter(m => m.role === 'outer' && m.geometry).map(m => ring(m.geometry))
		const inners = e.members.filter(m => m.role === 'inner' && m.geometry).map(m => ring(m.geometry)).filter(closed)
		for (const o of outers) addBuilding(t, o, inners.filter(r => pointIn(r[0], o)))
	}
	else if (e.type === 'way' && (t.leisure || t.landuse) && e.geometry) { const r = ring(e.geometry); if (closed(r)) parks.push({ k: t.landuse === 'forest' ? 1 : t.landuse === 'cemetery' ? 2 : 0, r }) }
	else if (e.type === 'relation' && t.leisure) for (const m of e.members) { if (m.role === 'outer' && m.geometry) { const r = ring(m.geometry); if (closed(r)) parks.push({ k: 0, r }) } }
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
fs.writeFileSync(outB, JSON.stringify({ center: [49.85, 40.375], source: 'OpenStreetMap contributors (ODbL)', buildings }))
fs.writeFileSync(outG, JSON.stringify({ source: 'OpenStreetMap contributors (ODbL)', parks, trees }))
const byK = [0, 0, 0, 0, 0, 0]; buildings.forEach(b => byK[b.k]++)
console.log('buildings', buildings.length, 'submerged skipped', submerged, 'with courtyards', buildings.filter(b => b.i).length, 'with height tag', tagged, 'by class', byK, 'tall>100m', buildings.filter(b => b.h > 100).length)
console.log('parks', parks.length, 'trees', trees.length)
console.log('sizes', fs.statSync(outB).size, fs.statSync(outG).size)
console.log('flame candidates', buildings.filter(b => b.h >= 150 && Math.abs(b.r[0][0] - 49.8264) < 0.002 && Math.abs(b.r[0][1] - 40.36) < 0.0015).map(b => b.h))
