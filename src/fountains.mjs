// Fountains from OSM (data/fountains.json): mapped basins get a stone rim and a water surface, points
// a round basin of an assumed size; jets play in each (points inside a mapped basin mark its jets, else
// they are spread over it). Jets are lit at night.
import * as THREE from 'three'
import * as BufferGeometryUtils from 'three/addons/utils/BufferGeometryUtils.js'
import earcut from 'https://esm.sh/earcut@2.2.4'

const RIM_W = 0.45, RIM_TOP = 0.6, WATER_Y = 0.46, POINT_R = 3
const inside = ([x, z], P) => {
	let c = false
	for (let i = 0, j = P.length - 1; i < P.length; j = i++)
		if ((P[i][1] > z) !== (P[j][1] > z) && x < (P[j][0] - P[i][0]) * (z - P[i][1]) / (P[j][1] - P[i][1]) + P[i][0]) c = !c
	return c
}
const signedArea = P => { let a = 0; for (let i = 0; i < P.length; i++) { const p = P[i], q = P[(i + 1) % P.length]; a += p[0] * q[1] - q[0] * p[1] } return a / 2 }
const edgeDist = ([x, z], P) => {
	let d = Infinity
	for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
		const [ax, az] = P[j], [bx, bz] = P[i], dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1
		const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2))
		d = Math.min(d, Math.hypot(x - ax - dx * t, z - az - dz * t))
	}
	return d
}

// flat-shaded triangles from a [x, y, z] soup
function soup(tris, nrm) {
	const g = new THREE.BufferGeometry()
	g.setAttribute('position', new THREE.Float32BufferAttribute(tris, 3))
	g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3))
	return g
}

