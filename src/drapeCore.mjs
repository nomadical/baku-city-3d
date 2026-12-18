// The drape's geometry work (terrain.drapeFine) with no three.js, so a worker can split its own geometry.
// Triangles (and line segments) are split where a straight edge would leave the curved ground by more than
// tol metres; attributes are interpolated linearly, as the rasteriser would.
// max |second difference| / step^2 around each sample (a bound on the bilinear surface's curvature)
export function curvature({ grid, data }) {
	const { w, h, step } = grid, H = data, K = new Float32Array(w * h)
	const c = new Float32Array(w * h)
	for (let j = 1; j < h - 1; j++) for (let i = 1; i < w - 1; i++) {
		const q = j * w + i
		c[q] = Math.max(Math.abs(H[q - 1] + H[q + 1] - 2 * H[q]), Math.abs(H[q - w] + H[q + w] - 2 * H[q]), Math.abs(H[q - w - 1] + H[q + w + 1] - H[q - w + 1] - H[q + w - 1]) / 2) / (step * step)
	}
	for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
		let m = 0
		for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { const jj = j + dj, ii = i + di; if (jj >= 0 && ii >= 0 && jj < h && ii < w) m = Math.max(m, c[jj * w + ii]) }
		K[j * w + i] = m * 1.5
	}
	return K
}
// geo: { attributes: { name: { array, itemSize, normalized } }, index: array or null }; mw: a 4x4 world
// matrix's elements (column-major) or null; ground(x, z) and grid as makeGround's. Returns the split
// geometry the same way, or null if nothing needed splitting.
export function tessellateArrays(geo, mw, ground, grid, K, tol, minLen, lines) {
	const { x0, z0, step, w, h } = grid
	const kAt = (x, z) => { const i = Math.round((x - x0) / step), j = Math.round((z - z0) / step); return i < 0 || j < 0 || i >= w || j >= h ? 0 : K[j * w + i] }
	const names = Object.keys(geo.attributes)
	const pos = geo.attributes.position.array, n0 = pos.length / 3
	const e = mw || [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
	const X = i => e[0] * pos[i * 3] + e[4] * pos[i * 3 + 1] + e[8] * pos[i * 3 + 2] + e[12]
	const Z = i => e[2] * pos[i * 3] + e[6] * pos[i * 3 + 1] + e[10] * pos[i * 3 + 2] + e[14]
	// edge length if it must be split, else 0 (positions of new vertices are read from the grown arrays)
	let P = pos
	const XP = i => e[0] * P[i * 3] + e[4] * P[i * 3 + 1] + e[8] * P[i * 3 + 2] + e[12]
	const ZP = i => e[2] * P[i * 3] + e[6] * P[i * 3 + 1] + e[10] * P[i * 3 + 2] + e[14]
	const need = (a, b) => {
		const ax = XP(a), az = ZP(a), bx = XP(b), bz = ZP(b), L2 = (bx - ax) ** 2 + (bz - az) ** 2
		if (L2 < minLen * minLen) return 0
		const mx = (ax + bx) / 2, mz = (az + bz) / 2
		if (L2 / 8 * Math.max(kAt(ax, az), kAt(mx, mz), kAt(bx, bz)) <= tol && L2 < 4 * step * step) return 0
		return Math.abs(ground(mx, mz) - (ground(ax, az) + ground(bx, bz)) / 2) > tol ? Math.sqrt(L2) : 0
	}
	// quick pass: anything to split at all?
	const src = geo.index || null, ni = src ? src.length : n0
	const I = q => src ? src[q] : q
	let any = false
	const per = lines ? 2 : 3
	for (let q = 0; q + per - 1 < ni && !any; q += per) {
		if (need(I(q), I(q + 1))) any = true
		else if (!lines && (need(I(q + 1), I(q + 2)) || need(I(q + 2), I(q)))) any = true
	}
	if (!any) return null
	// growable copies of every attribute
	let cap = Math.ceil(n0 * 1.25) + 64, count = n0
	const attrs = names.map(n => { const A = geo.attributes[n]; const arr = new A.array.constructor(cap * A.itemSize); arr.set(A.array.subarray(0, n0 * A.itemSize)); return { n, A, s: A.itemSize, arr } })
	const pa = attrs.find(a => a.n === 'position')
	P = pa.arr
	const grow = () => {
		cap = Math.ceil(cap * 1.5)
		for (const a of attrs) { const arr = new a.arr.constructor(cap * a.s); arr.set(a.arr); a.arr = arr }
		P = pa.arr
	}
	const mids = new Map()
	const mid = (a, b) => {
		const key = a < b ? a * 67108864 + b : b * 67108864 + a
		let m = mids.get(key)
		if (m !== undefined) return m
		if (count >= cap) grow()
		m = count++
		for (const at of attrs) { const s = at.s, d = at.arr; for (let c = 0; c < s; c++) d[m * s + c] = (d[a * s + c] + d[b * s + c]) / 2 }
		mids.set(key, m)
		return m
	}
	let out = new Uint32Array(Math.ceil(ni * 1.3) + 64), no = 0
	const push = (...v) => { if (no + v.length > out.length) { const o2 = new Uint32Array(out.length * 2); o2.set(out); out = o2 } for (const x of v) out[no++] = x }
	const stack = []
	for (let q = 0; q + per - 1 < ni; q += per) {
		if (lines) {
			stack.push(I(q), I(q + 1), 0)
			while (stack.length) {
				const d = stack.pop(), b = stack.pop(), a = stack.pop()
				if (d < 10 && need(a, b)) { const m = mid(a, b); stack.push(a, m, d + 1, m, b, d + 1) } else push(a, b)
			}
		} else {
			stack.push(I(q), I(q + 1), I(q + 2), 0)
			while (stack.length) {
				const d = stack.pop(), c = stack.pop(), b = stack.pop(), a = stack.pop()
				if (d >= 12) { push(a, b, c); continue }
				const la = need(a, b), lb = need(b, c), lc = need(c, a)
				if (!la && !lb && !lc) { push(a, b, c); continue }
				if (la >= lb && la >= lc) { const m = mid(a, b); stack.push(a, m, c, d + 1, m, b, c, d + 1) }
				else if (lb >= lc) { const m = mid(b, c); stack.push(a, b, m, d + 1, a, m, c, d + 1) }
				else { const m = mid(c, a); stack.push(a, b, m, d + 1, m, b, c, d + 1) }
			}
		}
	}
	const attributes = {}
	for (const a of attrs) attributes[a.n] = { array: a.arr.slice(0, count * a.s), itemSize: a.s, normalized: a.A.normalized }
	return { attributes, index: count > 65535 ? out.slice(0, no) : Uint16Array.from(out.subarray(0, no)) }
}

