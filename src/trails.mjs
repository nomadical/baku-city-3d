// Fading light trails behind vehicles, long-exposure style.
// Vehicles are a pure function of the clock along a known polyline, so a trail is simply the last
// `length` metres of that polyline behind the vehicle: exact on curves, no history, correct right
// after load, after scrubbing and in time-lapse.
import * as THREE from 'three'

// projected copy of a path's points, flat (x0, z0, x1, z1, ...), cached on the path object (a bus route's
// lane when it has one: busSim.attachLanes, flat lon, lat, with laneD the route distance of each lane point)
function xz(path, proj) {
	if (path._trailXz) return path._trailXz
	const L = path.lane, n = L ? L.length / 2 : path.pts.length, P = path._trailXz = new Float32Array(n * 2)
	for (let i = 0; i < n; i++) {
		const [x, z] = L ? proj(L[i * 2], L[i * 2 + 1]) : proj(path.pts[i][0], path.pts[i][1])
		P[i * 2] = x; P[i * 2 + 1] = z
	}
	return P
}

export function createTrails(proj, maxQuads = 60000) {
	const pos = new Float32Array(maxQuads * 4 * 3)
	const colArr = new Float32Array(maxQuads * 4 * 3)
	const idx = new Uint32Array(maxQuads * 6)
	for (let q = 0; q < maxQuads; q++) {
		const v = q * 4
		idx.set([v, v + 1, v + 2, v + 1, v + 3, v + 2], q * 6)
	}
	const g = new THREE.BufferGeometry()
	g.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage))
	g.setAttribute('color', new THREE.BufferAttribute(colArr, 3).setUsage(THREE.DynamicDrawUsage))
	g.setIndex(new THREE.BufferAttribute(idx, 1))
	g.setDrawRange(0, 0)
	const mat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false })
	const mesh = new THREE.Mesh(g, mat)
	mesh.frustumCulled = false
	mesh.renderOrder = 4

	let q = 0
	const parsed = new Map() // colour strings and numbers, parsed once
	// the view of the frame (begin(camera)): trails wholly off screen are skipped, and far ones drawn with
	// fewer, longer quads (a vertex every STEP x distance metres at least: about 8 px on a 900 px screen)
	const frustum = new THREE.Frustum(), pv = new THREE.Matrix4(), sphere = new THREE.Sphere()
	let view = false, cx = 0, cy = 0, cz = 0
	const STEP = 0.008
	// one quad per polyline segment from the vehicle back `length` metres, alpha (= brightness,
	// additive) falling from `head` at the vehicle to 0 at the tail
	// lift(path, d): optional height of the path at distance d (bridges)
	function add(v, length, width, y, colour, head, lift = null) {
		const path = v.path
		if (!path || v.dist == null) return
		const P = xz(path, proj), cum = path.laneD || path.cum
		const d1 = v.dist, d0 = Math.max(0, d1 - length)
		if (d1 - d0 < 1) return
		// last vertex at or before d1: where it was last frame or the next, else a binary search
		let lo = v._tlo | 0
		const top = cum.length - 1
		if (!(lo < top && cum[lo] <= d1 && cum[lo + 1] > d1)) {
			if (lo + 1 < top && cum[lo + 1] <= d1 && cum[lo + 2] > d1) lo++
			else { lo = 0; let hi = top; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cum[m] <= d1) lo = m; else hi = m } }
		}
		v._tlo = lo
		let col = colour
		if (!colour.isColor) { col = parsed.get(colour); if (!col) parsed.set(colour, col = new THREE.Color(colour)) }
		const cr = col.r, cg = col.g, cb = col.b, hw = width / 2
		// head point: on segment lo at d1
		let s = cum[lo + 1] - cum[lo] || 1, t = Math.min(Math.max((d1 - cum[lo]) / s, 0), 1)
		let hx = P[lo * 2] + (P[lo * 2 + 2] - P[lo * 2]) * t, hz = P[lo * 2 + 1] + (P[lo * 2 + 3] - P[lo * 2 + 1]) * t, dHead = d1
		let yH = lift ? y + lift(path, dHead) : y
		let minStep = 0
		if (view) {
			sphere.center.set(hx, yH, hz); sphere.radius = d1 - d0 + 20
			if (!frustum.intersectsSphere(sphere)) return
			minStep = Math.hypot(hx - cx, yH - cy, hz - cz) * STEP
		}
		for (let i = lo; i >= 0 && q < maxQuads; i--) {
			const dTail = Math.max(cum[i], d0)
			if (dHead - dTail < minStep && dTail > d0 && i > 0) {
				// far: the quad runs on to the last vertex at least minStep back (or to the tail), found by search
				const to = Math.max(dHead - minStep, d0)
				let a = 0, b = i
				while (b - a > 1) { const m = (a + b) >> 1; if (cum[m] <= to) a = m; else b = m }
				i = a + 1
				continue
			}
			let tx, tz
			if (dTail === cum[i]) { tx = P[i * 2]; tz = P[i * 2 + 1] }
			else { s = cum[i + 1] - cum[i] || 1; t = Math.min(Math.max((dTail - cum[i]) / s, 0), 1); tx = P[i * 2] + (P[i * 2 + 2] - P[i * 2]) * t; tz = P[i * 2 + 1] + (P[i * 2 + 3] - P[i * 2 + 1]) * t }
			const dx = hx - tx, dz = hz - tz, L = Math.hypot(dx, dz)
			const yT = lift ? y + lift(path, dTail) : y
			if (L > 0.01) {
				const nx = (-dz / L) * hw, nz = (dx / L) * hw
				const aH = head * (1 - (d1 - dHead) / length), aT = head * (1 - (d1 - dTail) / length)
				const o = q * 12
				pos[o] = hx + nx; pos[o + 1] = yH; pos[o + 2] = hz + nz
				pos[o + 3] = hx - nx; pos[o + 4] = yH; pos[o + 5] = hz - nz
				pos[o + 6] = tx + nx; pos[o + 7] = yT; pos[o + 8] = tz + nz
				pos[o + 9] = tx - nx; pos[o + 10] = yT; pos[o + 11] = tz - nz
				col3(o, cr * aH, cg * aH, cb * aH); col3(o + 3, cr * aH, cg * aH, cb * aH)
				col3(o + 6, cr * aT, cg * aT, cb * aT); col3(o + 9, cr * aT, cg * aT, cb * aT)
				q++
			}
			if (dTail <= d0) break
			hx = tx; hz = tz; dHead = dTail; yH = yT
		}
	}
	const col3 = (o, r, g, b) => { colArr[o] = r; colArr[o + 1] = g; colArr[o + 2] = b }

	return {
		mesh,
		// camera: the view the trails are for (none: every trail, at full detail)
		begin(camera) {
			q = 0
			view = !!camera
			if (view) {
				frustum.setFromProjectionMatrix(pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), camera.coordinateSystem, camera.reversedDepth)
				cx = camera.position.x; cy = camera.position.y; cz = camera.position.z
			}
		},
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
