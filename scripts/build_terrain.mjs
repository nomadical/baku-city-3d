// Terrain heightmap for the city: SRTM-derived "Terrarium" elevation tiles (Mapzen / AWS Open Data,
// zoom 13, ~12 m pixels over Baku, source ~30 m) resampled onto a 30 m grid in scene metres, sea level
// (the Caspian, about -27 m) as 0. SRTM is a surface model: a morphological opening (min then max
// filter) strips building-sized bumps before a Gaussian smooths it; water cells (and the edge of the grid)
// are pulled down to 0 so the land meets the sea and the flat plane beyond the grid.
// Output: data/terrain.png, heights in centimetres as 16-bit (R high byte, G low byte), and the grid in
// data/terrain.json. Tiles are cached in raw/terrain/.
// Usage: node scripts/build_terrain.mjs
import fs from 'node:fs'
import zlib from 'node:zlib'

const LON0 = 49.85, LAT0 = 40.375 // index.html's projection origin
const KX = Math.cos(LAT0 * Math.PI / 180) * 111320, KY = 110540
const BOX = { lon0: 49.70, lon1: 50.10, lat0: 40.27, lat1: 40.53 }
const STEP = 30, Z = 13, SEA = -27.2
const cache = 'raw/terrain'
fs.mkdirSync(cache, { recursive: true })

// --- minimal PNG decoder (8-bit RGB/RGBA, not interlaced): enough for terrarium tiles
function decodePng(buf) {
	let p = 8, w, h, ct, idat = []
	while (p < buf.length) {
		const len = buf.readUInt32BE(p), type = buf.toString('ascii', p + 4, p + 8), data = buf.subarray(p + 8, p + 8 + len)
		if (type === 'IHDR') { w = data.readUInt32BE(0); h = data.readUInt32BE(4); ct = data[9]; if (data[8] !== 8 || data[12]) throw new Error('unsupported png') }
		if (type === 'IDAT') idat.push(data)
		p += 12 + len
	}
	const bpp = ct === 6 ? 4 : ct === 2 ? 3 : (() => { throw new Error('colour type ' + ct) })()
	const raw = zlib.inflateSync(Buffer.concat(idat)), stride = w * bpp, out = Buffer.alloc(h * stride)
	for (let y = 0; y < h; y++) {
		const f = raw[y * (stride + 1)], src = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1))
		for (let x = 0; x < stride; x++) {
			const a = x >= bpp ? out[y * stride + x - bpp] : 0, b = y ? out[(y - 1) * stride + x] : 0, c = x >= bpp && y ? out[(y - 1) * stride + x - bpp] : 0
			let v = src[x]
			if (f === 1) v += a; else if (f === 2) v += b; else if (f === 3) v += (a + b) >> 1
			else if (f === 4) { const pp = a + b - c, pa = Math.abs(pp - a), pb = Math.abs(pp - b), pc = Math.abs(pp - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c }
			out[y * stride + x] = v & 255
		}
	}
	return { w, h, bpp, data: out }
}
function encodePng(w, h, rgb) {
	const raw = Buffer.alloc(h * (w * 3 + 1))
	for (let y = 0; y < h; y++) { raw[y * (w * 3 + 1)] = 0; rgb.copy(raw, y * (w * 3 + 1) + 1, y * w * 3, (y + 1) * w * 3) }
	const crcT = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c })
	const crc = b => { let c = -1; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0 }
	const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]) }
	const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2
	return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))])
}

