// The metro trains near the camera as real cars: the 81-717/714 the Baku metro runs (Sketchfab model, see
// README credits), five per train, each car placed on the track at its own distance along the line so the
// train bends through curves; drawn faint, as the lines run underground. Far away the glowing map markers (index.html) stand in for them.
import * as THREE from 'three'
import { loadGLB } from './glb.mjs?v=18'
import { pointAt } from './metroSim.mjs?v=6'
import { terrainMode } from './terrain.mjs?v=7'

const CAR_LEN = 15.2 // m per car as drawn: a uniform scale of the stubby model (real 81-717: 19.2 x 2.7 x 3.65 m) that keeps it ~3.1 m wide
const NEAR = 750 // m from the camera: trains closer than this get cars
// the source consist is head 717, 714, 714, rear 717; Baku runs five cars, so the first 714 comes twice
const ORDER = ['81-717_', '81-714_', '81-7142_', '81-714_', '81-717rear_'] // mesh names as three.js sanitizes them (no dots)

export function createMetroCars(url, max = 16) {
	const group = new THREE.Group()
	let kinds = null, pitch = 0 // kinds: name -> { mesh, n }
	loadGLB(url).then(model => {
		if (!model) return
		model.updateMatrixWorld(true)
		const found = {}
		model.traverse(o => { if (o.isMesh) found[o.name] = o })
		kinds = {}
		const geos = {}
		for (const name of new Set(ORDER)) {
			const src = Object.values(found).find(o => o.name.startsWith(name))
			if (!src) { kinds = null; console.warn('metro car missing', name); return }
			// quantized (meshopt) attributes are normalized integers: transformed as they are they clamp to
			// [-1, 1], so unpack them to floats first
			const g = src.geometry.clone()
			for (const key of ['position', 'normal', 'uv']) {
				const a = g.getAttribute(key); if (!a) continue
				const f = new Float32Array(a.count * a.itemSize)
				const get = [a.getX, a.getY, a.getZ, a.getW].slice(0, a.itemSize).map(fn => fn.bind(a))
				for (let i = 0; i < a.count; i++) for (let c = 0; c < a.itemSize; c++) f[i * a.itemSize + c] = get[c](i)
				g.setAttribute(key, new THREE.BufferAttribute(f, a.itemSize))
			}
			geos[name] = [g.applyMatrix4(src.matrixWorld), src.material]
		}
		// measure the source consist as loaded: its long horizontal axis, and which end the head car is at
		const all = new THREE.Box3(), head = new THREE.Box3()
		for (const [g] of Object.values(geos)) { g.computeBoundingBox(); all.union(g.boundingBox) }
		head.copy(geos[ORDER[0]][0].boundingBox)
		const size = all.getSize(new THREE.Vector3()), alongX = size.x >= size.z
		const carLen = (alongX ? size.x : size.z) / 4, k = CAR_LEN / carLen
		const hc = head.getCenter(new THREE.Vector3()), ac = all.getCenter(new THREE.Vector3())
		const sign = Math.sign(alongX ? hc.x - ac.x : hc.z - ac.z) || 1
		// turn so the head end points +Z (forward, as Object3D.lookAt aims +Z)
		const turn = alongX ? (sign > 0 ? -Math.PI / 2 : Math.PI / 2) : (sign > 0 ? 0 : Math.PI)
		pitch = CAR_LEN
		for (const [name, [g, srcMat]] of Object.entries(geos)) {
			const b = g.boundingBox, c = b.getCenter(new THREE.Vector3())
			// car centred, floor at 0, scaled to a real car's length
			g.translate(-c.x, -b.min.y, -c.z).rotateY(turn).scale(k, k, k)
			// the lines run underground: a faint train at street level, hidden by the buildings it passes under
			// (drawn over everything it reads as lying on the roofs)
			const mat = srcMat.clone()
			mat.envMapIntensity = 0.35
			mat.transparent = true; mat.opacity = 0.82; mat.depthWrite = false
			mat.side = THREE.FrontSide
			const count = ORDER.filter(n => n === name).length * max
			const mesh = new THREE.InstancedMesh(g, mat, count)
			mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
			mesh.frustumCulled = false
			mesh.renderOrder = 5
			mesh.count = 0
			group.add(mesh)
			kinds[name] = { mesh, n: 0 }
		}
		terrainMode(group, 'off') // placed on the ground explicitly
	})

	const dummy = new THREE.Object3D()
	// trains: trainsAt() output; keep: id of a train that always gets cars (the one ridden or followed)
	function update(trains, proj, ground, cam, keep = null) {
		if (!kinds) return
		const near = []
		for (const t of trains) {
			const [x, z] = proj(t.lon, t.lat), d = Math.hypot(x - cam.x, z - cam.z)
			if (d < NEAR || t.id === keep) near.push([t.id === keep ? -1 : d, t])
		}
		near.sort((a, b) => a[0] - b[0])
		for (const k of Object.values(kinds)) k.n = 0
		for (const [, t] of near.slice(0, max)) {
			const len = t.path.cum[t.path.cum.length - 1]
			ORDER.forEach((name, i) => {
				// head car leads: distance grows in the direction of travel
				const p = pointAt(t.path, Math.min(Math.max(t.dist + (2 - i) * pitch, 0), len))
				const [x, z] = proj(p.lon, p.lat), rad = p.bearing * Math.PI / 180, y = ground(x, z) + 0.3
				dummy.position.set(x, y, z)
				dummy.lookAt(x + Math.sin(rad), y, z - Math.cos(rad))
				dummy.updateMatrix()
				const k = kinds[name]
				k.mesh.setMatrixAt(k.n++, dummy.matrix)
			})
		}
		for (const k of Object.values(kinds)) { k.mesh.count = k.n; k.mesh.instanceMatrix.needsUpdate = true }
	}
	return { group, update }
}
