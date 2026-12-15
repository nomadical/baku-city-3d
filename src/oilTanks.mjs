// Oil storage tanks of the Black City and the refinery (data/oil_tanks.json: round tanks found on aerial
// imagery, see scripts/detect_tanks.py): one instanced mesh per roof type. Fixed-roof tanks have a low
// cone; floating-roof tanks are an open shell whose roof rides below the rim (a dark disc inside).
// Each instance is a unit tank scaled to (radius, height, radius); instanced meshes stand on the ground
// under their origin (terrain.mjs), so the tanks need no base of their own.
import * as THREE from 'three'

const SEG = 28

function fixedRoof() {
	const shell = new THREE.CylinderGeometry(1, 1, 1, SEG, 1, true).translate(0, 0.5, 0)
	const roof = new THREE.ConeGeometry(1.01, 0.09, SEG, 1, true).translate(0, 1.045, 0)
	const g = mergeTwo(shell, roof)
	return g
}

function floatingRoof() {
	const outer = new THREE.CylinderGeometry(1, 1, 1, SEG, 1, true).translate(0, 0.5, 0)
	// the inside of the shell, seen over the rim, and the roof deck below it
	const inner = new THREE.CylinderGeometry(0.985, 0.985, 0.16, SEG, 1, true).translate(0, 0.92, 0)
	inner.scale(-1, 1, 1) // faces inward
	const deck = new THREE.CircleGeometry(0.985, SEG).rotateX(-Math.PI / 2).translate(0, 0.84, 0)
	const rim = new THREE.RingGeometry(0.985, 1.0, SEG).rotateX(-Math.PI / 2).translate(0, 1.0, 0)
	const shade = (g, k) => { const n = g.attributes.position.count, c = new Float32Array(n * 3).fill(k); g.setAttribute('color', new THREE.BufferAttribute(c, 3)); return g }
	return mergeAll([shade(outer, 1), shade(inner, 0.62), shade(deck, 0.48), shade(rim, 1)])
}

function mergeTwo(a, b) {
	const shade = g => { const n = g.attributes.position.count; g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).fill(1), 3)); return g }
	return mergeAll([shade(a), shade(b)])
}

function mergeAll(list) {
	const parts = list.map(g => g.index ? g.toNonIndexed() : g)
	const n = parts.reduce((s, g) => s + g.attributes.position.count, 0)
	const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3)
	let o = 0
	for (const g of parts) {
		pos.set(g.attributes.position.array, o * 3)
		nor.set(g.attributes.normal.array, o * 3)
		col.set(g.attributes.color.array, o * 3)
		o += g.attributes.position.count
	}
	const out = new THREE.BufferGeometry()
	out.setAttribute('position', new THREE.BufferAttribute(pos, 3))
	out.setAttribute('normal', new THREE.BufferAttribute(nor, 3))
	out.setAttribute('color', new THREE.BufferAttribute(col, 3))
	out.computeBoundingSphere()
	return out
}

// tank height from its radius (m): small tanks ~7 m, the big ones up to ~19 m
export const tankHeight = r => Math.min(19, 4 + 0.5 * r)

