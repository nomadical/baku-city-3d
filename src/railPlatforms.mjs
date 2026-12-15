// Platforms and their canopies in Baku's main station yard (28 May). OSM maps the tracks but not the
// platforms; on imagery a long canopied platform stands in every gap between tracks wide enough for one.
// Walk along the yard's axis in 4 m steps; at each step cut across the tracks (data/rail.json) and put a
// platform in every 8.5-14 m gap, 2.2 m clear of each track centre; platforms continue from step to step
// while their centre stays put. Each gets a slab (1.5 m over the ground, as the rail beds sit) and, on
// slim posts, a light canopy. Drawn with the terrain shader like the rail beds.
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

// the yard: from the station hall along the tracks to the north-east, 320 m (bearing ~38 deg, from imagery)
const START = [49.8500, 40.3809], AXIS = [0.62, -0.78], LEN = 320, STEP = 4
const CLEAR = 2.2, MIN_GAP = 8.5, MAX_GAP = 14, SLAB = 1.5, ROOF = 5.6

export function buildRailPlatforms(railDoc, proj) {
	const tracks = railDoc.tracks.map(t => t.p.map(([lo, la]) => proj(lo, la)))
	const [sx, sz] = proj(...START), ax = AXIS, nx = [-ax[1], ax[0]]
	const strips = [] // { pts: [[along, centre, half]] }
	for (let s = 0; s <= LEN; s += STEP) {
		const c = [sx + ax[0] * s, sz + ax[1] * s], hits = []
		for (const p of tracks) for (let i = 1; i < p.length; i++) {
			const a = p[i - 1], b = p[i]
			const d1 = (a[0] - c[0]) * ax[0] + (a[1] - c[1]) * ax[1], d2 = (b[0] - c[0]) * ax[0] + (b[1] - c[1]) * ax[1]
			if (d1 * d2 > 0 || d1 === d2) continue
			const t = d1 / (d1 - d2), x = a[0] + (b[0] - a[0]) * t, z = a[1] + (b[1] - a[1]) * t
			const o = (x - c[0]) * nx[0] + (z - c[1]) * nx[1]
			if (Math.abs(o) < 90) hits.push(o)
		}
		hits.sort((a, b) => a - b)
		for (let i = 1; i < hits.length; i++) {
			const gap = hits[i] - hits[i - 1]
			if (gap < MIN_GAP || gap > MAX_GAP) continue
			const mid = (hits[i] + hits[i - 1]) / 2, half = gap / 2 - CLEAR
			const st = strips.find(q => { const l = q.pts[q.pts.length - 1]; return l[0] === s - STEP && Math.abs(l[1] - mid) < 2.5 })
			if (st) st.pts.push([s, mid, half]); else strips.push({ pts: [[s, mid, half]] })
		}
	}
	const at = (s, o) => [sx + ax[0] * s + nx[0] * o, sz + ax[1] * s + nx[1] * o]
	const geos = [], col = new THREE.Color()
	const paint = (g, hex) => {
		col.setHex(hex); const n = g.attributes.position.count, c = new Float32Array(n * 3)
		for (let i = 0; i < n; i++) c.set([col.r, col.g, col.b], i * 3)
		g.setAttribute('color', new THREE.BufferAttribute(c, 3)); return g
	}
	const box = (s, o, w, l, y, h, hex) => {
		const g = new THREE.BoxGeometry(w, h, l); g.rotateY(Math.atan2(ax[0], ax[1])); const [x, z] = at(s, o); g.translate(x, y + h / 2, z); return paint(g, hex)
	}
	let n = 0
	for (const q of strips) {
		if (q.pts.length < 6) continue // a gap that only opens for a few metres is not a platform
		n++
		// one slab and one canopy segment per step (platforms follow the tracks' gentle curve)
		for (let i = 1; i < q.pts.length; i++) {
			const [s0, m0, h0] = q.pts[i - 1], [s1, m1, h1] = q.pts[i], s = (s0 + s1) / 2, m = (m0 + m1) / 2, w = Math.min(h0, h1) * 2
			if (w < 3) continue
			geos.push(box(s, m, w, STEP + 0.05, 0, SLAB, 0x9c958a))
			geos.push(box(s, m, w + 0.4, STEP + 0.05, SLAB + 0.02, 0.06, 0xd8d0bc)) // light kerb band on top
			geos.push(box(s, m, Math.max(3, w - 0.4), STEP + 0.05, ROOF, 0.3, 0xb9bdc2)) // canopy
		}
		// posts down the middle every 12 m
		for (let s = q.pts[0][0] + 4; s <= q.pts[q.pts.length - 1][0] - 2; s += 12) {
			const p = q.pts.reduce((a, b) => Math.abs(b[0] - s) < Math.abs(a[0] - s) ? b : a)
			geos.push(box(s, p[1], 0.3, 0.3, SLAB, ROOF - SLAB, 0x6d737a))
		}
	}
	const mesh = new THREE.Mesh(mergeGeometries(geos, false), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }))
	mesh.castShadow = mesh.receiveShadow = true
	mesh.userData.platforms = n
	return mesh
}
