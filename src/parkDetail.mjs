// Park detail: lamp posts, benches and bins along the park paths, playgrounds, sports pitches, outdoor
// gyms, drinking fountains and hedges (data/park_detail.json, scripts/build_park_detail.mjs).
// OSM maps some lamps and benches; along the other park paths they are placed the way Baku's parks have
// them: a lamp every ~26 m on alternating sides, benches between, facing the path, a bin by every third.
// Pitches get their surface, markings and goals or hoops by sport; playgrounds a rubber surface and a
// climbing frame with a slide, swings and a dome. Furniture is instanced in 500 m tiles (hidden far off).
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import earcut from 'https://esm.sh/earcut@2.2.4'
import { terrainMode } from './terrain.mjs?v=7'

const TILE = 500, CELL = 20
const LAMP_GAP = 26, BENCH_GAP = 13, PATH_HW = 1.2
const hash = (a, b) => { const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return v - Math.floor(v) }
const inRing = ([x, z], P) => {
	let c = false
	for (let i = 0, j = P.length - 1; i < P.length; j = i++)
		if ((P[i][1] > z) !== (P[j][1] > z) && x < (P[j][0] - P[i][0]) * (z - P[i][1]) / (P[j][1] - P[i][1]) + P[i][0]) c = !c
	return c
}
const segDist = (x, z, a, b) => {
	const dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz
	const t = l2 ? Math.min(Math.max(((x - a[0]) * dx + (z - a[1]) * dz) / l2, 0), 1) : 0
	return Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t)
}
class Grid {
	constructor(cell = CELL) { this.c = cell; this.m = new Map() }
	key(i, j) { return i * 100003 + j }
	add(x0, z0, x1, z1, it) {
		for (let i = Math.floor(x0 / this.c); i <= Math.floor(x1 / this.c); i++) for (let j = Math.floor(z0 / this.c); j <= Math.floor(z1 / this.c); j++) {
			const k = this.key(i, j); let a = this.m.get(k); if (!a) this.m.set(k, a = []); a.push(it)
		}
	}
	addPt(x, z, it) { this.add(x, z, x, z, it) }
	any(x, z, r, f) {
		for (let i = Math.floor((x - r) / this.c); i <= Math.floor((x + r) / this.c); i++) for (let j = Math.floor((z - r) / this.c); j <= Math.floor((z + r) / this.c); j++)
			for (const it of this.m.get(this.key(i, j)) || []) if (f(it)) return true
		return false
	}
}

// ---------- furniture models (1 m units, local +z = the side facing the path) ----------
const flat = g => { g.deleteAttribute('uv'); return g.index ? g.toNonIndexed() : g }
const box = (w, h, d, x = 0, y = 0, z = 0) => flat(new THREE.BoxGeometry(w, h, d).translate(x, y + h / 2, z))
const cyl = (r0, r1, h, y = 0, seg = 8, x = 0, z = 0) => flat(new THREE.CylinderGeometry(r1, r0, h, seg).translate(x, y + h / 2, z))
const paint = (g, hex) => {
	const c = new THREE.Color(hex), n = g.attributes.position.count, a = new Float32Array(n * 3)
	for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3)
	g.setAttribute('color', new THREE.BufferAttribute(a, 3))
	return g
}
const model = parts => mergeGeometries(parts.map(([g, c]) => paint(g, c)))
// what a BatchedMesh needs of every geometry in it: the same attributes, an index
const plain = g => {
	const o = new THREE.BufferGeometry()
	for (const n of ['position', 'normal', 'color']) o.setAttribute(n, g.attributes[n])
	o.setIndex(g.index ? g.index : [...Array(g.attributes.position.count).keys()])
	o.computeBoundingSphere()
	return o
}
// a layer only the sun's shadow camera renders (index.html enables it there): casters that are not drawn
export const SHADOW_LAYER = 7
const IRON = 0x1d2320, WOOD = 0x7a5232, STONE = 0x9a948a
// Baku's park lamps: a dark cast-iron post with a base and a lantern at 4 m (the lantern is its own mesh)
const lampPost = () => model([[cyl(0.16, 0.13, 0.5), IRON], [cyl(0.07, 0.05, 3.5, 0.5, 6), IRON], [cyl(0.12, 0.1, 0.12, 3.95, 8), IRON], [cyl(0.02, 0.2, 0.18, 4.62, 8), IRON]])
const lantern = () => model([[flat(new THREE.IcosahedronGeometry(0.22, 1).scale(1, 1.25, 1).translate(0, 4.35, 0)), 0xf3ecd8]])
// bench: two cast-iron ends, a slatted wooden seat and back
const bench = () => model([
	[box(0.08, 0.45, 0.5, -0.8, 0, -0.03), IRON], [box(0.08, 0.45, 0.5, 0.8, 0, -0.03), IRON],
	[box(0.08, 0.5, 0.08, -0.8, 0.42, -0.26), IRON], [box(0.08, 0.5, 0.08, 0.8, 0.42, -0.26), IRON],
	[box(1.8, 0.05, 0.42, 0, 0.43, 0), WOOD], [flat(new THREE.BoxGeometry(1.8, 0.32, 0.04).rotateX(-0.2).translate(0, 0.72, -0.27)), WOOD],
])
const bin = () => model([[cyl(0.2, 0.22, 0.75, 0, 10), 0x2b3a30], [cyl(0.23, 0.23, 0.05, 0.75, 10), IRON]])
const fountainPost = () => model([[cyl(0.18, 0.16, 0.95, 0, 8), STONE], [box(0.36, 0.08, 0.24, 0, 0.95, 0.05), STONE]])

