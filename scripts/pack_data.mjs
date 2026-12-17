// Writes the wire versions of the big data files (src/packed.mjs reads them): data/<name>.pack.json for
// the JSON documents full of coordinates, data/buildings_gba.bin for the satellite-traced houses. Each is
// decoded again and compared with its source before it is written. Run after rebuilding any of them:
//   node scripts/pack_data.mjs          (write)
//   node scripts/pack_data.mjs --check  (exit 1 if a packed file no longer matches its source)
import fs from 'fs'
import { unpackJSON, gbaFromBin } from '../src/packed.mjs'

const JSONS = ['roads', 'buildings', 'green', 'water', 'park_detail', 'bus_routes_osm', 'rail']
const check = process.argv.includes('--check')
let stale = 0

const isPts = a => Array.isArray(a) && a.length >= 2 && a.every(p => Array.isArray(p) && p.length === 2 && typeof p[0] === 'number' && typeof p[1] === 'number' && Math.abs(p[0]) <= 180 && Math.abs(p[1]) <= 90)
function enc(v) {
	if (isPts(v)) {
		for (const [q, Q] of [[6, 1e6], [7, 1e7]]) {
			const o = []
			let px = 0, py = 0, ok = true
			for (const [x, y] of v) {
				const X = Math.round(x * Q), Y = Math.round(y * Q)
				if (X / Q !== x || Y / Q !== y) { ok = false; break }
				o.push(X - px, Y - py); px = X; py = Y
			}
			if (ok) return q === 6 ? { $d: o } : { $d: o, $q: 7 }
		}
		return v.map(enc) // finer than that: kept as it is
	}
	if (Array.isArray(v)) return v.map(enc)
	if (v && typeof v === 'object') { const o = {}; for (const k in v) o[k] = enc(v[k]); return o }
	return v
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

for (const name of JSONS) {
	const src = `data/${name}.json`, out = `data/${name}.pack.json`
	if (!fs.existsSync(src)) continue
	const text = fs.readFileSync(src, 'utf8'), doc = JSON.parse(text)
	const packed = JSON.stringify({ $packed: 1, data: enc(doc) })
	if (!same(unpackJSON(JSON.parse(packed)), doc)) throw new Error(`${name}: the packed file would not decode to its source`)
	if (check) { if (!fs.existsSync(out) || fs.readFileSync(out, 'utf8') !== packed) { console.log(`stale: ${out}`); stale++ } continue }
	fs.writeFileSync(out, packed)
	console.log(`${out}: ${(text.length / 1024) | 0} -> ${(packed.length / 1024) | 0} KB`)
}

// the houses
{
	const src = 'data/buildings_gba.json', out = 'data/buildings_gba.bin'
	const doc = JSON.parse(fs.readFileSync(src, 'utf8')), B = doc.buildings, n = B.length
	let k = 0
	for (const a of B) k += a.length - 3
	const buf = new ArrayBuffer(32 + n * 12 + k * 2), v = new DataView(buf)
	v.setUint32(0, 0x31414247, true); v.setUint32(4, n, true)
	v.setFloat64(8, doc.center[0], true); v.setFloat64(16, doc.center[1], true); v.setFloat64(24, doc.q, true)
	const H = new Uint16Array(buf, 32, n), C = new Uint16Array(buf, 32 + n * 2, n)
	const X = new Int32Array(buf, 32 + n * 4, n), Y = new Int32Array(buf, 32 + n * 8, n)
	const lo = new Uint8Array(buf, 32 + n * 12, k), hi = new Uint8Array(buf, 32 + n * 12 + k, k)
	let px = 0, py = 0, j = 0
	B.forEach((a, i) => {
		if (a[0] > 65535 || (a.length - 1) / 2 > 65535) throw new Error(`house ${i}: out of range`)
		H[i] = a[0]; C[i] = (a.length - 1) / 2
		X[i] = a[1] - px; Y[i] = a[2] - py; px = a[1]; py = a[2]
		for (let t = 3; t < a.length; t++, j++) {
			if (a[t] < -32768 || a[t] > 32767) throw new Error(`house ${i}: a step too long for 16 bits`)
			lo[j] = a[t] & 255; hi[j] = (a[t] >> 8) & 255
		}
	})
	const back = gbaFromBin(buf)
	if (!same(back.buildings, B) || back.q !== doc.q || !same(back.center, doc.center)) throw new Error('buildings_gba: the binary would not decode to its source')
	const bytes = Buffer.from(buf)
	if (check) { if (!fs.existsSync(out) || !fs.readFileSync(out).equals(bytes)) { console.log(`stale: ${out}`); stale++ } }
	else { fs.writeFileSync(out, bytes); console.log(`${out}: ${(fs.statSync(src).size / 1024) | 0} -> ${(bytes.length / 1024) | 0} KB`) }
}
if (check) { console.log(stale ? `${stale} stale` : 'all packed files match their sources'); process.exit(stale ? 1 : 0) }