export function buildFountains(doc, proj, { exclude = [] } = {}) {
	const ex = exclude.map(r => r.map(([lon, lat]) => proj(lon, lat)))
	const skip = p => ex.some(R => inside(p, R))
	const rim = [], rimN = [], water = [], waterN = [], jets = [], basins = []
	for (const b of doc.basins || []) {
		let P = b.r.slice(0, -1).map(([lon, lat]) => proj(lon, lat))
		if (P.length < 3) continue
		const A = signedArea(P)
		if (Math.abs(A) < 4 || skip(P[0])) continue
		if (A < 0) P = P.reverse() // counter-clockwise in x/z as earcut sees it
		if (b.still) P.jets = -1 // a still pool
		basins.push(P)
		// outward offset (miter, clamped) for the rim's outer edge
		const n = P.length, O = []
		for (let i = 0; i < n; i++) {
			const a = P[(i + n - 1) % n], p = P[i], c = P[(i + 1) % n]
			const e1 = [p[0] - a[0], p[1] - a[1]], e2 = [c[0] - p[0], c[1] - p[1]]
			const l1 = Math.hypot(...e1) || 1, l2 = Math.hypot(...e2) || 1
			const n1 = [e1[1] / l1, -e1[0] / l1], n2 = [e2[1] / l2, -e2[0] / l2]
			let mx = n1[0] + n2[0], mz = n1[1] + n2[1]
			const ml = Math.hypot(mx, mz) || 1; mx /= ml; mz /= ml
			const k = Math.min(3, 1 / Math.max(0.3, mx * n1[0] + mz * n1[1]))
			O.push([p[0] + mx * RIM_W * k, p[1] + mz * RIM_W * k])
		}
		// is the offset outward? (it is when the outer ring is the larger one)
		const out = Math.abs(signedArea(O)) > Math.abs(A) ? O : P.map((p, i) => [2 * p[0] - O[i][0], 2 * p[1] - O[i][1]])
		const quad = (a, b, c, d, nx, ny, nz) => { rim.push(...a, ...b, ...c, ...a, ...c, ...d); for (let k = 0; k < 6; k++) rimN.push(nx, ny, nz) }
		for (let i = 0; i < n; i++) {
			const j = (i + 1) % n, p = P[i], q = P[j], o = out[i], r = out[j]
			const ex_ = q[0] - p[0], ez = q[1] - p[1], el = Math.hypot(ex_, ez) || 1
			const nx = ez / el, nz = -ex_ / el // outward for a CCW ring
			const s = Math.sign(signedArea(P)) || 1
			// top of the rim, outer wall, inner lip down to the water
			quad([p[0], RIM_TOP, p[1]], [o[0], RIM_TOP, o[1]], [r[0], RIM_TOP, r[1]], [q[0], RIM_TOP, q[1]], 0, 1, 0)
			quad([o[0], RIM_TOP, o[1]], [o[0], 0.05, o[1]], [r[0], 0.05, r[1]], [r[0], RIM_TOP, r[1]], nx * s, 0, nz * s)
			quad([q[0], RIM_TOP, q[1]], [q[0], WATER_Y - 0.1, q[1]], [p[0], WATER_Y - 0.1, p[1]], [p[0], RIM_TOP, p[1]], -nx * s, 0, -nz * s)
		}
		const idx = earcut(P.flat())
		for (const i of idx) { water.push(P[i][0], WATER_Y, P[i][1]); waterN.push(0, 1, 0) }
	}
	// points: in a mapped basin they are its jets; elsewhere a round basin of their own
	const own = []
	for (const [lon, lat, r, jh] of doc.points || []) {
		const p = proj(lon, lat)
		p.r = r || POINT_R
		if (skip(p)) continue
		const b = basins.find(P => inside(p, P))
		if (b) { if (b.jets !== -1) { b.jets = (b.jets || 0) + 1; jets.push({ x: p[0], z: p[1], h: jh || 3 }) } }
		else { own.push(p); jets.push({ x: p[0], z: p[1], h: 1.4, y: 2.4 }) }
	}
	// mapped basins without jet points: spread jets over them, clear of the rim
	for (const P of basins) {
		if (P.jets) continue
		const A = Math.abs(signedArea(P))
		let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity
		for (const [x, z] of P) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z) }
		const step = Math.max(6, Math.sqrt(A / 10)), h = Math.min(6, 1.8 + Math.sqrt(A) / 12), spots = []
		for (let x = minX + step / 2; x < maxX; x += step) for (let z = minZ + step / 2; z < maxZ; z += step)
			if (inside([x, z], P) && edgeDist([x, z], P) > 1.5) spots.push([x, z])
		if (!spots.length) {
			const c = P.reduce((a, p) => [a[0] + p[0] / P.length, a[1] + p[1] / P.length], [0, 0])
			if (inside(c, P)) spots.push(c)
		}
		for (const [x, z] of spots.slice(0, 12)) jets.push({ x, z, h })
	}

	const group = new THREE.Group()
	const stone = new THREE.MeshStandardMaterial({ color: 0xbcb2a0, roughness: 0.8, side: THREE.DoubleSide })
	const waterMat = new THREE.MeshStandardMaterial({ color: 0x2f6f8c, roughness: 0.25, metalness: 0.2, envMapIntensity: 0.5, side: THREE.DoubleSide })
	if (rim.length) { const m = new THREE.Mesh(soup(rim, rimN), stone); m.castShadow = m.receiveShadow = true; group.add(m) }
	if (water.length) group.add(new THREE.Mesh(soup(water, waterN), waterMat))
	if (own.length) {
		const ring = BufferGeometryUtils.mergeGeometries([
			new THREE.CylinderGeometry(POINT_R + RIM_W, POINT_R + RIM_W + 0.05, RIM_TOP, 28, 1, true).translate(0, RIM_TOP / 2, 0),
			new THREE.RingGeometry(POINT_R, POINT_R + RIM_W, 28).rotateX(-Math.PI / 2).translate(0, RIM_TOP, 0),
			new THREE.RingGeometry(POINT_R + RIM_W, POINT_R + RIM_W + 1.6, 28).rotateX(-Math.PI / 2).translate(0, 0.15, 0), // paving around it
			// a tiered centrepiece: a stem, a wide bowl at 1.3 m, a smaller one at 2.1 m
			new THREE.CylinderGeometry(0.28, 0.5, 1.3, 10).translate(0, 0.65, 0),
			new THREE.LatheGeometry([[0.12, 0], [0.9, 0.18], [1.15, 0.34], [1.1, 0.38], [0.3, 0.22]].map(([r, y]) => new THREE.Vector2(r, y)), 14).translate(0, 1.18, 0),
			new THREE.CylinderGeometry(0.12, 0.2, 0.7, 8).translate(0, 1.85, 0),
			new THREE.LatheGeometry([[0.08, 0], [0.45, 0.12], [0.58, 0.24], [0.54, 0.27], [0.15, 0.14]].map(([r, y]) => new THREE.Vector2(r, y)), 12).translate(0, 2.15, 0),
		].map(g => g.toNonIndexed()))
		const disc = new THREE.CircleGeometry(POINT_R, 28).rotateX(-Math.PI / 2).translate(0, WATER_Y, 0)
		const rims = new THREE.InstancedMesh(ring, stone, own.length), pools = new THREE.InstancedMesh(disc, waterMat, own.length)
		const m = new THREE.Matrix4()
		own.forEach(([x, z], i) => { const k = own[i].r / POINT_R; m.makeScale(k, 1, k).setPosition(x, 0, z); rims.setMatrixAt(i, m); pools.setMatrixAt(i, m) })
		rims.castShadow = rims.receiveShadow = true
		group.add(rims, pools)
	}
	// jets: a tapering column and a spray crown, bobbing; instanced, matrices updated per frame
	const jetMat = new THREE.MeshStandardMaterial({ color: 0xe8f4ff, emissive: 0x9fd8ff, emissiveIntensity: 0, transparent: true, opacity: 0.55, roughness: 0.1, depthWrite: false })
	const col = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.12, 0.6, 1, 10, 1, true).translate(0, 0.5, 0), jetMat, jets.length)
	const crown = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), jetMat, jets.length)
	group.add(col, crown)
	const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), v = new THREE.Vector3()
	const t0 = performance.now()
	function update(night) {
		const t = (performance.now() - t0) / 1000
		jets.forEach((j, i) => {
			const h = j.h * (0.8 + 0.2 * Math.sin(t * 0.9 + i * 1.7))
			col.setMatrixAt(i, m.compose(v.set(j.x, j.y ?? WATER_Y, j.z), q, s.set(j.y ? 0.4 : 1, h, j.y ? 0.4 : 1)))
			const r = 0.3 + j.h * 0.16
			crown.setMatrixAt(i, m.compose(v.set(j.x, (j.y ?? WATER_Y) + h - r * 0.4, j.z), q, s.set(r, r * 1.2, r)))
		})
		col.instanceMatrix.needsUpdate = crown.instanceMatrix.needsUpdate = true
		jetMat.emissiveIntensity = 0.9 * night
	}
	update(0)
	return { group, update, count: basins.length + own.length, jets: jets.length }
}