// ---------- playground and gym equipment (merged, local origin on the ground) ----------
function playset(rnd) {
	const P = []
	const col = [0xc0392b, 0x2e86c1, 0xf1c40f, 0x27ae60][Math.floor(rnd() * 4)], col2 = [0xe67e22, 0x8e44ad, 0x16a085][Math.floor(rnd() * 3)]
	// climbing tower with a roof and a slide
	for (const [x, z] of [[-0.7, -0.7], [0.7, -0.7], [0.7, 0.7], [-0.7, 0.7]]) P.push([cyl(0.06, 0.06, 2.6, 0, 6, x, z), 0xb0b4b8])
	P.push([box(1.6, 0.1, 1.6, 0, 1.3, 0), WOOD], [flat(new THREE.ConeGeometry(1.2, 0.8, 4).rotateY(Math.PI / 4).translate(0, 3.0, 0)), col])
	P.push([flat(new THREE.BoxGeometry(0.6, 0.06, 2.6).rotateX(-0.55).translate(0, 0.7, 1.9)), col2])
	// swings: an A-frame beam with two seats
	const sx = 3.2
	for (const s of [-1, 1]) P.push([flat(new THREE.CylinderGeometry(0.05, 0.05, 2.5, 6).rotateX(0.3 * s).translate(sx - 1.2, 1.18, 0.35 * s)), 0x5d6d7e], [flat(new THREE.CylinderGeometry(0.05, 0.05, 2.5, 6).rotateX(0.3 * s).translate(sx + 1.2, 1.18, 0.35 * s)), 0x5d6d7e])
	P.push([flat(new THREE.CylinderGeometry(0.06, 0.06, 2.5, 6).rotateZ(Math.PI / 2).translate(sx, 2.38, 0)), 0x5d6d7e])
	for (const x of [-0.55, 0.55]) P.push([box(0.45, 0.04, 0.2, sx + x, 0.45, 0), col], [cyl(0.01, 0.01, 1.9, 0.48, 3, sx + x, 0), 0x333333])
	// climbing dome
	P.push([flat(new THREE.SphereGeometry(1.1, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2).translate(-3.2, 0, 0.3)), col2])
	return P
}
function gymset() {
	const P = []
	for (const x of [-1, 0, 1]) P.push([cyl(0.05, 0.05, 2.2, 0, 6, x * 1.2, -0.5), 0x7f8c8d], [cyl(0.05, 0.05, 2.2, 0, 6, x * 1.2, 0.5), 0x7f8c8d], [flat(new THREE.CylinderGeometry(0.03, 0.03, 1, 6).rotateX(Math.PI / 2).translate(x * 1.2, 2.2 - x * 0.4 - 0.4, 0)), 0xc0c4c8])
	return P
}