// --- tiles covering the box
const n = 2 ** Z
const tx = lon => (lon + 180) / 360 * n
const ty = lat => (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * n
const X0 = Math.floor(tx(BOX.lon0)), X1 = Math.floor(tx(BOX.lon1)), Y0 = Math.floor(ty(BOX.lat1)), Y1 = Math.floor(ty(BOX.lat0))
const tiles = new Map()
for (let x = X0; x <= X1; x++) for (let y = Y0; y <= Y1; y++) {
	const f = `${cache}/${Z}_${x}_${y}.png`
	if (!fs.existsSync(f)) {
		const r = await fetch(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${Z}/${x}/${y}.png`)
		if (!r.ok) throw new Error(`tile ${x}/${y}: ${r.status}`)
		fs.writeFileSync(f, Buffer.from(await r.arrayBuffer()))
	}
	tiles.set(`${x}/${y}`, decodePng(fs.readFileSync(f)))
}
const elevAt = (lon, lat) => { // bilinear over tile pixels
	const fx = tx(lon) * 256 - 0.5, fy = ty(lat) * 256 - 0.5
	const px = Math.floor(fx), py = Math.floor(fy), ax = fx - px, ay = fy - py
	const e = (X, Y) => { const t = tiles.get(`${X >> 8}/${Y >> 8}`), i = ((Y & 255) * 256 + (X & 255)) * t.bpp; return t.data[i] * 256 + t.data[i + 1] + t.data[i + 2] / 256 - 32768 }
	return (e(px, py) * (1 - ax) + e(px + 1, py) * ax) * (1 - ay) + (e(px, py + 1) * (1 - ax) + e(px + 1, py + 1) * ax) * ay
}

// --- grid in scene metres (x east, z south), cell centres at x0 + i * STEP
const x0 = Math.ceil((BOX.lon0 - LON0) * KX / STEP) * STEP, x1 = Math.floor((BOX.lon1 - LON0) * KX / STEP) * STEP
const z0 = Math.ceil(-(BOX.lat1 - LAT0) * KY / STEP) * STEP, z1 = Math.floor(-(BOX.lat0 - LAT0) * KY / STEP) * STEP
const W = (x1 - x0) / STEP + 1, H = (z1 - z0) / STEP + 1
let g = new Float32Array(W * H), water = new Uint8Array(W * H)
for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
	const lon = LON0 + (x0 + i * STEP) / KX, lat = LAT0 - (z0 + j * STEP) / KY
	const e = elevAt(lon, lat) - SEA
	g[j * W + i] = e; water[j * W + i] = e < 0.6 ? 1 : 0
}

// --- the OSM sea (data/water.json, the coastline the city draws) is water whatever SRTM says; its
// islands are land again. Scanline fill per grid row (even-odd over all rings).
{
	const doc = JSON.parse(fs.readFileSync('data/water.json', 'utf8'))
	const rings = [doc.sea, ...(doc.islands || [])].map(r => r.map(([lon, lat]) => [(lon - LON0) * KX, -(lat - LAT0) * KY]))
	for (let j = 0; j < H; j++) {
		const z = z0 + j * STEP, xs = []
		for (const R of rings) for (let a = 0, b = R.length - 1; a < R.length; b = a++) {
			const [xa, za] = R[a], [xb, zb] = R[b]
			if ((za > z) !== (zb > z)) xs.push(xa + (z - za) / (zb - za) * (xb - xa))
		}
		xs.sort((p, q) => p - q)
		for (let k = 0; k + 1 < xs.length; k += 2)
			for (let i = Math.max(0, Math.ceil((xs[k] - x0) / STEP)); i <= Math.min(W - 1, Math.floor((xs[k + 1] - x0) / STEP)); i++) { water[j * W + i] = 1; g[j * W + i] = Math.min(g[j * W + i], 0) }
	}
}

// --- opening: min then max over a disc of radius r cells (removes bumps narrower than ~2r cells)
function morph(a, r, op) {
	const tmp = new Float32Array(W * H), out = new Float32Array(W * H)
	for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { let m = a[j * W + i]; for (let d = -r; d <= r; d++) { const ii = Math.min(W - 1, Math.max(0, i + d)); m = op(m, a[j * W + ii]) } tmp[j * W + i] = m }
	for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { let m = tmp[j * W + i]; for (let d = -r; d <= r; d++) { const jj = Math.min(H - 1, Math.max(0, j + d)); m = op(m, tmp[jj * W + i]) } out[j * W + i] = m }
	return out
}
g = morph(morph(g, 2, Math.min), 2, Math.max)
function blur(a, sigma) {
	const r = Math.ceil(sigma * 2.5), k = []; let s = 0
	for (let d = -r; d <= r; d++) { const v = Math.exp(-d * d / (2 * sigma * sigma)); k.push(v); s += v }
	for (let d = 0; d < k.length; d++) k[d] /= s
	const tmp = new Float32Array(W * H), out = new Float32Array(W * H)
	for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { let v = 0; for (let d = -r; d <= r; d++) v += k[d + r] * a[j * W + Math.min(W - 1, Math.max(0, i + d))]; tmp[j * W + i] = v }
	for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { let v = 0; for (let d = -r; d <= r; d++) v += k[d + r] * tmp[Math.min(H - 1, Math.max(0, j + d)) * W + i]; out[j * W + i] = v }
	return out
}
g = blur(g, 2) // ~60 m

// --- level pads: a stadium's pitch is flat whatever the hill around it does. Cells inside the ring take
// the ring's mean height, cells within PAD m of it blend back to the surrounding ground.
// Tofiq Bahramov Stadium: the stands' front (data/landmarks.json, from OSM). National Flag Square: the
// platform is a model (src/flagSquare.mjs), but SRTM caught its bulk as a hill: its outline is levelled
// to the ground around it instead (around: the mean of the blend zone outside the ring)
{
	const lm = JSON.parse(fs.readFileSync('data/landmarks.json', 'utf8')), PAD = 60
	for (const { ring, around } of [{ ring: lm.bahramovStadium?.inner }, { ring: lm.flagSquare?.ring, around: true }].filter(p => p.ring)) {
		const P = ring.map(([lon, lat]) => [(lon - LON0) * KX, -(lat - LAT0) * KY])
		const inRing = (x, z) => { let s = false; for (let a = 0, b = P.length - 1; a < P.length; b = a++) { const [xa, za] = P[a], [xb, zb] = P[b]; if ((za > z) !== (zb > z) && x < (xb - xa) * (z - za) / (zb - za) + xa) s = !s } return s }
		const edge = (x, z) => { let d = Infinity; for (let a = 0; a < P.length; a++) { const p = P[a], q = P[(a + 1) % P.length], dx = q[0] - p[0], dz = q[1] - p[1], t = Math.max(0, Math.min(1, ((x - p[0]) * dx + (z - p[1]) * dz) / (dx * dx + dz * dz || 1))); d = Math.min(d, Math.hypot(x - p[0] - dx * t, z - p[1] - dz * t)) } return d }
		const cells = []
		let sum = 0, n = 0
		for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
			const x = x0 + i * STEP, z = z0 + j * STEP, inside = inRing(x, z), d = inside ? 0 : edge(x, z)
			if (d > PAD) continue
			cells.push([j * W + i, d]); if (around ? !inside && d > PAD / 2 : inside) { sum += g[j * W + i]; n++ }
		}
		const level = n ? sum / n : g[cells[0][0]]
		for (const [k, d] of cells) { const t = d / PAD, w = 1 - t * t * (3 - 2 * t); g[k] = g[k] * (1 - w) + level * w }
		console.log('level pad', n, 'cells at', level.toFixed(1), 'm')
	}
}

// --- down to 0 at the water and the grid's edge: height capped by distance (chamfer transform)
const dist = new Float32Array(W * H).fill(1e9)
for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) if (water[j * W + i] || i === 0 || j === 0 || i === W - 1 || j === H - 1) dist[j * W + i] = 0
const D1 = STEP, D2 = STEP * Math.SQRT2
for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
	let d = dist[j * W + i]
	if (i) d = Math.min(d, dist[j * W + i - 1] + D1)
	if (j) d = Math.min(d, dist[(j - 1) * W + i] + D1, i ? dist[(j - 1) * W + i - 1] + D2 : 1e9, i < W - 1 ? dist[(j - 1) * W + i + 1] + D2 : 1e9)
	dist[j * W + i] = d
}
for (let j = H - 1; j >= 0; j--) for (let i = W - 1; i >= 0; i--) {
	let d = dist[j * W + i]
	if (i < W - 1) d = Math.min(d, dist[j * W + i + 1] + D1)
	if (j < H - 1) d = Math.min(d, dist[(j + 1) * W + i] + D1, i < W - 1 ? dist[(j + 1) * W + i + 1] + D2 : 1e9, i ? dist[(j + 1) * W + i - 1] + D2 : 1e9)
	dist[j * W + i] = d
}
let max = 0
const rgb = Buffer.alloc(W * H * 3)
for (let k = 0; k < W * H; k++) {
	const h = Math.max(0, Math.min(g[k], dist[k] * 0.08)) // within 100 m of water at most 8 m up
	const dm = Math.round(h * 100); max = Math.max(max, h)
	rgb[k * 3] = dm >> 8; rgb[k * 3 + 1] = dm & 255
}
fs.writeFileSync('data/terrain.png', encodePng(W, H, rgb))
fs.writeFileSync('data/terrain.json', JSON.stringify({ x0, z0, step: STEP, w: W, h: H, unit: 0.01, source: 'SRTM via Terrarium tiles (Mapzen, AWS Open Data)' }))
console.log(`terrain ${W}x${H} @ ${STEP} m, max ${max.toFixed(1)} m ->`, fs.statSync('data/terrain.png').size, 'bytes')
