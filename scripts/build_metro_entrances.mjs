// Metro entrances at street level (data/metro_entrances.json), from OSM railway=subway_entrance nodes:
//   osmium tags-filter raw/city.osm.pbf n/railway=subway_entrance -o raw/metro_entrances.osm.pbf -O
//   osmium export raw/metro_entrances.osm.pbf -f geojsonseq -a type,id -O -o raw/metro_entrances.geojsonseq
//   node scripts/build_metro_entrances.mjs
// Each entrance goes to its station (the nearest stop in data/metro.json, within 400 m). On or inside a building
// outline it is a door of the station's pavilion (kind 'door', turned to face out of that wall, snapped onto it);
// out in the open it is an underpass stair (kind 'stair'), its flight running along the nearest street.
// Output: { entrances: [{ lon, lat, a: angle (rad, the way out / the flight's downhill direction), k, st, c: line colours,
//   m: 0 on a door of a downloaded station model, which has its own signs }] }
import fs from 'fs'

const RAW = 'raw/metro_entrances.geojsonseq'
const LON0 = 49.85, LAT0 = 40.375, KX = Math.cos(LAT0 * Math.PI / 180) * 111320, KY = 110540
const proj = (lon, lat) => [(lon - LON0) * KX, -(lat - LAT0) * KY]
const unproj = ([x, z]) => [x / KX + LON0, -z / KY + LAT0]

const metro = JSON.parse(fs.readFileSync('data/metro.json'))
const stops = []
for (const l of metro.lines) for (const s of l.stops) {
	const p = proj(s.lon, s.lat), o = stops.find(t => t.name === s.name && Math.hypot(t.p[0] - p[0], t.p[1] - p[1]) < 300)
	if (o) { if (!o.c.includes(l.colour)) o.c.push(l.colour) } else stops.push({ name: s.name, p, c: [l.colour] })
}

// building edges and rings, in a 100 m grid
const CELL = 100, grid = new Map()
const key = (x, z) => Math.floor(x / CELL) + ',' + Math.floor(z / CELL)
for (const b of JSON.parse(fs.readFileSync('data/buildings.json')).buildings) {
	const R = b.r.map(p => proj(...p)); R.pop()
	if (R.length < 3) continue
	let sa = 0; for (let i = 0; i < R.length; i++) { const p = R[i], q = R[(i + 1) % R.length]; sa += p[0] * q[1] - q[0] * p[1] }
	const item = { R, o: sa > 0 ? 1 : -1, h: b.h }
	const xs = R.map(p => p[0]), zs = R.map(p => p[1])
	for (let gx = Math.floor(Math.min(...xs) / CELL); gx <= Math.floor(Math.max(...xs) / CELL); gx++)
		for (let gz = Math.floor(Math.min(...zs) / CELL); gz <= Math.floor(Math.max(...zs) / CELL); gz++) {
			const k = gx + ',' + gz; if (!grid.has(k)) grid.set(k, []); grid.get(k).push(item)
		}
}
const inside = ([x, z], P) => { let s = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const [xi, zi] = P[i], [xj, zj] = P[j]; if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) s = !s } return s }
const closest = (p, a, b) => { const dx = b[0] - a[0], dz = b[1] - a[1], L2 = dx * dx + dz * dz || 1; const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / L2)); return [a[0] + dx * t, a[1] + dz * t] }

// street segments (roads, minor roads, footpaths) for the stairs' direction
const roadsDoc = JSON.parse(fs.readFileSync('data/roads.json'))
const segs = new Map()
for (const r of [...roadsDoc.roads, ...(roadsDoc.minor || []), ...(roadsDoc.paths || [])]) {
	const P = (r.p || []).map(p => proj(...p))
	for (let i = 0; i + 1 < P.length; i++) {
		const k = key((P[i][0] + P[i + 1][0]) / 2, (P[i][1] + P[i + 1][1]) / 2)
		if (!segs.has(k)) segs.set(k, []); segs.get(k).push([P[i], P[i + 1], r.k ?? 9])
	}
}
const around = (m, x, z) => { const out = []; const gx = Math.floor(x / CELL), gz = Math.floor(z / CELL); for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) out.push(...(m.get((gx + i) + ',' + (gz + j)) || [])); return out }