// ---------- pitches: markings by sport on the minimum-area rectangle of the outline ----------
function obb(P) {
	let best = null
	for (let i = 0; i < P.length; i++) {
		const a = P[i], b = P[(i + 1) % P.length], L = Math.hypot(b[0] - a[0], b[1] - a[1])
		if (L < 1e-3) continue
		const ux = (b[0] - a[0]) / L, uz = (b[1] - a[1]) / L
		let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity
		for (const [x, z] of P) { const u = x * ux + z * uz, v = -x * uz + z * ux; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v) }
		const area = (u1 - u0) * (v1 - v0)
		if (!best || area < best.area) best = { area, ux, uz, u0, u1, v0, v1 }
	}
	const { ux, uz, u0, u1, v0, v1 } = best
	let L = u1 - u0, W = v1 - v0, ax = [ux, uz]
	const cu = (u0 + u1) / 2, cv = (v0 + v1) / 2, c = [cu * ux - cv * uz, cu * uz + cv * ux]
	if (W > L) { [L, W] = [W, L]; ax = [-uz, ux] }
	return { c, ax, L, W }
}
const SURF = { soccer: 0x3f7f3a, football: 0x3f7f3a, futsal: 0x3c6e8f, tennis: 0x9e4a32, basketball: 0x8a5a3c, volleyball: 0xb07c45, multi: 0x456b8a, chess: 0x8f8a80, skateboard: 0x8f8a80 }

