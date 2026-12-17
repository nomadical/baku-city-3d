// Real trees from the Meta / WRI High Resolution Canopy Height map (Tolan et al. 2024, 1 m, CC BY 4.0;
// imagery ~2018-2020): every canopy-height peak (3x3-smoothed, >= 2 m, a local maximum within 2-4 px by
// height) is a crown top. Every canopy pixel then goes to the nearest crown within OWN px; canopy left
// over (dense groves where one peak stands for several trees) seeds extra crowns. A crown's radius comes
// from the canopy area it owns, its height from the tallest pixel. Crowns standing in an OSM or GBA
// building are dropped (canopy overhanging a roof); OSM tree nodes and rows (data/green.json) are added
// where no crown stands within 3 m. With data/tree_inventory.json
// (the agac.az register, build_tree_inventory.mjs) only those in the woods are drawn (build_forest_trees.mjs).
// Output: data/trees.bin = 'TRE1', u32 n, f32 x0, f32 z0, then n x (u16 x, u16 z) in 0.5 m steps from
// (x0, z0) in scene metres, n x u8 height (0.25 m), n x u8 crown radius (0.1 m).
// CHM tiles (zoom-9 quadkeys, ~40 MB each) are cached in raw/chm/.
// Usage: node scripts/build_trees.mjs
import fs from 'node:fs'
import zlib from 'node:zlib'

const LON0 = 49.85, LAT0 = 40.375 // index.html's projection origin
const KX = Math.cos(LAT0 * Math.PI / 180) * 111320, KY = 110540
const proj = (lon, lat) => [(lon - LON0) * KX, -(lat - LAT0) * KY]
const BOX = { lon0: 49.745, lon1: 50.026, lat0: 40.29, lat1: 40.545 } // the rendered city (to 40.29: the strip south to Bibiheybat)
const URL0 = 'https://dataforgood-fb-data.s3.amazonaws.com/forests/v1/alsgedi_global_v6_float/chm/'
const QUADS = { '0,0': '123000110', '1,0': '123000111', '0,1': '123000112', '1,1': '123000113' }
const R = 6378137, X0 = 5479006.187481433, Y0 = 5009377.085697312, RES = 1.1943285669559, T = 65536
const MIN_H = 2, OWN = 14, cache = 'raw/chm'
const GROUND = RES * Math.cos(40.43 * Math.PI / 180) // a pixel's ground size, ~0.91 m

// --- minimal BigTIFF strip reader: 8-bit, deflate, horizontal predictor, one row per strip
function openTiff(file) {
	const fd = fs.openSync(file, 'r'), rd = (pos, len) => { const b = Buffer.alloc(len); fs.readSync(fd, b, 0, len, pos); return b }
	const h = rd(0, 16)
	if (h.readUInt16LE(2) !== 43) throw new Error(file + ': not a BigTIFF')
	const ifd = Number(h.readBigUInt64LE(8)), n = Number(rd(ifd, 8).readBigUInt64LE(0)), e = rd(ifd + 8, n * 20), tags = {}
	const SIZE = { 3: 2, 4: 4, 16: 8 }
	for (let i = 0; i < n; i++) {
		const tag = e.readUInt16LE(i * 20), type = e.readUInt16LE(i * 20 + 2), cnt = Number(e.readBigUInt64LE(i * 20 + 4))
		const sz = SIZE[type] || 1, inline = sz * cnt <= 8, buf = inline ? e.subarray(i * 20 + 12, i * 20 + 20) : rd(Number(e.readBigUInt64LE(i * 20 + 12)), sz * cnt)
		const get = j => sz === 8 ? Number(buf.readBigUInt64LE(j * 8)) : sz === 4 ? buf.readUInt32LE(j * 4) : sz === 2 ? buf.readUInt16LE(j * 2) : buf[j]
		tags[tag] = cnt === 1 ? get(0) : { get, cnt }
	}
	if (tags[258] !== 8 || tags[259] !== 8 || tags[278] !== 1) throw new Error(file + ': unexpected layout')
	const width = tags[256], pred = tags[317] === 2
	return {
		row(y, x0, x1, out, at) { // pixels [x0, x1) of row y into out[at..]
			const z = zlib.inflateSync(rd(tags[273].get(y), tags[279].get(y)))
			if (pred) for (let x = 1; x < width; x++) z[x] = (z[x] + z[x - 1]) & 255
			out.set(z.subarray(x0, x1), at)
		}
	}
}

