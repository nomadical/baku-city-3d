// Road tunnel mouths. Tunnels are not drawn (the terrain is not cut, and roads.json keeps only their centre
// lines, where buses are hidden: busSim.attachLanes). Most of Baku's are short underpasses below a street
// crossing at grade, so nothing may stand up over the road: where a tunnel meets a surface street the
// carriageway darkens into the mouth, between low retaining walls, with a railing along the street above.
import * as THREE from 'three'
import { Mesher, material } from './stadiumMall.mjs?v=6'
import { travelHwOf } from './streets.mjs?v=21'

const CONCRETE = 0xb4b0a6
const key = ([lon, lat]) => lon + ',' + lat
const RAMP = 26, STEP = 2, WALL = 1.1, DECAL_Y = 0.36

export function buildTunnelPortals(tunnels, roads, proj, uNight, skip = () => false) {
	// tunnel ways chain into each other underground: only an end no other tunnel shares can be a portal
	const ends = new Map()
	for (const t of tunnels) for (const p of [t.p[0], t.p.at(-1)]) ends.set(key(p), (ends.get(key(p)) || 0) + 1)
	const surface = new Set()
	for (const r of roads) if (!skip(r)) for (const p of r.p) surface.add(key(p))
	const m = new Mesher(), dpos = [], dcol = []
	let portals = 0
	for (const t of tunnels) {
		const hw = travelHwOf(t) + 0.6
		for (const [E, toward] of [[t.p[0], t.p], [t.p.at(-1), [...t.p].reverse()]]) {
			if (ends.get(key(E)) > 1 || !surface.has(key(E))) continue
			// direction into the bore: towards the centre line point ~10 m in
			const e = proj(E[0], E[1])
			let q = proj(toward[1][0], toward[1][1])
			for (let i = 1; i < toward.length; i++) {
				q = proj(toward[i][0], toward[i][1])
				if (Math.hypot(q[0] - e[0], q[1] - e[1]) > 10) break
			}
			const L = Math.hypot(q[0] - e[0], q[1] - e[1])
			if (L < 2) continue
			const d = [(q[0] - e[0]) / L, (q[1] - e[1]) / L], n = [-d[1], d[0]]
			const at = (s, w, y) => [e[0] + d[0] * s + n[0] * w, y, e[1] + d[1] * s + n[1] * w]
			// retaining walls each side of the approach, and the railing over the mouth
			for (const side of [-1, 1]) {
				const w0 = side * (hw + 0.15), w1 = side * (hw + 0.5)
				for (let s = 0; s > -RAMP; s -= STEP) {
					const a0 = at(s, w0, 0), a1 = at(s - STEP, w0, 0), b0 = at(s, w1, 0), b1 = at(s - STEP, w1, 0)
					m.quad(a0, a1, [a1[0], WALL, a1[2]], [a0[0], WALL, a0[2]], CONCRETE)
					m.quad(b1, b0, [b0[0], WALL, b0[2]], [b1[0], WALL, b1[2]], CONCRETE)
					m.quad([a0[0], WALL, a0[2]], [a1[0], WALL, a1[2]], [b1[0], WALL, b1[2]], [b0[0], WALL, b0[2]], CONCRETE, { face: 1 })
				}
			}
			const r0 = at(0, -hw - 0.5, 0), r1 = at(0, hw + 0.5, 0), r2 = at(0.4, hw + 0.5, 0), r3 = at(0.4, -hw - 0.5, 0)
			m.prism([r0, r1, r2, r3].map(p => [p[0], p[2]]), 0, WALL, CONCRETE)
			// the approach fading to black at the mouth (strips, so the drape follows the ground)
			for (let s = 0; s > -RAMP; s -= STEP) {
				const fa = (1 + s / RAMP) ** 1.6, fb = (1 + (s - STEP) / RAMP) ** 1.6
				const v = (s_, w, f) => { const p = at(s_, w, DECAL_Y); dpos.push(...p); dcol.push(0, 0, 0, 0.92 * f) }
				v(s, -hw, fa); v(s - STEP, -hw, fb); v(s - STEP, hw, fb)
				v(s, -hw, fa); v(s - STEP, hw, fb); v(s, hw, fa)
			}
			portals++
		}
	}
	if (!portals) return null
	const group = new THREE.Group()
	group.add(m.mesh(material(uNight)))
	// faces up: wind each strip so the decal is seen from above (drawn single-sided)
	const g = new THREE.BufferGeometry()
	g.setAttribute('position', new THREE.Float32BufferAttribute(dpos, 3))
	g.setAttribute('color', new THREE.Float32BufferAttribute(dcol, 4))
	const decal = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }))
	decal.renderOrder = 2
	group.add(decal)
	group.userData.portals = portals
	return group
}