export function buildParkDetail(doc, { paths, roads, proj, hwOf, ground, green = [], sea = null, avoid = () => false }) {
	const P2 = ([lon, lat]) => proj(lon, lat)
	// parks (leisure=park/garden) in a grid for "is this point in a park"
	const parkGrid = new Grid(100)
	for (const r of doc.parks || []) {
		const R = r.slice(0, -1).map(P2)
		let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity
		for (const [x, z] of R) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z) }
		parkGrid.add(x0, z0, x1, z1, R)
	}
	const inPark = (x, z) => parkGrid.any(x, z, 0, R => inRing([x, z], R))
	// what furniture keeps clear of: footpaths, streets, pitches, playgrounds
	const block = new Grid()
	const segs = (Q, hw, tag) => { for (let i = 1; i < Q.length; i++) { const a = Q[i - 1], b = Q[i]; block.add(Math.min(a[0], b[0]) - hw, Math.min(a[1], b[1]) - hw, Math.max(a[0], b[0]) + hw, Math.max(a[1], b[1]) + hw, { a, b, hw, tag }) } }
	const pathQ = paths.map(p => p.p.map(P2))
	pathQ.forEach((Q, i) => segs(Q, paths[i].s ? 1.6 : PATH_HW, i))
	for (const r of roads) segs(r.p.map(P2), hwOf(r) + 0.6, -1)
	const areas = [...doc.play, ...doc.gyms, ...doc.pitches.map(p => p.r), ...(doc.ponds || [])].map(r => r.slice(0, -1).map(P2))
	const areaGrid = new Grid(50)
	for (const A of areas) { let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity; for (const [x, z] of A) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z) } areaGrid.add(x0, z0, x1, z1, A) }
	// own: the path a spot belongs to (it may stand by that one); 'promenade': paths don't count, only streets
	const clear = (x, z, own) => !block.any(x, z, 3, s => s.tag !== own && !(own === 'promenade' && s.tag >= 0) && segDist(x, z, s.a, s.b) < s.hw + 0.35) && !areaGrid.any(x, z, 0, A => inRing([x, z], A)) && !avoid(x, z)

	// ---- furniture spots: [x, z, heading] ----
	const lamps = [], benches = [], bins = [], posts = [], promenade = new Set() // promenade: the seaside lamps (brighter heads at night)
	const mapped = new Grid(), mappedB = new Grid()
	for (const p of doc.lamps) { const [x, z] = P2(p); lamps.push([x, z, 0]); mapped.addPt(x, z, [x, z]) }
	for (const p of doc.benches) {
		const [x, z] = P2(p)
		// a mapped bench faces its direction tag, else the nearest path
		let h = p[2] != null ? Math.PI - p[2] * Math.PI / 180 : null
		if (h == null) {
			let bd = 6, best = null
			block.any(x, z, 6, s => { if (s.tag < 0) return false; const d = segDist(x, z, s.a, s.b); if (d < bd) { bd = d; best = s } return false })
			if (best) {
				const dx = best.b[0] - best.a[0], dz = best.b[1] - best.a[1], l2 = dx * dx + dz * dz, t = Math.max(0, Math.min(1, ((x - best.a[0]) * dx + (z - best.a[1]) * dz) / l2))
				h = Math.atan2(best.a[0] + dx * t - x, best.a[1] + dz * t - z)
			} else h = hash(x, z) * Math.PI * 2
		}
		benches.push([x, z, h]); mappedB.addPt(x, z, [x, z])
	}
	for (const p of doc.bins) { const [x, z] = P2(p); bins.push([x, z, 0]) }
	for (const p of doc.water) { const [x, z] = P2(p); posts.push([x, z, hash(x, z) * 6.28]) }
	// parks paved between their lawns (the Seaside Boulevard, green.json k 3): benches only along a lawn's
	// edge there, backs to the grass; and a seafront row along the coast, facing the water
	const paved = new Grid(100), lawns = new Grid(30)
	const bbox = R => { let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity; for (const [x, z] of R) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z) } return [x0, z0, x1, z1] }
	const pavedRings = green.filter(p => p.k === 3).map(p => p.r.slice(0, -1).map(P2))
	for (const R of pavedRings) paved.add(...bbox(R), R)
	const inPaved = (x, z) => paved.any(x, z, 0, R => inRing([x, z], R))
	for (const p of green) {
		if (p.k !== 0) continue
		const R = p.r.slice(0, -1).map(P2)
		if (R.length < 3 || !inPaved(R[0][0], R[0][1])) continue
		const [x0, z0, x1, z1] = bbox(R)
		for (let i = 0; i < R.length; i++) lawns.add(Math.min(R[i][0], R[(i + 1) % R.length][0]) - 3, Math.min(R[i][1], R[(i + 1) % R.length][1]) - 3, Math.max(R[i][0], R[(i + 1) % R.length][0]) + 3, Math.max(R[i][1], R[(i + 1) % R.length][1]) + 3, { a: R[i], b: R[(i + 1) % R.length], R })
	}
	const byLawn = (x, z) => lawns.any(x, z, 3, e => segDist(x, z, e.a, e.b) < 1.6) && !lawns.any(x, z, 3, e => inRing([x, z], e.R))
	if (sea && pavedRings.length) {
		const S = sea.map(P2), inSea = (x, z) => inRing([x, z], S), near = (x, z) => paved.any(x, z, 45, R => inRing([x, z], R) || R.some(([px, pz]) => Math.hypot(px - x, pz - z) < 45))
		let dl = 0, db = 6
		for (let i = 1; i < S.length; i++) {
			const a = S[i - 1], b = S[i], L = Math.hypot(b[0] - a[0], b[1] - a[1])
			if (L < 1e-6) continue
			const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2
			if (L > 400 || !paved.any(mx, mz, 60, () => true) || !near(mx, mz)) { dl = 0; db = 6; continue }
			const tx = (b[0] - a[0]) / L, tz = (b[1] - a[1]) / L
			// inland: the side whose point 6 m off is not in the sea
			const side = inSea(mx - tz * 6, mz + tx * 6) ? -1 : 1, nx = -tz * side, nz = tx * side
			for (; dl < L; dl += 24) {
				const x = a[0] + tx * dl + nx * 3.5, z = a[1] + tz * dl + nz * 3.5
				if (near(x, z) && clear(x, z, 'promenade') && !inSea(x, z)) { lamps.push([x, z, 0]); promenade.add(lamps.length - 1) }
			}
			for (; db < L; db += 12) {
				const x = a[0] + tx * db + nx * 6.5, z = a[1] + tz * db + nz * 6.5
				if (near(x, z) && clear(x, z, 'promenade') && !inSea(x, z)) benches.push([x, z, Math.atan2(-nx, -nz)])
			}
			dl -= L; db -= L
		}
	}
	// procedural: along footpaths in parks (not steps or bridges), where OSM maps no lamps / benches nearby
	pathQ.forEach((Q, pi) => {
		const path = paths[pi]
		if (path.s || path.b) return
		let dl = LAMP_GAP * hash(pi, 1), db = BENCH_GAP * (0.3 + hash(pi, 2)), nl = 0, nb = 0
		for (let i = 1; i < Q.length; i++) {
			const a = Q[i - 1], b = Q[i], L = Math.hypot(b[0] - a[0], b[1] - a[1])
			if (L < 1e-6) continue
			const tx = (b[0] - a[0]) / L, tz = (b[1] - a[1]) / L
			const at = (d, off) => [a[0] + tx * d - tz * off, a[1] + tz * d + tx * off]
			for (; dl < L; dl += LAMP_GAP, nl++) {
				const side = nl % 2 ? 1 : -1, [x, z] = at(dl, side * (PATH_HW + 0.45))
				if (!inPark(x, z) || mapped.any(x, z, 30, () => true) || !clear(x, z, pi)) continue
				lamps.push([x, z, 0])
			}
			for (; db < L; db += BENCH_GAP, nb++) {
				const side = nb % 4 < 2 ? 1 : -1, [x, z] = at(db, side * (PATH_HW + 0.75))
				if (Math.abs(((db % LAMP_GAP) + LAMP_GAP) % LAMP_GAP - LAMP_GAP / 2) > LAMP_GAP / 2 - 2.5) continue // not at a lamp
				if (hash(x, z) < 0.25 || !inPark(x, z) || mappedB.any(x, z, 12, () => true) || !clear(x, z, pi)) continue
				if (inPaved(x, z) && !byLawn(x, z)) continue
				const h = Math.atan2(-side * -tz, -side * tx) // local +z toward the path
				benches.push([x, z, h])
				if (nb % 3 === 0) { const [bx, bz] = at(db + 1.4, side * (PATH_HW + 0.5)); if (clear(bx, bz, pi)) bins.push([bx, bz, 0]) }
			}
			dl -= L; db -= L
		}
	})

	// ---- furniture: one BatchedMesh a material, its copies shown by 500 m tiles ----
	// One multi-draw a material instead of an InstancedMesh a tile and kind (~970, 76 drawn in the overview).
	// The batch culls nothing itself (perObjectFrustumCulled, sortObjects off: its draw list is rebuilt only
	// when a tile's copies are shown or hidden): tiles are hidden past their distance and outside the view.
	// Shadows: the main batches cast none; the lamp posts and benches of the tiles near the camera are in a
	// batch on SHADOW_LAYER, which only the sun's shadow camera renders (index.html).
	// The ground is in each copy's matrix (TERRAIN_OFF), not looked up per vertex.
	const group = new THREE.Group(), list = []
	const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0.15, envMapIntensity: 0.4 })
	const glowMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, emissive: 0xffd9a0, emissiveIntensity: 0 })
	mat.defines = { TERRAIN_OFF: '' }; glowMat.defines = { TERRAIN_OFF: '' }
	const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), up = new THREE.Vector3(0, 1, 0)
	const kinds = []
	const instance = (spots, geo, material, { far, shadow, y = 0.16 }) => kinds.push({ spots, geo: plain(geo), material, far, shadow, y })
	instance(lamps, lampPost(), mat, { far: 900, shadow: 250 })
	instance(lamps, lantern(), glowMat, { far: 900, shadow: 0 }) // with its post: past that a lantern is under a pixel, and at night the lamp heads (nightLayers.mjs) are the glow
	instance(benches, bench(), mat, { far: 450, shadow: 150 })
	instance(bins, bin(), mat, { far: 300, shadow: 0 })
	instance(posts, fountainPost(), mat, { far: 300, shadow: 0 })
	const batchOf = (ks, material) => {
		let ni = 0, nv = 0, nx = 0
		for (const k of ks) { ni += k.spots.length; nv += k.geo.attributes.position.count; nx += k.geo.index.count }
		if (!ni) return null
		const b = new THREE.BatchedMesh(ni, nv, nx, material)
		b.perObjectFrustumCulled = false; b.sortObjects = false; b.frustumCulled = false
		for (const k of ks) {
			const gid = b.addGeometry(k.geo), ids = k.ids || (k.ids = []), cid = k.cids || (k.cids = [])
			k.spots.forEach(([x, z, h], i) => {
				const id = b.addInstance(gid)
				b.setMatrixAt(id, m4.compose(v.set(x, ground(x, z) + k.y, z), q.setFromAxisAngle(up, h), one))
				;if (material === casterMat) { cid[i] = id; b.setVisibleAt(id, false) } else ids[i] = id
			})
		}
		group.add(b)
		return b
	}
	const casterMat = mat.clone(); casterMat.defines = { TERRAIN_OFF: '' }
	const main = batchOf(kinds.filter(k => k.material === mat), mat), glow = batchOf(kinds.filter(k => k.material === glowMat), glowMat)
	const caster = batchOf(kinds.filter(k => k.shadow), casterMat)
	main.receiveShadow = glow.receiveShadow = true
	if (caster) { caster.castShadow = true; caster.layers.set(SHADOW_LAYER); caster.visible = false; terrainMode(caster, 'off') } // its depth material too: the ground is in the matrices
	// the tiles: per kind, the copies in each 500 m square
	for (const k of kinds) {
		const tiles = new Map()
		k.spots.forEach(([x, z], i) => { const key = Math.floor(x / TILE) + ',' + Math.floor(z / TILE); let t = tiles.get(key); if (!t) tiles.set(key, t = []); t.push(i) })
		const r = k.geo.boundingSphere.radius
		for (const [key, idx] of tiles) {
			const [tx, tz] = key.split(',').map(Number), x = (tx + 0.5) * TILE, z = (tz + 0.5) * TILE
			list.push({ batch: k.material === mat ? main : glow, ids: idx.map(i => k.ids[i]), cids: k.shadow ? idx.map(i => k.cids[i]) : null, x, z, far: k.far, shadow: k.shadow,
				sphere: new THREE.Sphere(new THREE.Vector3(x, ground(x, z), z), TILE * Math.SQRT1_2 + r + 40), vis: true, cast: false, near: false })
		}
	}
	// shown: near enough (update) and, for the main view, in its frustum (just before the batch draws)
	const frustum = new THREE.Frustum(), pm = new THREE.Matrix4()
	const show = (t, on) => { if (t.vis !== on) { t.vis = on; for (const id of t.ids) t.batch.setVisibleAt(id, on) } }
	for (const b of [main, glow]) b.onBeforeRender = function (renderer, scene, camera, geometry, material, g) {
		if (camera.isPerspectiveCamera) {
			frustum.setFromProjectionMatrix(pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), camera.coordinateSystem, camera.reversedDepth)
			for (const t of list) if (t.batch === this) show(t, t.near && frustum.intersectsSphere(t.sphere))
		}
		THREE.BatchedMesh.prototype.onBeforeRender.call(this, renderer, scene, camera, geometry, material, g)
	}

	// ---- surfaces (draped) and equipment (on the ground at their centre) ----
	const surf = [], kit = []
	const rnd0 = s => () => (s = (s * 16807) % 2147483647) / 2147483647
	const flatPoly = (R, y, hex) => {
		const tri = earcut(R.flat()), pos = []
		for (let i = 0; i < tri.length; i += 3) {
			let [a, b, c] = [R[tri[i]], R[tri[i + 1]], R[tri[i + 2]]]
			if ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) > 0) [b, c] = [c, b] // face up
			pos.push(a[0], y, a[1], b[0], y, b[1], c[0], y, c[1])
		}
		const g = new THREE.BufferGeometry()
		g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
		g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3))
		surf.push(paint(g, hex))
	}
	const rect = (c, ax, u0, u1, v0, v1, y, hex) => { // a rectangle in the pitch frame (u along, v across)
		const p = (u, w) => [c[0] + ax[0] * u - ax[1] * w, c[1] + ax[1] * u + ax[0] * w]
		flatPoly([p(u0, v0), p(u1, v0), p(u1, v1), p(u0, v1)], y, hex)
	}
	const place = (parts, x, z, h) => {
		const base = ground(x, z)
		for (const [g, c] of parts) {
			g.rotateY(h); g.translate(x, 0, z)
			paint(g, c)
			g.setAttribute('aTBase', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count).fill(base), 1))
			kit.push(g)
		}
	}
	const LINE = 0xe9ebe6, lw = 0.1
	for (const p of doc.pitches) {
		const R = p.r.slice(0, -1).map(P2)
		if (R.length < 3) continue
		const { c, ax, L, W } = obb(R)
		if (L < 8 || W < 5 || p.s === 'swimming' || p.s === 'shooting') continue
		const sport = p.s || (L * W > 1800 ? 'soccer' : 'multi')
		const turf = p.f === 'grass' ? 0x557a3c : p.f === 'dirt' || p.f === 'unpaved' ? 0x8c7a5c : SURF[sport] ?? SURF.multi
		flatPoly(R, 0.12, turf)
		const hl = L / 2 - 1, hw = W / 2 - 1, y = 0.125, edge = (u0, u1, v0, v1) => rect(c, ax, u0, u1, v0, v1, y, LINE)
		if (hl < 3 || hw < 2) continue
		// outline and halfway line
		edge(-hl, hl, -hw, -hw + lw); edge(-hl, hl, hw - lw, hw); edge(-hl, -hl + lw, -hw, hw); edge(hl - lw, hl, -hw, hw)
		if (sport !== 'tennis') edge(-lw / 2, lw / 2, -hw, hw)
		const at = (u, w) => [c[0] + ax[0] * u - ax[1] * w, c[1] + ax[1] * u + ax[0] * w], h = Math.atan2(ax[0], ax[1])
		// h turns a model's local +z onto the pitch axis (+u) and its local x across the pitch
		if (sport === 'soccer' || sport === 'football' || sport === 'futsal' || sport === 'multi') {
			const gw = Math.min(7.3, W * 0.2), box_ = Math.min(16, L * 0.15)
			for (const s of [-1, 1]) {
				edge(s * hl - (s > 0 ? box_ : 0), s * hl + (s < 0 ? box_ : 0), -Math.min(hw, gw * 2), -Math.min(hw, gw * 2) + lw)
				edge(s * hl - (s > 0 ? box_ : 0), s * hl + (s < 0 ? box_ : 0), Math.min(hw, gw * 2) - lw, Math.min(hw, gw * 2))
				edge(s * (hl - box_) - lw / 2, s * (hl - box_) + lw / 2, -Math.min(hw, gw * 2), Math.min(hw, gw * 2))
				const [gx, gz] = at(s * hl, 0), gh = gw > 5 ? 2.44 : 2
				place([[box(0.1, gh, 0.1, -gw / 2, 0, 0), 0xf4f4f4], [box(0.1, gh, 0.1, gw / 2, 0, 0), 0xf4f4f4], [box(gw + 0.1, 0.1, 0.1, 0, gh, 0), 0xf4f4f4], [box(gw, gh, 0.04, 0, 0, s > 0 ? 1 : -1), 0xd8dcdf]], gx, gz, h)
			}
		} else if (sport === 'basketball') {
			for (const s of [-1, 1]) {
				const [bx, bz] = at(s * (hl - 0.3), 0)
				place([[cyl(0.07, 0.07, 3.05, 0, 6), 0x4a4f55], [box(1.8, 1.05, 0.05, 0, 2.9, -0.6 * s * 0 + 0.1), 0xf4f4f4], [cyl(0.23, 0.23, 0.03, 3.05, 10, 0, 0.35), 0xd35400]], bx, bz, h + (s > 0 ? Math.PI : 0))
			}
		} else if (sport === 'tennis' || sport === 'volleyball') {
			const [nx, nz] = at(0, 0), nw = W - 1
			place([[box(nw, 0.95, 0.03, 0, 0.05, 0), 0xf2f2f2], [cyl(0.04, 0.04, 1.07, 0, 6, -nw / 2, 0), 0x2c3e50], [cyl(0.04, 0.04, 1.07, 0, 6, nw / 2, 0), 0x2c3e50]].map(([g, col]) => (sport === 'volleyball' && g.translate(0, 1.3, 0), [g, col])), nx, nz, h)
			if (sport === 'tennis') edge(-hl * 0.55, hl * 0.55, -lw / 2, lw / 2)
		}
	}
	// playgrounds: rubber surface, equipment spread over the larger ones
	const RUBBER = [0x8e4b3b, 0x6b7f4a, 0x9a7455]
	const sets = (R, area) => {
		const { c, ax, L } = obb(R), n = Math.max(1, Math.min(3, Math.floor(area / 250))), rnd = rnd0(Math.floor(Math.abs(c[0] * 7 + c[1] * 13)) + 1)
		for (let i = 0; i < n; i++) {
			const u = (i - (n - 1) / 2) * Math.min(9, L / n)
			place(playset(rnd), c[0] + ax[0] * u, c[1] + ax[1] * u, Math.atan2(ax[0], ax[1]) + Math.PI / 2)
		}
	}
	for (const r of doc.play) {
		const R = r.slice(0, -1).map(P2)
		if (R.length < 3) continue
		let a = 0; for (let i = 0; i < R.length; i++) { const p = R[i], q2 = R[(i + 1) % R.length]; a += p[0] * q2[1] - q2[0] * p[1] }
		if (Math.abs(a / 2) < 30) continue
		flatPoly(R, 0.12, RUBBER[Math.floor(hash(R[0][0], R[0][1]) * 3)])
		sets(R, Math.abs(a / 2))
	}
	for (const p of doc.playPts) { const [x, z] = P2(p); if (!avoid(x, z)) place(playset(rnd0(Math.floor(Math.abs(x * 7 + z * 13)) + 1)), x, z, hash(x, z) * 6.28) }
	for (const r of doc.gyms) { const R = r.slice(0, -1).map(P2); if (R.length < 3) continue; flatPoly(R, 0.12, 0x6b6f73); const { c } = obb(R); place(gymset(), c[0], c[1], 0) }
	for (const p of doc.gymPts) { const [x, z] = P2(p); place(gymset(), x, z, hash(x, z) * 6.28) }
	// hedges: clipped box hedges, 0.9 m
	const hedgeCol = 0x2f5a2a
	for (const h of doc.hedges) {
		const Q = h.map(P2)
		for (let i = 1; i < Q.length; i++) {
			const a = Q[i - 1], b = Q[i], L = Math.hypot(b[0] - a[0], b[1] - a[1])
			if (L < 0.2) continue
			const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2
			place([[box(0.7, 0.9, L + 0.3), hedgeCol]], mx, mz, Math.atan2(b[0] - a[0], b[1] - a[1]))
		}
	}
	// ponds: still water, level at the lowest ground on the shore (the banks rise round it)
	const pondGeo = []
	for (const r of doc.ponds || []) {
		const R = r.slice(0, -1).map(P2)
		if (R.length < 3) continue
		const tri = earcut(R.flat()), pos = []
		let base = Infinity
		for (const [x, z] of R) base = Math.min(base, ground(x, z))
		for (let i = 0; i < tri.length; i += 3) {
			let [a, b, c] = [R[tri[i]], R[tri[i + 1]], R[tri[i + 2]]]
			if ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) > 0) [b, c] = [c, b]
			pos.push(a[0], 0.2, a[1], b[0], 0.2, b[1], c[0], 0.2, c[1])
		}
		const g = new THREE.BufferGeometry()
		g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
		g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3))
		g.setAttribute('aTBase', new THREE.BufferAttribute(new Float32Array(pos.length / 3).fill(base), 1))
		pondGeo.push(g)
	}
	if (pondGeo.length) {
		const ponds = new THREE.Mesh(mergeGeometries(pondGeo), new THREE.MeshStandardMaterial({ color: 0x2c5f6e, roughness: 0.18, metalness: 0.25, envMapIntensity: 0.7 }))
		ponds.receiveShadow = true
		terrainMode(ponds, 'base')
		group.add(ponds)
	}
	const surfaces = surf.length ? new THREE.Mesh(mergeGeometries(surf), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, envMapIntensity: 0.3 })) : null
	if (surfaces) { surfaces.receiveShadow = true; group.add(surfaces) }
	let kitMesh = null
	if (kit.length) {
		kitMesh = new THREE.Mesh(mergeGeometries(kit), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.1, envMapIntensity: 0.4 }))
		kitMesh.castShadow = kitMesh.receiveShadow = true
		terrainMode(kitMesh, 'base')
		group.add(kitMesh)
	}
	return {
		group, surfaces,
		// lantern spots for the night layer's lamp heads: [x, z, 1 on the seaside promenade]
		lampSpots: lamps.map(([x, z], i) => [x, z, promenade.has(i) ? 1 : 0]),
		counts: { lamps: lamps.length, benches: benches.length, bins: bins.length, pitches: doc.pitches.length, playgrounds: doc.play.length + doc.playPts.length },
		update(cam, night) {
			glowMat.emissiveIntensity = 1.6 * night
			let changed = false, casting = false
			for (const t of list) {
				const d2 = (t.x - cam.x) ** 2 + (t.z - cam.z) ** 2, farAt = t.far + Math.max(cam.y, 0)
				t.near = d2 < farAt * farAt
				const cast = t.near && d2 < t.shadow * t.shadow
				if (t.cast !== cast) { t.cast = cast; changed = true; if (t.cids) for (const id of t.cids) caster.setVisibleAt(id, cast) }
				casting ||= cast
			}
			if (caster) caster.visible = casting
			return changed
		},
	}
}
