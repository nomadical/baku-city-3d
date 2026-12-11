// Traffic lights at the OSM traffic_signals nodes: a pole on the right-hand kerb of every approach,
// facing oncoming traffic, with a mast arm over wide streets. The lamps cycle in the shader (60 s:
// green 27, amber 3, red 30); approaches across each other run half a cycle apart, and every
// junction starts at its own offset. The clock is uSig, seconds mod CYCLE; `nodes` hands the same
// phases to the bus simulation, so buses wait at red.
import * as THREE from 'three'
import { key, hwOf } from './streets.mjs?v=11'

export const CYCLE = 60, GREEN = 27, AMBER = 3
const POLE_R = 0.09, HEAD = [0.34, 1.0, 0.26], LAMP_R = 0.11, LAMP_DY = 0.31

export function buildSignals(doc, proj, uSig) {
	const at = new Map() // node -> [{ road, i }]
	const arms = new Map()
	for (const r of doc.roads) {
		if (r.p.length < 2) continue
		r.p.forEach((c, i) => {
			const k = key(c)
			arms.set(k, (arms.get(k) || 0) + (i === 0 || i === r.p.length - 1 ? 1 : 2))
			if (!at.has(k)) at.set(k, [])
			at.get(k).push({ r, i })
		})
	}
	const poles = [], arms_ = [], heads = [], lamps = []
	const nodes = new Map() // node key -> [{ d, phase, back }], one per approach
	let seed = 11
	const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
	for (const s of doc.signals || []) {
		const list = at.get(key(s))
		if (!list) continue
		const [px, pz] = proj(s[0], s[1])
		const junction = arms.get(key(s)) >= 3
		// approaches: directions of travel arriving at the node
		const app = []
		let maxHw = 0
		for (const { r } of list) maxHw = Math.max(maxHw, hwOf(r))
		for (const { r, i } of list) {
			const P = r.p.map(([lon, lat]) => proj(lon, lat)), hw = hwOf(r)
			const dirTo = (a, b) => { const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1; return [dx / l, dz / l] }
			if (i > 0) app.push({ d: dirTo(P[i - 1], P[i]), hw, r })
			if (i < P.length - 1 && !r.o) app.push({ d: dirTo(P[i + 1], P[i]), hw, r })
		}
		const kept = []
		for (const a of app) if (!kept.some(b => a.d[0] * b.d[0] + a.d[1] * b.d[1] > 0.94)) kept.push(a)
		if (!kept.length) continue
		const offset = rnd() * CYCLE, axis = kept[0].d
		const approaches = []
		nodes.set(key(s), approaches)
		for (const { d, hw, r } of kept) {
			const group = Math.abs(d[0] * axis[0] + d[1] * axis[1]) > 0.82 ? 0 : 1
			const phase = offset + group * CYCLE / 2
			const back = junction ? maxHw + 2 : 3.2 // behind the crossing street, or the stop line
			approaches.push({ d, phase, back })
			const rx = -d[1], rz = d[0] // right of travel
			const x = px - d[0] * back + rx * (hw + 0.7), z = pz - d[1] * back + rz * (hw + 0.7)
			const face = Math.atan2(-d[0], -d[1]) // +z of the head turned towards oncoming traffic
			const mast = hw >= 6 && r.k <= 2
			const poleH = mast ? 6.2 : 3.4
			poles.push({ x, z, h: poleH })
			const place = (hx, hy, hz) => {
				heads.push({ x: hx, y: hy, z: hz, face })
				for (let l = 0; l < 3; l++) lamps.push({ x: hx - d[0] * (HEAD[2] / 2 + 0.01), y: hy + (1 - l) * LAMP_DY, z: hz - d[1] * (HEAD[2] / 2 + 0.01), face, lamp: l, phase })
			}
			place(x - d[0] * 0.2, poleH - 0.75 - (mast ? 2.6 : 0), z - d[1] * 0.2) // driver-height head on the pole
			if (mast) {
				const len = Math.min(hw * 0.75, 8)
				arms_.push({ x: x - rx * len / 2, y: poleH - 0.15, z: z - rz * len / 2, len, rx, rz })
				place(x - rx * len, poleH - 0.75, z - rz * len)
			}
		}
	}

	const group = new THREE.Group(), dummy = new THREE.Object3D()
	const metal = new THREE.MeshStandardMaterial({ color: 0x3a3d42, roughness: 0.6, metalness: 0.5 })
	const poleMesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(POLE_R, POLE_R * 1.3, 1, 6).translate(0, 0.5, 0), metal, poles.length)
	poles.forEach((p, i) => { dummy.position.set(p.x, 0.3, p.z); dummy.rotation.set(0, 0, 0); dummy.scale.set(1, p.h, 1); dummy.updateMatrix(); poleMesh.setMatrixAt(i, dummy.matrix) })
	const armMesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.06, 0.06, 1, 5).rotateZ(Math.PI / 2), metal, arms_.length)
	arms_.forEach((a, i) => { dummy.position.set(a.x, a.y, a.z); dummy.rotation.set(0, Math.atan2(-a.rz, a.rx), 0); dummy.scale.set(a.len, 1, 1); dummy.updateMatrix(); armMesh.setMatrixAt(i, dummy.matrix) })
	const headMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(...HEAD), new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.5 }), heads.length)
	heads.forEach((h, i) => { dummy.position.set(h.x, h.y, h.z); dummy.rotation.set(0, h.face, 0); dummy.scale.set(1, 1, 1); dummy.updateMatrix(); headMesh.setMatrixAt(i, dummy.matrix) })
	for (const m of [poleMesh, armMesh, headMesh]) { m.castShadow = true; m.receiveShadow = true; group.add(m) }

	// lamps: emissive discs, on/off computed per vertex from the shared clock
	const lampGeo = new THREE.CircleGeometry(LAMP_R, 10)
	const sig = new Float32Array(lamps.length * 2)
	lamps.forEach((l, i) => { sig[i * 2] = l.lamp; sig[i * 2 + 1] = l.phase })
	lampGeo.setAttribute('aSig', new THREE.InstancedBufferAttribute(sig, 2))
	const lampMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false })
	lampMat.onBeforeCompile = (sh) => {
		sh.uniforms.uSigT = uSig
		sh.vertexShader = sh.vertexShader
			.replace('#include <common>', '#include <common>\nattribute vec2 aSig;\nuniform float uSigT;\nvarying vec3 vSig;')
			.replace('#include <begin_vertex>', `#include <begin_vertex>
				float t = mod(uSigT + aSig.y, ${CYCLE.toFixed(1)});
				float on = aSig.x < 0.5 ? step(${(GREEN + AMBER).toFixed(1)}, t)
					: aSig.x < 1.5 ? step(${GREEN.toFixed(1)}, t) * (1.0 - step(${(GREEN + AMBER).toFixed(1)}, t))
					: 1.0 - step(${GREEN.toFixed(1)}, t);
				vec3 c = aSig.x < 0.5 ? vec3(1.0, 0.07, 0.04) : aSig.x < 1.5 ? vec3(1.0, 0.55, 0.04) : vec3(0.1, 1.0, 0.45);
				vSig = c * mix(0.05, 1.5, on); // lit stays saturated, still over the bloom threshold`)
		sh.fragmentShader = sh.fragmentShader
			.replace('#include <common>', '#include <common>\nvarying vec3 vSig;')
			.replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = vSig;')
	}
	const lampMesh = new THREE.InstancedMesh(lampGeo, lampMat, lamps.length)
	lamps.forEach((l, i) => { dummy.position.set(l.x, l.y, l.z); dummy.rotation.set(0, l.face, 0); dummy.scale.set(1, 1, 1); dummy.updateMatrix(); lampMesh.setMatrixAt(i, dummy.matrix) })
	group.add(lampMesh)
	return { group, count: heads.length, nodes }
}