fs.mkdirSync(cache, { recursive: true })
const tiffs = {}
for (const [k, q] of Object.entries(QUADS)) {
	const f = `${cache}/${q}.tif`
	if (!fs.existsSync(f)) {
		console.log('fetching', q)
		const r = await fetch(URL0 + q + '.tif'); if (!r.ok) throw new Error(q + ': HTTP ' + r.status)
		fs.writeFileSync(f, Buffer.from(await r.arrayBuffer()))
	}
	tiffs[k] = openTiff(f)
}

const mx = lon => lon * Math.PI / 180 * R, my = lat => R * Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360))
const gx0 = Math.floor((mx(BOX.lon0) - X0) / RES), gx1 = Math.ceil((mx(BOX.lon1) - X0) / RES)
const gy0 = Math.floor((Y0 - my(BOX.lat1)) / RES), gy1 = Math.ceil((Y0 - my(BOX.lat0)) / RES)
const W = gx1 - gx0, H = gy1 - gy0
// the whole window, 8-bit heights in metres (~26k x 30k px, ~0.8 GB)
const chm = new Uint8Array(W * H)
for (let y = 0; y < H; y++) {
	const gy = gy0 + y, ty = Math.floor(gy / T)
	for (let tx = Math.floor(gx0 / T); tx <= Math.floor((gx1 - 1) / T); tx++) {
		const a = Math.max(gx0, tx * T), b = Math.min(gx1, (tx + 1) * T)
		tiffs[tx + ',' + ty].row(gy - ty * T, a - tx * T, b - tx * T, chm, y * W + a - gx0)
	}
	if (y % 2000 === 0) process.stdout.write(`\rreading ${y}/${H}`)
}
console.log()

// 3x3 mean, rows on demand (a whole smoothed copy would be 4x the size)
const smRow = (y, out) => {
	out.fill(0)
	if (y < 1 || y >= H - 1) return out
	for (let x = 1; x < W - 1; x++) {
		let s = 0
		for (let dy = -1; dy <= 1; dy++) { const o = (y + dy) * W + x; s += chm[o - 1] + chm[o] + chm[o + 1] }
		out[x] = s / 9
	}
	return out
}
// crown tops: local maxima of the smoothed heights in a disc that widens with height
const RAD = 4, ring = Array.from({ length: 2 * RAD + 1 }, () => new Float32Array(W))
const crowns = [] // [px, py, h]
for (let y = -RAD; y < H + RAD; y++) {
	if (y + RAD < H) smRow(y + RAD, ring[(y + RAD + 2 * RAD + 1) % (2 * RAD + 1)])
	if (y < RAD || y >= H - RAD) continue
	const row = dy => ring[(y + dy + 2 * RAD + 1) % (2 * RAD + 1)], c = row(0)
	for (let x = RAD; x < W - RAD; x++) {
		const v = c[x]; if (v < MIN_H) continue
		const r = v < 6 ? 2 : v < 10 ? 3 : 4
		let max = true
		for (let dy = -r; dy <= r && max; dy++) {
			const rr = row(dy)
			for (let dx = -r; dx <= r; dx++) {
				if (dx * dx + dy * dy > r * r || (!dx && !dy)) continue
				const u = rr[x + dx]
				if (u > v || (u === v && (dy < 0 || (dy === 0 && dx < 0)))) { max = false; break }
			}
		}
		if (max) crowns.push([x, y, chm[y * W + x]])
	}
	if (y % 2000 === 0) process.stdout.write(`\rpeaks ${y}/${H} ${crowns.length}`)
}
console.log()
const peaks = crowns.length