export function buildOilTanks(doc, proj) {
	const group = new THREE.Group()
	group.name = 'oil tanks'
	const kinds = [[], []]
	for (const t of doc.tanks || []) kinds[t[3] ? 1 : 0].push(t)
	const geos = [fixedRoof(), floatingRoof()]
	const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), c = new THREE.Color()
	kinds.forEach((list, k) => {
		if (!list.length) return
		// the sky's reflection (scene.environment) at full strength would bleach the paint and the rust to white
		const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0, envMapIntensity: 0.12 })
		const mesh = new THREE.InstancedMesh(geos[k], mat, list.length)
		list.forEach(([lon, lat, r], i) => {
			const [x, z] = proj(lon, lat)
			p.set(x, 0, z); s.set(r, tankHeight(r), r)
			m.compose(p, q, s); mesh.setMatrixAt(i, m)
			// fixed roofs painted white or silver; the open floating-roof tanks rusted brown, as on the imagery
			const h = Math.abs(Math.sin(lon * 91711 + lat * 71317)) % 1
			if (k) c.setHSL(0.035 + h * 0.03, 0.4, 0.3 + h * 0.1)
			else c.setHSL(0.1, 0.04, 0.9 + (h - 0.5) * 0.08)
			mesh.setColorAt(i, c)
		})
		mesh.castShadow = true
		mesh.receiveShadow = true
		mesh.frustumCulled = false // two meshes; their bounds would not follow the terrain
		group.add(mesh)
	})
	// the refinery's distillation columns and its main stack: steel cylinders [lon, lat, radius, height]
	const cols = doc.columns || []
	if (cols.length) {
		const geo = new THREE.CylinderGeometry(1, 1, 1, 14).translate(0, 0.5, 0)
		const mat = new THREE.MeshStandardMaterial({ color: 0xb9bcbe, roughness: 0.6, metalness: 0, envMapIntensity: 0.12 })
		const mesh = new THREE.InstancedMesh(geo, mat, cols.length)
		cols.forEach(([lon, lat, r, h], i) => {
			const [x, z] = proj(lon, lat)
			p.set(x, 0, z); s.set(r, h, r)
			m.compose(p, q, s); mesh.setMatrixAt(i, m)
		})
		mesh.castShadow = true
		mesh.frustumCulled = false
		group.add(mesh)
	}

	// night: the farms and the refinery are floodlit. Amber lamps on the tank rims (one on most tanks, a
	// second on the big ones) and up the columns every ~12 m; a red warning light on top of the tallest stack.
	// Points follow the ground like the rest (terrain.mjs patches every vertex shader); fixed-size dots, as
	// the street lamps, so they read from across the city, and bright enough to bloom.
	const lp = [], lc = []
	const lamp = (x, y, z, r, g, b) => { lp.push(x, y, z); lc.push(r, g, b) }
	for (const [lon, lat, r] of doc.tanks || []) {
		const [x, z] = proj(lon, lat), h = tankHeight(r)
		const u = Math.abs(Math.sin(lon * 52361 + lat * 91373)) % 1
		if (u < 0.25 && r < 10) continue
		const a = u * 2 * Math.PI
		lamp(x + Math.cos(a) * r, h + 0.6, z + Math.sin(a) * r, 2.2, 1.45, 0.7)
		if (r >= 15) lamp(x - Math.cos(a) * r, h + 0.6, z - Math.sin(a) * r, 2.2, 1.45, 0.7)
	}
	const top = cols.reduce((t, c) => (!t || c[3] > t[3] ? c : t), null)
	for (const c of cols) {
		const [lon, lat, r, h] = c, [x, z] = proj(lon, lat)
		for (let y = 10, i = 0; y < h - 3; y += 12, i++) { const a = i * 2.4; lamp(x + Math.cos(a) * (r + 0.4), y, z + Math.sin(a) * (r + 0.4), 2.2, 1.5, 0.75) }
		if (c === top) lamp(x, h + 0.8, z, 3.0, 0.15, 0.1)
	}
	let lights = null
	if (lp.length) {
		const g = new THREE.BufferGeometry()
		g.setAttribute('position', new THREE.Float32BufferAttribute(lp, 3))
		g.setAttribute('color', new THREE.Float32BufferAttribute(lc, 3))
		const mat = new THREE.PointsMaterial({ size: 3, sizeAttenuation: false, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })
		lights = new THREE.Points(g, mat)
		lights.frustumCulled = false
		lights.visible = false
		group.add(lights)
	}
	// night 0..1 from the frame loop
	group.userData.night = n => { if (!lights) return; lights.visible = n > 0.02; lights.material.opacity = Math.min(1, n * 1.4) }
	return group
}
