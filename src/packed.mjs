// Smaller files for the wire (scripts/pack_data.mjs writes them from the data/*.json the scripts keep using):
// - data/<name>.pack.json: the same document, each list of [lon, lat] points as { $d: [x, y, dx, dy, ...] }
//   in millionths of a degree (ten-millionths with $q: 7, as OSM's own), which gzips to about 60%;
// - data/buildings_gba.bin: the satellite-traced houses as typed arrays (about 80% of the JSON, gzipped).
// Both decode to exactly the documents they were made from. No three.js: the house worker imports it too.

export function unpackJSON(v) {
	if (Array.isArray(v)) { for (let i = 0; i < v.length; i++) v[i] = unpackJSON(v[i]); return v }
	if (!v || typeof v !== 'object') return v
	if (v.$d) {
		const d = v.$d, out = new Array(d.length / 2), Q = v.$q === 7 ? 1e7 : 1e6
		let x = 0, y = 0
		for (let i = 0; i < d.length; i += 2) { x += d[i]; y += d[i + 1]; out[i / 2] = [x / Q, y / Q] }
		return out
	}
	if (v.$packed) return unpackJSON(v.data)
	for (const k in v) v[k] = unpackJSON(v[k])
	return v
}

// the packed variant of a JSON file if there is one, else the file itself; null if neither loads
export function fetchJSON(url) {
	const packed = url.replace(/\.json(\?|$)/, '.pack.json$1')
	const plain = () => fetch(url).then(r => (r.ok ? r.json() : null)).catch(() => null)
	if (packed === url) return plain()
	return fetch(packed).then(r => (r.ok ? r.json() : null)).catch(() => null).then(d => (d ? unpackJSON(d) : plain()))
}

// data/buildings_gba.bin -> the document of data/buildings_gba.json: { center, q, buildings: [[h dm, x0, y0, dx, dy, ...], ...] }
// Layout (little-endian): 'GBA1', n u32, centre lon, lat f64, q f64; heights u16[n]; points per house u16[n];
// first point, as the change from the previous house's, i32[n] x then i32[n] y; then every house's steps
// (int16 dx, dy, ...) as all their low bytes followed by all their high bytes.
export function gbaFromBin(buf) {
	const v = new DataView(buf)
	if (v.getUint32(0, true) !== 0x31414247) return null // 'GBA1'
	const n = v.getUint32(4, true), center = [v.getFloat64(8, true), v.getFloat64(16, true)], q = v.getFloat64(24, true)
	let o = 32
	const H = new Uint16Array(buf, o, n); o += n * 2
	const C = new Uint16Array(buf, o, n); o += n * 2
	const X = new Int32Array(buf, o, n); o += n * 4
	const Y = new Int32Array(buf, o, n); o += n * 4
	let k = 0
	for (let i = 0; i < n; i++) k += (C[i] - 1) * 2
	const lo = new Uint8Array(buf, o, k), hi = new Uint8Array(buf, o + k, k)
	const buildings = new Array(n)
	let x = 0, y = 0, j = 0
	for (let i = 0; i < n; i++) {
		x += X[i]; y += Y[i]
		const m = (C[i] - 1) * 2, a = new Array(3 + m)
		a[0] = H[i]; a[1] = x; a[2] = y
		for (let t = 0; t < m; t++, j++) a[3 + t] = (lo[j] | (hi[j] << 8)) << 16 >> 16
		buildings[i] = a
	}
	return { center, q, buildings }
}

// the houses: the binary file if it loads, else the JSON
export function fetchGba(jsonUrl) {
	const bin = jsonUrl.replace(/\.json(\?|$)/, '.bin$1')
	return fetch(bin).then(r => (r.ok ? r.arrayBuffer() : null)).catch(() => null)
		.then(b => (b && gbaFromBin(b)) || fetch(jsonUrl).then(r => (r.ok ? r.json() : null)).catch(() => null))
}