// canopy pixels to the nearest crown within OWN px; leftover canopy seeds new crowns
const C = 16, cells = new Map(), key = (i, j) => i * 65536 + j
const addCell = k => { const i = Math.floor(crowns[k][0] / C), j = Math.floor(crowns[k][1] / C), q = key(i, j); let a = cells.get(q); if (!a) cells.set(q, a = []); a.push(k) }
crowns.forEach((_, k) => addCell(k))
const area = [], sx = [], sy = [], top = []
const sm = new Float32Array(W)
for (let y = 1; y < H - 1; y++) {
	smRow(y, sm)
	for (let x = 1; x < W - 1; x++) {
		if (sm[x] < MIN_H) continue
		let best = -1, bd = OWN * OWN + 1
		const ci = Math.floor(x / C), cj = Math.floor(y / C)
		for (let i = ci - 1; i <= ci + 1; i++) for (let j = cj - 1; j <= cj + 1; j++) {
			const a = cells.get(key(i, j)); if (!a) continue
			for (const k of a) { const dx = crowns[k][0] - x, dy = crowns[k][1] - y, d = dx * dx + dy * dy; if (d < bd) { bd = d; best = k } }
		}
		if (best < 0) { best = crowns.length; crowns.push([x, y, chm[y * W + x], true]); addCell(best) }
		area[best] = (area[best] || 0) + 1; sx[best] = (sx[best] || 0) + x; sy[best] = (sy[best] || 0) + y
		top[best] = Math.max(top[best] || 0, chm[y * W + x])
	}
	if (y % 2000 === 0) process.stdout.write(`\rcanopy ${y}/${H} ${crowns.length}`)
}
console.log()

// to scene metres; seeded crowns move to the middle of the canopy they own
const toLonLat = (px, py) => {
	const X = X0 + (gx0 + px + 0.5) * RES, Y = Y0 - (gy0 + py + 0.5) * RES
	return [X / R * 180 / Math.PI, (2 * Math.atan(Math.exp(Y / R)) - Math.PI / 2) * 180 / Math.PI]
}
let out = []
crowns.forEach(([px, py, h, seeded], k) => {
	const a = area[k] || 1
	if (seeded) { px = sx[k] / a; py = sy[k] / a }
	if (seeded && a < 6) return // a few stray pixels at a canopy's edge
	const [x, z] = proj(...toLonLat(px, py))
	out.push([x, z, Math.max(h, top[k] || 0), Math.sqrt(a * GROUND * GROUND / Math.PI)])
})
console.log('crowns', out.length, `(${peaks} peaks)`)

// drop crowns standing in buildings: OSM, then the GlobalBuildingAtlas houses
const inside = (x, z, P) => {
	let s = false
	for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
		const [xi, zi] = P[i], [xj, zj] = P[j]
		if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) s = !s
	}
	return s
}
const BC = 50, bcells = new Map()
const addFoot = P => {
	let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity
	for (const [x, z] of P) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z) }
	const f = { P, x0, x1, z0, z1 }
	for (let i = Math.floor(x0 / BC); i <= Math.floor(x1 / BC); i++) for (let j = Math.floor(z0 / BC); j <= Math.floor(z1 / BC); j++) {
		const q = key(i + 32768, j + 32768); let a = bcells.get(q); if (!a) bcells.set(q, a = []); a.push(f)
	}
}
for (const b of JSON.parse(fs.readFileSync('data/buildings.json')).buildings) addFoot(b.r.map(([lo, la]) => proj(lo, la)))
const gba = JSON.parse(fs.readFileSync('data/buildings_gba.json'))
for (const a of gba.buildings) {
	let lo = 0, la = 0; const P = []
	for (let j = 1; j < a.length; j += 2) { lo += a[j]; la += a[j + 1]; P.push(proj(gba.center[0] + lo * gba.q, gba.center[1] + la * gba.q)) }
	addFoot(P)
}
const inBuilding = (x, z) => (bcells.get(key(Math.floor(x / BC) + 32768, Math.floor(z / BC) + 32768)) || [])
	.some(f => x >= f.x0 && x <= f.x1 && z >= f.z0 && z <= f.z1 && inside(x, z, f.P))