// the downloaded station models (data/warehouse.json) carry their own signs: a door on one gets no M of ours
const models = JSON.parse(fs.readFileSync('data/warehouse.json')).models.flatMap(w => (w.rings || [w.ring]).filter(Boolean)).map(r => r.map(p => proj(...p)))
const onModel = p => models.some(R => inside(p, R) || R.some((a, i) => i + 1 < R.length && Math.hypot(...[0, 1].map(k => closest(p, a, R[i + 1])[k] - p[k])) < 4))

const out = [], seen = []
let doors = 0, stairs = 0, far = 0
for (const line of fs.readFileSync(RAW, 'utf8').split('\n')) {
	if (!line.trim()) continue
	const f = JSON.parse(line.replace(/^\x1e/, ''))
	if (f.properties.railway !== 'subway_entrance' || f.geometry.type !== 'Point') continue
	let p = proj(...f.geometry.coordinates)
	if (seen.some(q => Math.hypot(q[0] - p[0], q[1] - p[1]) < 2)) continue // the same entrance mapped twice
	seen.push(p)
	let st = null, sd = 400
	for (const s of stops) { const d = Math.hypot(s.p[0] - p[0], s.p[1] - p[1]); if (d < sd) { sd = d; st = s } }
	if (!st) { far++; continue }
	// nearest building wall
	let best = null
	for (const b of around(grid, ...p)) {
		const ins = inside(p, b.R)
		for (let i = 0; i < b.R.length; i++) {
			const a = b.R[i], c = b.R[(i + 1) % b.R.length], q = closest(p, a, c), d = Math.hypot(q[0] - p[0], q[1] - p[1])
			if (!best || d < best.d) {
				const dx = c[0] - a[0], dz = c[1] - a[1], L = Math.hypot(dx, dz) || 1
				best = { d, q, nx: dz / L * b.o, nz: -dx / L * b.o, ins, L, h: b.h }
			}
		}
	}
	let e
	// (a few metres out in front of a low pavilion, 5-13 m high, is that pavilion's door too)
	if (best && (best.ins || best.d < 4 || (best.d < 8 && best.h >= 5 && best.h <= 13)) && best.L >= 3) {
		// a door: on the wall, facing out
		e = { k: 'door', p: best.q, a: Math.atan2(best.nx, best.nz) }; doors++
	} else {
		// a stair: along the nearest street within 40 m, going down away from the station's centre... or, with no
		// street near, pointing at the station
		let rd = null
		for (const [a, c, k] of around(segs, ...p)) {
			const q = closest(p, a, c), d = Math.hypot(q[0] - p[0], q[1] - p[1]) + (k > 6 ? 6 : 0) // prefer roads to paths
			if (d < 40 && (!rd || d < rd.d)) rd = { d, dx: c[0] - a[0], dz: c[1] - a[1] }
		}
		let dx = st.p[0] - p[0], dz = st.p[1] - p[1]
		if (rd) { const L = Math.hypot(rd.dx, rd.dz); const s = Math.sign(rd.dx * dx + rd.dz * dz) || 1; dx = rd.dx / L * s; dz = rd.dz / L * s }
		// keep the flight clear of a building: step it out of a wall it would run into
		if (best && best.d < 5) p = [p[0] + best.nx * (5 - best.d), p[1] + best.nz * (5 - best.d)]
		e = { k: 'stair', p, a: Math.atan2(dx, dz) }; stairs++
	}
	const [lon, lat] = unproj(e.p)
	const o = { lon: +lon.toFixed(6), lat: +lat.toFixed(6), a: +e.a.toFixed(3), k: e.k, st: st.name, c: st.c }
	if (e.k === 'door' && onModel(e.p)) o.m = 0
	out.push(o)
}
fs.writeFileSync('data/metro_entrances.json', JSON.stringify({ source: 'OpenStreetMap contributors (ODbL)', entrances: out }))
console.log(`${out.length} entrances: ${doors} pavilion doors, ${stairs} underpass stairs; ${far} too far from any station`)
const by = {}; for (const e of out) by[e.st] = (by[e.st] || 0) + 1
const missing = stops.filter(s => !by[s.name]).map(s => s.name)
console.log('stations without an entrance:', missing.join(', '))
