// Footprint geometry with no three.js, so a worker can import it (workers don't get the page's import map).

function hull(P) {
	const pts = [...P].sort((a, b) => a[0] - b[0] || a[1] - b[1])
	const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
	const lo = [], hi = []
	for (const p of pts) { while (lo.length > 1 && cross(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p) }
	for (const p of pts.reverse()) { while (hi.length > 1 && cross(hi[hi.length - 2], hi[hi.length - 1], p) <= 0) hi.pop(); hi.push(p) }
	return lo.slice(0, -1).concat(hi.slice(0, -1))
}

// minimum-area bounding rectangle (rotating calipers over the hull edges): centre, long axis, half sizes
export function orientedBox(P) {
	const H = hull(P)
	let best = null
	for (let i = 0; i < H.length; i++) {
		const p = H[i], q = H[(i + 1) % H.length]
		let ax = q[0] - p[0], az = q[1] - p[1]; const l = Math.hypot(ax, az); if (l < 1e-6) continue; ax /= l; az /= l
		let minA = Infinity, maxA = -Infinity, minB = Infinity, maxB = -Infinity
		for (const [x, z] of H) { const a = x * ax + z * az, b = -x * az + z * ax; minA = Math.min(minA, a); maxA = Math.max(maxA, a); minB = Math.min(minB, b); maxB = Math.max(maxB, b) }
		const area = (maxA - minA) * (maxB - minB)
		if (!best || area < best.area) best = { area, ax, az, minA, maxA, minB, maxB }
	}
	if (!best) return null
	let { ax, az, minA, maxA, minB, maxB } = best
	const ca = (minA + maxA) / 2, cb = (minB + maxB) / 2
	let hl = (maxA - minA) / 2, hs = (maxB - minB) / 2
	let ux = ax, uz = az, vx = -az, vz = ax // u: first axis, v: perpendicular
	if (hs > hl) { [hl, hs] = [hs, hl]; [ux, uz, vx, vz] = [vx, vz, -ux, -uz] }
	const cx = ca * ax - cb * az, cz = ca * az + cb * ax
	return { cx, cz, ux, uz, vx, vz, hl, hs, area: best.area }
}