const n0 = out.length
out = out.filter(([x, z]) => !inBuilding(x, z))
console.log('in buildings', n0 - out.length)

// OSM's mapped trees where the canopy map has none (young or since planted)
const TC = 8, tcells = new Map()
const addTree = t => { const q = key(Math.floor(t[0] / TC) + 32768, Math.floor(t[1] / TC) + 32768); let a = tcells.get(q); if (!a) tcells.set(q, a = []); a.push(t) }
out.forEach(addTree)
let osm = 0
for (const [lon, lat] of JSON.parse(fs.readFileSync('data/green.json')).trees) {
	const [x, z] = proj(lon, lat)
	let near = false
	for (let i = -1; i <= 1 && !near; i++) for (let j = -1; j <= 1 && !near; j++)
		near = (tcells.get(key(Math.floor(x / TC) + 32768 + i, Math.floor(z / TC) + 32768 + j)) || []).some(t => Math.hypot(t[0] - x, t[1] - z) < 3)
	if (near || inBuilding(x, z)) continue
	const t = [x, z, 0, 0]; out.push(t); addTree(t); osm++
}
console.log('OSM trees added', osm)

// parks planted after the canopy map's imagery (scripts/planted_parks.json): young trees on a jittered grid
// over the lawns, clear of the paths, plazas and roads that cross them
let planted = 0
const roadsDoc = JSON.parse(fs.readFileSync('data/roads.json'))
const greens = JSON.parse(fs.readFileSync('data/green.json')).parks.filter(g => g.k === 0).map(g => g.r.map(([lo, la]) => proj(lo, la)))
for (const park of JSON.parse(fs.readFileSync('scripts/planted_parks.json'))) {
	const R = park.ring.map(([lo, la]) => proj(lo, la))
	let px0 = Infinity, px1 = -Infinity, pz0 = Infinity, pz1 = -Infinity
	for (const [x, z] of R) { px0 = Math.min(px0, x); px1 = Math.max(px1, x); pz0 = Math.min(pz0, z); pz1 = Math.max(pz1, z) }
	const near = ([x, z]) => x > px0 - 20 && x < px1 + 20 && z > pz0 - 20 && z < pz1 + 20
	const segs = [] // [ax, az, bx, bz, clearance]
	for (const [list, clear] of [[roadsDoc.paths, 2.6], [roadsDoc.minor, 5], [roadsDoc.roads, 9]]) for (const w of list || []) {
		const P = w.p.map(([lo, la]) => proj(lo, la))
		for (let i = 1; i < P.length; i++) if (near(P[i]) || near(P[i - 1])) segs.push([...P[i - 1], ...P[i], clear])
	}
	// `paved`: a tree-lined pedestrian street, planted in its paving (plazas don't count; the walkway centre line keeps clear)
	const plazas = park.paved ? [] : (roadsDoc.plazas || []).map(a => a.r.map(([lo, la]) => proj(lo, la))).filter(P => P.some(near))
	const segD = (x, z, s) => { const dx = s[2] - s[0], dz = s[3] - s[1], l2 = dx * dx + dz * dz, t = l2 ? Math.min(Math.max(((x - s[0]) * dx + (z - s[1]) * dz) / l2, 0), 1) : 0; return Math.hypot(x - s[0] - dx * t, z - s[1] - dz * t) }
	const S = park.spacing, rnd = (i, j, k) => { const v = Math.sin(i * 127.1 + j * 311.7 + k * 74.7) * 43758.5453; return v - Math.floor(v) }
	// `edges`: trees in a row round each lawn (the green areas inside the park), 1.5 m in from its edge,
	// as on the seafront boulevards; otherwise a jittered grid over the whole park
	if (park.edges) {
		const lawns = greens.filter(G => { const c = G.reduce((a, q) => [a[0] + q[0] / G.length, a[1] + q[1] / G.length], [0, 0]); return near(c) && inside(c[0], c[1], R) })
		for (const G of lawns) {
			const c = G.reduce((a, q) => [a[0] + q[0] / G.length, a[1] + q[1] / G.length], [0, 0])
			for (let e = 1; e < G.length; e++) {
				const a = G[e - 1], b = G[e], L = Math.hypot(b[0] - a[0], b[1] - a[1]), k = Math.floor(L / S)
				for (let q = 0; q < k; q++) {
					const f = (q + 0.5) / k, x0 = a[0] + (b[0] - a[0]) * f, z0 = a[1] + (b[1] - a[1]) * f
					// step 1.5 m towards the lawn's inside (the side its centroid is on)
					let nx = -(b[1] - a[1]) / L, nz = (b[0] - a[0]) / L
					if ((c[0] - x0) * nx + (c[1] - z0) * nz < 0) { nx = -nx; nz = -nz }
					const x = x0 + nx * 1.5, z = z0 + nz * 1.5
					if (!inside(x, z, G) || inBuilding(x, z) || segs.some(s => segD(x, z, s) < Math.min(s[4], 2))) continue
					if ((tcells.get(key(Math.floor(x / TC) + 32768, Math.floor(z / TC) + 32768)) || []).some(t => Math.hypot(t[0] - x, t[1] - z) < S * 0.6)) continue
					const t = [x, z, park.h * (0.8 + 0.4 * rnd(e, q, 3)), park.r * (0.8 + 0.4 * rnd(e, q, 4))]; out.push(t); addTree(t); planted++
				}
			}
		}
		continue
	}
	for (let i = Math.floor(px0 / S); i <= px1 / S; i++) for (let j = Math.floor(pz0 / S); j <= pz1 / S; j++) {
		const x = (i + 0.2 + 0.6 * rnd(i, j, 1)) * S, z = (j + 0.2 + 0.6 * rnd(i, j, 2)) * S
		if (!inside(x, z, R) || inBuilding(x, z) || segs.some(s => segD(x, z, s) < s[4]) || plazas.some(P => inside(x, z, P))) continue
		let busy = false
		for (let a = -1; a <= 1 && !busy; a++) for (let b = -1; b <= 1 && !busy; b++)
			busy = (tcells.get(key(Math.floor(x / TC) + 32768 + a, Math.floor(z / TC) + 32768 + b)) || []).some(t => Math.hypot(t[0] - x, t[1] - z) < S * 0.6)
		if (busy) continue
		const t = [x, z, park.h * (0.8 + 0.4 * rnd(i, j, 3)), park.r * (0.8 + 0.4 * rnd(i, j, 4))]; out.push(t); addTree(t); planted++
	}
}
console.log('planted park trees', planted)

let x0 = Infinity, z0 = Infinity
for (const [x, z] of out) { x0 = Math.min(x0, x); z0 = Math.min(z0, z) }
x0 = Math.floor(x0); z0 = Math.floor(z0)
const n = out.length, buf = Buffer.alloc(16 + n * 6)
buf.write('TRE1', 0, 'ascii'); buf.writeUInt32LE(n, 4); buf.writeFloatLE(x0, 8); buf.writeFloatLE(z0, 12)
out.forEach(([x, z, h, r], i) => {
	buf.writeUInt16LE(Math.min(65535, Math.round((x - x0) * 2)), 16 + i * 4)
	buf.writeUInt16LE(Math.min(65535, Math.round((z - z0) * 2)), 16 + i * 4 + 2)
	buf[16 + n * 4 + i] = Math.min(255, Math.round(h * 4)) // 0 = no data (an OSM tree): the viewer picks a size
	buf[16 + n * 5 + i] = Math.min(255, Math.round(r * 10))
})
fs.writeFileSync('data/trees.bin', buf)
console.log('trees', n, (buf.length / 1e6).toFixed(1), 'MB')
