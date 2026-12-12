// Martyrs' Lane (Şəhidlər Xiyabanı): the graves of those killed in January 1990 and in the Karabakh
// wars, black granite headstones in rows facing the main walkway, red carnations at their feet
// (data/landmarks.json martyrsLane; the axis is traced from aerial imagery, the rows are schematic).
import * as THREE from 'three'
import { terrainMode } from './terrain.mjs?v=5'

export function buildMartyrsLane(spec, proj, ground) {
	const [A, B] = spec.walk.map(([lon, lat]) => proj(lon, lat))
	const L = Math.hypot(B[0] - A[0], B[1] - A[1]), u = [(B[0] - A[0]) / L, (B[1] - A[1]) / L], n = [-u[1], u[0]]
	const SPACING = 1.9, ROWS = [spec.width / 2 + 1.2, spec.width / 2 + 3.4] // two rows each side
	const spots = []
	for (const side of [-1, 1]) for (const off of ROWS) for (let d = 6; d < L - 6; d += SPACING) {
		const x = A[0] + u[0] * d + n[0] * off * side, z = A[1] + u[1] * d + n[1] * off * side
		spots.push([x, z, side])
	}
	const stoneGeo = new THREE.BoxGeometry(0.75, 1.15, 0.14); stoneGeo.translate(0, 0.575, 0)
	const flowerGeo = new THREE.BoxGeometry(0.7, 0.22, 0.55); flowerGeo.translate(0, 0.19, 0.42)
	stoneGeo.translate(0, 0.08, 0)
	// polished granite slab under each grave, joined into a band along the row
	const slabGeo = new THREE.BoxGeometry(SPACING, 0.5, 2.0); slabGeo.translate(0, -0.17, 0.25)
	const stone = new THREE.InstancedMesh(stoneGeo, new THREE.MeshStandardMaterial({ color: 0x141518, roughness: 0.25, metalness: 0.1 }), spots.length)
	const flowers = new THREE.InstancedMesh(flowerGeo, new THREE.MeshStandardMaterial({ color: 0xb01020, roughness: 0.9 }), spots.length)
	const slab = new THREE.InstancedMesh(slabGeo, new THREE.MeshStandardMaterial({ color: 0x6d5f5a, roughness: 0.35 }), spots.length)
	const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3()
	spots.forEach(([x, z, side], i) => {
		// face the walkway: local +z toward it
		q.setFromAxisAngle(up, Math.atan2(-n[0] * side, -n[1] * side))
		m.compose(p.set(x, ground(x, z), z), q, one)
		stone.setMatrixAt(i, m); flowers.setMatrixAt(i, m); slab.setMatrixAt(i, m)
	})
	const group = new THREE.Group()
	// the paved walkway between the rows, on the ground in 4 m steps
	{
		const W = spec.width / 2 + 0.2, pos = []
		const at = (d, o) => { const x = A[0] + u[0] * d + n[0] * o, z = A[1] + u[1] * d + n[1] * o; return [x, ground(x, z) + 0.06, z] }
		for (let d = 0; d < L; d += 4) {
			const e = Math.min(L, d + 4)
			for (let o = -W; o < W - 1e-6; o += W / 2) {
				const a = at(d, o), b = at(d, o + W / 2), c = at(e, o + W / 2), f = at(e, o)
				pos.push(...a, ...c, ...b, ...a, ...f, ...c)
			}
		}
		const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals()
		const walk = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0xc9bb9c, roughness: 0.9, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 }))
		walk.receiveShadow = true
		group.add(walk)
	}
	for (const o of [stone, flowers, slab]) { o.castShadow = true; o.receiveShadow = true; group.add(o) }
	terrainMode(group, 'off')
	return { group }
}
