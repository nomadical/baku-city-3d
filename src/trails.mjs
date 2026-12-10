// Fading light trails behind vehicles, long-exposure style.
// Vehicles are a pure function of the clock along a known polyline, so a trail is simply the last
// `length` metres of that polyline behind the vehicle: exact on curves, no history, correct right
// after load, after scrubbing and in time-lapse.
import * as THREE from 'three'

// projected copy of a path's points, cached on the path object
function xz(path, proj) {
	if (!path._xz) path._xz = path.pts.map(([lon, lat]) => proj(lon, lat))
	return path._xz
}

export function createTrails(proj, maxQuads = 60000) {
	const pos = new Float32Array(maxQuads * 4 * 3)
	const col = new Float32Array(maxQuads * 4 * 3)
	const idx = new Uint32Array(maxQuads * 6)
	for (let q = 0; q < maxQuads; q++) {
		const v = q * 4
		idx.set([v, v + 1, v + 2, v + 1, v + 3, v + 2], q * 6)
	}
	const g = new THREE.BufferGeometry()
	g.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage))
	g.setAttribute('color', new THREE.BufferAttribute(col, 3).setUsage(THREE.DynamicDrawUsage))
	g.setIndex(new THREE.BufferAttribute(idx, 1))
	g.setDrawRange(0, 0)
	const mat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false })
	const mesh = new THREE.Mesh(g, mat)
	mesh.frustumCulled = false
	mesh.renderOrder = 4

	let q = 0
	const c = new THREE.Color()
	// one quad per polyline segment from the vehicle back `length` metres, alpha (= brightness,
	// additive) falling from `head` at the vehicle to 0 at the tail
	// lift(path, d): optional height of the path at distance d (bridges)
	function add(v, length, width, y, colour, head, lift = null) {
		const path = v.path
		if (!path || v.dist == null) return
		const P = xz(path, proj), cum = path.cum
		const d1 = v.dist, d0 = Math.max(0, d1 - length)
		if (d1 - d0 < 1) return
		// binary search: last vertex at or before d1
		let lo = 0, hi = cum.length - 1
		while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cum[m] <= d1) lo = m; else hi = m }
		const at = (i, d) => { // point at distance d on segment i..i+1
			const s = cum[i + 1] - cum[i] || 1, t = Math.min(Math.max((d - cum[i]) / s, 0), 1)
			return [P[i][0] + (P[i + 1][0] - P[i][0]) * t, P[i][1] + (P[i + 1][1] - P[i][1]) * t]
		}
		c.set(colour)
		let pHead = at(lo, d1), dHead = d1
		for (let i = lo; i >= 0 && q < maxQuads; i--) {
			const dTail = Math.max(cum[i], d0)
			const pTail = dTail === cum[i] ? P[i] : at(i, dTail)
			const dx = pHead[0] - pTail[0], dz = pHead[1] - pTail[1]
			const L = Math.hypot(dx, dz)
			if (L > 0.01) {
				const nx = (-dz / L) * width / 2, nz = (dx / L) * width / 2
				const aH = head * (1 - (d1 - dHead) / length), aT = head * (1 - (d1 - dTail) / length)
				const o = q * 12
				const yH = lift ? y + lift(path, dHead) : y, yT = lift ? y + lift(path, dTail) : y
				pos.set([pHead[0] + nx, yH, pHead[1] + nz, pHead[0] - nx, yH, pHead[1] - nz, pTail[0] + nx, yT, pTail[1] + nz, pTail[0] - nx, yT, pTail[1] - nz], o)
				col.set([c.r * aH, c.g * aH, c.b * aH, c.r * aH, c.g * aH, c.b * aH, c.r * aT, c.g * aT, c.b * aT, c.r * aT, c.g * aT, c.b * aT], o)
				q++
			}
			if (dTail <= d0) break
			pHead = pTail; dHead = dTail
		}
	}

	return {
		mesh,
		begin() { q = 0 },
		add,
		end() {
			g.setDrawRange(0, q * 6)
			// upload only the quads written this frame (addUpdateRange: three r159+)
			for (const attr of [g.attributes.position, g.attributes.color]) {
				if (attr.addUpdateRange) { attr.clearUpdateRanges(); if (q) attr.addUpdateRange(0, q * 12) }
				attr.needsUpdate = true
			}
		},
		get quads() { return q }
	}
}
