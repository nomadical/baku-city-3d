// People strolling on the Seaside Boulevard: the OSM footpaths inside the paved parks (green k 3) and the
// promenade along the sea balustrade, joined where a path ends near it. Walkers go alone or in twos and
// threes side by side, keep to the right of the path, mostly carry straight on at junctions, now and then
// stop for a while. How many are out follows the hour (the boulevard is fullest on summer-style evenings,
// nearly empty before dawn). The whole boulevard is simulated (a few thousand walkers, cheap); only those
// within NEAR of the camera are drawn. The walk cycle (legs and arms swinging, a little bob) is in the
// vertex shader; the figures are a few boxes each, two builds (trousers, dress) and children scaled down.
// One regular keeps to the promenade by the sea at an easy pace, alone: Eyyub Yaqubov, 1.92 m, in a light
// grey jacket over a navy shirt and dark trousers: Murad Nabiyev's head-and-shoulders scan (Sketchfab, see
// the credits), simplified, with a body grown from it (data/models/eyyub.glb, scripts/build_eyyub.mjs),
// ~5,400 triangles in all. Until it has loaded, or if it fails, he is a box figure like the rest.
// With the cheat code (index.html: eyyubyagubovich, setFaces) everyone else has his face too (being Eyyub
// Yaqubov): within FACE of the camera the walkers are his head scan on smooth bodies (data/models/crowd.glb,
// scripts/build_crowd.mjs, loaded only then): men, women in dresses with long hair, boys and girls with the
// head a third bigger, all in their own colours, broader or slighter. Further out, until that has loaded, and
// without the code, they are the box figures.
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { loadGLB, solidify } from './glb.mjs?v=17'

const NEAR = 320, CALM = 140 // drawn within NEAR m; walkers only come and go further away than CALM
const FACE = 110 // his face (the crowd's builds) within this many m, box figures beyond
const PEAK = 7 // people per 100 m of path at the busiest hour
const STRIDE = 1.45 // m per gait cycle (two steps)
const PROM_IN = 3.5 // the promenade: this far inland of the balustrade
// share of the busiest hour's walkers out, by hour (Baku time)
const DAY = [0.4, 0.25, 0.14, 0.07, 0.05, 0.06, 0.12, 0.2, 0.24, 0.27, 0.3, 0.34, 0.38, 0.4, 0.4, 0.42, 0.5, 0.62, 0.78, 0.92, 1.0, 1.0, 0.85, 0.6]
// no greys or whites: the regular is the only one in a grey jacket, so he can be told from the rest
const TOPS = [0x2f6f8f, 0x1b1d22, 0x2c3e66, 0x8a1c1c, 0xa0522d, 0xc9b79c, 0x3f6b4a, 0xd4883a, 0x7c3f7a, 0x9fb8d0, 0xe0c341, 0x4b3a6b]
const LOWS = [0x1f2a44, 0x23262b, 0x2e3a59, 0x6b5b45, 0x2e3a59, 0x8b6f47, 0x15171a]
const DRESS = [0x8a1c1c, 0x1b1d22, 0x2c3e66, 0xc9b79c, 0x7c3f7a, 0x3f6b4a, 0xc46a3a, 0xb34d6b]

function mulberry(a) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 } }
const mod = (a, n) => ((a % n) + n) % n
const inRing = (x, z, P) => {
	let c = false
	for (let i = 0, j = P.length - 1; i < P.length; j = i++)
		if ((P[i][1] > z) !== (P[j][1] > z) && x < (P[j][0] - P[i][0]) * (z - P[i][1]) / (P[j][1] - P[i][1]) + P[i][0]) c = !c
	return c
}

// ---------- the figure (1 m units, feet at the origin, facing +z) ----------
// part: 0 still, 1/2 left/right leg (hip pivot), 3/4 left/right arm (shoulder pivot)
// slot: 0 skin, 1 top (instance colour), 2 trousers or dress (aLow), 3 shoes, 4 hair, 5 tights, 6 shirt,
// 7 fringe and beard
function box(w, h, d, x, y, z, part, slot, taper = 1) {
	const g = new THREE.BoxGeometry(w, h, d).translate(x, y + h / 2, z)
	if (taper !== 1) { // the top face scaled by taper (a torso wider at the shoulders, a flared dress)
		const p = g.attributes.position
		for (let i = 0; i < p.count; i++) if (p.getY(i) > y + h / 2) { p.setX(i, x + (p.getX(i) - x) * taper); p.setZ(i, z + (p.getZ(i) - z) * Math.sqrt(taper)) }
		g.computeVertexNormals()
	}
	g.deleteAttribute('uv')
	const n = g.attributes.position.count
	g.setAttribute('part', new THREE.Float32BufferAttribute(new Float32Array(n).fill(part), 1))
	g.setAttribute('slot', new THREE.Float32BufferAttribute(new Float32Array(n).fill(slot), 1))
	return g
}
// kind: 0 trousers, 1 dress, 2 the regular's stand-in (jacket over an open shirt) until his own mesh loads
function figure(kind) {
	const dress = kind === 1, suit = kind === 2
	const P = []
	for (const [s, part] of [[-1, 1], [1, 2]]) {
		P.push(box(0.13, 0.8, 0.15, 0.09 * s, 0.07, 0, part, dress ? 5 : 2))
		P.push(box(0.13, 0.07, 0.24, 0.09 * s, 0, 0.04, part, 3))
	}
	for (const [s, part] of [[-1, 3], [1, 4]]) {
		P.push(box(0.09, 0.5, 0.1, 0.25 * s, 0.9, 0, part, 1))
		P.push(box(0.08, 0.1, 0.09, 0.25 * s, 0.8, 0, part, 0))
	}
	if (dress) P.push(box(0.44, 0.55, 0.3, 0, 0.42, 0, 0, 2, 0.72), box(0.34, 0.45, 0.2, 0, 0.97, 0, 0, 1, 1.12))
	else P.push(box(0.32, 0.1, 0.19, 0, 0.84, 0, 0, 2), box(0.33, 0.48, 0.2, 0, 0.94, 0, 0, 1, 1.15))
	P.push(box(0.1, 0.07, 0.1, 0, 1.42, 0, 0, 0)) // neck
	P.push(box(0.17, 0.21, 0.2, 0, 1.48, 0.01, 0, 0)) // head
	if (suit) P.push(box(0.12, 0.24, 0.012, 0, 1.18, 0.108, 0, 6), box(0.19, 0.03, 0.22, 0, 1.68, 0, 0, 4)) // open jacket over the shirt; little hair
	else P.push(box(0.19, 0.07, 0.22, 0, 1.65, 0, 0, 4)) // hair
	if (dress) P.push(box(0.19, 0.26, 0.06, 0, 1.4, -0.09, 0, 4)) // long hair down the back
	return mergeGeometries(P)
}

// map: a textured figure (the regular's own; its colours from the texture), else the box figures' colour slots.
// crowd: textured and coloured: slot 8 shows the texture as it is (his head, his hands), the other slots sample
// a white swatch and take the person's colours as the box figures do
export function material(map = null, crowd = false) {
	const mat = new THREE.MeshStandardMaterial(map && !crowd ? { map, roughness: 0.8, metalness: 0 } : { map, vertexColors: true, roughness: 0.85, metalness: 0 })
	mat.onBeforeCompile = sh => {
		sh.vertexShader = sh.vertexShader
			.replace('#include <common>', `#include <common>
attribute float part; attribute float slot; attribute vec4 aLow; attribute vec2 aWalk;
// swing about the x axis through height py (a positive angle takes what hangs below backwards)
vec3 pedSwing(vec3 p, float a, float py) { float c = cos(a), s = sin(a); p.y -= py; return vec3(p.x, py + c * p.y - s * p.z, s * p.y + c * p.z); }
// the pose: legs from the hip, arms from the shoulder; shins (5/6) also bend at the knee, most while the leg
// swings forward, and forearms (7/8) at the elbow, a little always and more as the arm comes forward.
// k = 1 for positions, 0 for normals (rotation only).
vec3 pedPose(vec3 p, float k) {
	float sw = sin(aWalk.x) * aWalk.y, cw = cos(aWalk.x) * aWalk.y;
	if (part < 0.5) return p;
	if (part < 2.5) return pedSwing(p, part < 1.5 ? sw : -sw, 0.88 * k);
	if (part < 4.5) return pedSwing(p, part < 3.5 ? -0.8 * sw : 0.8 * sw, 1.39 * k);
	if (part < 6.5) { bool l = part < 5.5; return pedSwing(pedSwing(p, max(0.0, l ? -cw : cw) * 1.6, 0.47 * k), l ? sw : -sw, 0.88 * k); }
	bool l = part < 7.5; float a = l ? -0.8 * sw : 0.8 * sw;
	return pedSwing(pedSwing(p, -(0.2 + max(0.0, -a) * 0.8), 1.044 * k), a, 1.39 * k);
}`)
			.replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
	objectNormal = pedPose(objectNormal, 0.0);`)
			.replace('#include <begin_vertex>', `#include <begin_vertex>
	transformed = pedPose(transformed, 1.0);
	transformed.y += 0.06 * aWalk.y * (abs(cos(aWalk.x)) - 0.6); // lowest with the legs apart`)
		if (!map || crowd) sh.vertexShader = sh.vertexShader.replace('#include <color_vertex>', `vColor = vec4(1.0);
	vec3 skin = vec3(0.48, 0.22, 0.12); // his (crowd.glb's skin swatch, linear), so no one's skin changes at FACE
	vec3 hair = mix(vec3(0.04, 0.03, 0.025), vec3(0.32, 0.2, 0.11), fract(aLow.w * 7.0) * fract(aLow.w * 3.0));
#ifdef USE_INSTANCING_COLOR
	vec3 top = instanceColor.rgb;
#else
	vec3 top = vec3(0.8);
#endif
	vColor.rgb = slot < 0.5 ? skin : slot < 1.5 ? top : slot < 2.5 ? aLow.rgb : slot < 3.5 ? vec3(0.06) : slot < 4.5 ? hair : slot < 5.5 ? vec3(0.1, 0.085, 0.08) : slot < 6.5 ? vec3(0.018, 0.04, 0.12) : slot < 7.5 ? vec3(0.13, 0.11, 0.1) : vec3(1.0);`)
		// the regular's texture has the scan's light baked in: a per-vertex gain evens it out. The daytime lift
		// (solidify: the texture as emissive) only where the texture shows, not on the crowd's coloured clothes
		if (map) {
			sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float gain; varying float vGain; varying float vTex;')
				.replace('#include <begin_vertex>', `#include <begin_vertex>\n\tvGain = gain; vTex = ${crowd ? 'step(7.5, slot)' : '1.0'};`)
			sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vGain; varying float vTex;')
				.replace('#include <map_fragment>', '#include <map_fragment>\n\tdiffuseColor.rgb *= vGain;')
				.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n\ttotalEmissiveRadiance *= vGain * vTex;')
		}
	}
	mat.customProgramCacheKey = () => crowd ? 'pedestrian-crowd' : map ? 'pedestrian-textured' : 'pedestrian'
	return mat
}

// a loaded primitive as plain floats (meshopt leaves attributes quantised), its _PART, _SLOT and _GAIN renamed
// for the shader, in its node's placement
function plainGeometry(src) {
	const g = new THREE.BufferGeometry()
	for (const [name, A] of Object.entries(src.geometry.attributes)) {
		const f = new Float32Array(A.count * A.itemSize)
		for (let i = 0; i < A.count; i++) for (let c = 0; c < A.itemSize; c++) f[i * A.itemSize + c] = A.getComponent(i, c)
		if (name === '_part' || name === '_slot') for (let i = 0; i < f.length; i++) f[i] = Math.round(f[i])
		g.setAttribute({ _part: 'part', _slot: 'slot', _gain: 'gain' }[name] ?? name, new THREE.BufferAttribute(f, A.itemSize))
	}
	if (!g.attributes.gain) g.setAttribute('gain', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count).fill(1), 1))
	g.setIndex(src.geometry.index)
	g.applyMatrix4(src.matrixWorld)
	return g
}
const CROWD = ['man', 'woman', 'boy', 'girl'] // the crowd's builds: mesh kinds 3-6
// crowd.glb's builds: { geos: { man, woman, boy, girl }, map }
export async function loadCrowd(url) {
	const root = await loadGLB(url)
	if (!root) return null
	root.updateMatrixWorld(true)
	const geos = {}
	let map = null
	root.traverse(o => { if (o.isMesh && CROWD.includes(o.name)) { geos[o.name] = plainGeometry(o); map = o.material.map } })
	if (CROWD.some(n => !geos[n]?.attributes.slot)) return null
	return { geos, map }
}

// ---------- the network ----------
// paths: roadsDoc.paths ({p: [[lon, lat]...], b: bridge}); parks: green parks; rail: the balustrade lines
// ([[lon, lat]...]); sea: the sea ring ([[lon, lat]...])
function buildNetwork({ paths, parks, rail = [], sea = null, proj }) {
	const nodes = [], key = new Map(), adj = [], edges = []
	const node = (x, z, k) => {
		let i = k != null ? key.get(k) : undefined
		if (i === undefined) { i = nodes.length; nodes.push([x, z]); adj.push([]); if (k != null) key.set(k, i) }
		return i
	}
	const edge = (a, b, prom = false) => {
		if (a === b) return
		const [ax, az] = nodes[a], [bx, bz] = nodes[b], L = Math.hypot(bx - ax, bz - az)
		if (L < 0.05) return
		const e = edges.length
		edges.push({ a, b, L, dx: (bx - ax) / L, dz: (bz - az) / L, prom })
		adj[a].push(e); adj[b].push(e)
	}
	// the boulevard: paved parks that reach the balustrade (or all paved parks, if there is no balustrade)
	const railP = rail.map(l => l.map(([lon, lat]) => proj(lon, lat)))
	const nearRail = (x, z, d) => railP.some(l => l.some(([px, pz]) => Math.abs(px - x) < d && Math.abs(pz - z) < d))
	const rings = parks.filter(p => p.k === 3).map(p => p.r.map(([lon, lat]) => proj(lon, lat)))
		.filter(R => !railP.length || R.some(([x, z]) => nearRail(x, z, 250)))
	const boxes = rings.map(R => R.reduce((b, [x, z]) => [Math.min(b[0], x), Math.min(b[1], z), Math.max(b[2], x), Math.max(b[3], z)], [Infinity, Infinity, -Infinity, -Infinity]))
	const inside = (x, z) => rings.some((R, i) => { const b = boxes[i]; return x >= b[0] && x <= b[2] && z >= b[1] && z <= b[3] && inRing(x, z, R) })
	for (const p of paths) {
		if (p.b || p.p.length < 2) continue
		const Q = p.p.map(([lon, lat]) => proj(lon, lat))
		for (let i = 1; i < Q.length; i++) {
			const mx = (Q[i][0] + Q[i - 1][0]) / 2, mz = (Q[i][1] + Q[i - 1][1]) / 2
			if (!inside(mx, mz) && !nearRail(mx, mz, 30)) continue
			edge(node(...Q[i - 1], p.p[i - 1].join()), node(...Q[i], p.p[i].join()))
		}
	}
	// the promenade: each balustrade line moved inland (the side away from the sea), resampled every 10 m
	const seaP = sea ? sea.map(([lon, lat]) => proj(lon, lat)) : null
	const prom = []
	for (const L of railP) {
		if (L.length < 2) continue
		const S = [L[0]]
		for (let i = 1; i < L.length; i++) {
			const [ax, az] = L[i - 1], [bx, bz] = L[i], k = Math.max(1, Math.round(Math.hypot(bx - ax, bz - az) / 10))
			for (let j = 1; j <= k; j++) S.push([ax + (bx - ax) * j / k, az + (bz - az) * j / k])
		}
		if (S.length < 2) continue
		const m = Math.floor(S.length / 2), a = S[Math.max(0, m - 1)], b = S[Math.min(S.length - 1, m + 1)]
		const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / l, nz = (b[0] - a[0]) / l
		const side = seaP && inRing(S[m][0] + nx * 15, S[m][1] + nz * 15, seaP) ? -1 : 1
		let prev = -1
		for (let i = 0; i < S.length; i++) {
			const p = S[Math.max(0, i - 1)], q = S[Math.min(S.length - 1, i + 1)], ll = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1
			const n = node(S[i][0] - (q[1] - p[1]) / ll * PROM_IN * side, S[i][1] + (q[0] - p[0]) / ll * PROM_IN * side)
			prom.push(n)
			const e0 = edges.length
			if (prev >= 0) edge(prev, n, true)
			if (edges.length > e0) edges[e0].sea = [(q[1] - p[1]) / ll * side, -(q[0] - p[0]) / ll * side] // towards the balustrade
			prev = n
		}
	}
	// paths that end near the promenade lead onto it
	if (prom.length) for (let i = 0; i < nodes.length; i++) {
		if (adj[i].length !== 1 || prom.includes(i)) continue
		const [x, z] = nodes[i]
		let best = -1, bd = 15
		for (const j of prom) { const d = Math.hypot(nodes[j][0] - x, nodes[j][1] - z); if (d < bd) { bd = d; best = j } }
		if (best >= 0) edge(i, best)
	}
	// drop scraps: components under 40 m of path
	const comp = new Int32Array(nodes.length).fill(-1), compLen = []
	for (let s = 0; s < nodes.length; s++) {
		if (comp[s] >= 0 || !adj[s].length) continue
		const c = compLen.length, st = [s]; let len = 0
		comp[s] = c
		while (st.length) {
			const i = st.pop()
			for (const e of adj[i]) { const E = edges[e], o = E.a === i ? E.b : E.a; if (E.a === i) len += E.L; if (comp[o] < 0) { comp[o] = c; st.push(o) } }
		}
		compLen.push(len)
	}
	const live = edges.map(E => compLen[comp[E.a]] >= 40)
	return { nodes, adj, edges, live, length: edges.reduce((a, E, i) => a + (live[i] ? E.L : 0), 0) }
}

export function buildPedestrians({ paths, parks, rail, sea, proj, small = false, seed = 7, regularUrl = null, crowdUrl = null }) {
	const net = buildNetwork({ paths, parks, rail, sea, proj })
	const { nodes, adj, edges, live } = net
	const group = new THREE.Group()
	group.name = 'pedestrians'
	const rnd = mulberry(seed)
	const pickR = a => a[Math.floor(rnd() * a.length)]

	// walkers: groups of 1-3 sharing a route; spread over the paths by length
	const people = Math.round(net.length / 100 * PEAK * (small ? 0.45 : 1))
	const cum = [], liveIdx = []
	let tot = 0
	edges.forEach((E, i) => { if (live[i]) { tot += E.L; cum.push(tot); liveIdx.push(i) } })
	const walkers = []
	let nPeople = 0
	while (tot > 0 && nPeople < people) {
		const t = rnd() * tot
		let lo = 0, hi = cum.length - 1
		while (lo < hi) { const m = (lo + hi) >> 1; if (cum[m] < t) lo = m + 1; else hi = m }
		const e = liveIdx[lo], r = rnd(), n = r < 0.5 ? 1 : r < 0.85 ? 2 : 3
		const v0 = 1.05 + rnd() * 0.45
		const members = []
		for (let k = 0; k < n; k++) {
			const kidOk = n > 1 && k === n - 1 && rnd() < 0.35
			const dress = rnd() < (kidOk ? 0.45 : 0.42)
			members.push({
				kind: dress ? 1 : 0, face: 3 + (dress ? 1 : 0) + (kidOk ? 2 : 0),
				scale: kidOk ? 0.55 + rnd() * 0.2 : (dress ? 0.9 : 0.95) + rnd() * 0.15,
				wide: kidOk ? 0.95 + rnd() * 0.1 : 0.86 + rnd() * rnd() * 0.5, // broader or slighter
				top: pickR(TOPS), low: dress ? pickR(DRESS) : pickR(LOWS), tone: Math.min(1, rnd() * rnd() * 1.6),
				x: 0, z: 0, h: 0, ph: rnd() * 6.28, placed: false,
			})
		}
		walkers.push({
			e, dir: rnd() < 0.5 ? 0 : 1, s: rnd() * edges[e].L, v: v0, v0, vt: v0, n, members,
			off: 0.5 + rnd() * 0.8, wait: 0, nextStop: 20 + rnd() * 200, r: rnd(), on: false,
		})
		nPeople += n
	}
	// the regular on the promenade: always out, never in a hurry, stops now and then to look at the sea
	const promIdx = liveIdx.filter(i => edges[i].prom)
	if (promIdx.length) {
		const e = pickR(promIdx)
		walkers.push({
			e, dir: rnd() < 0.5 ? 0 : 1, s: rnd() * edges[e].L, v: 0.95, v0: 0.95, vt: 0.95, n: 1, special: true,
			members: [{ kind: 2, face: 2, scale: 1.13, wide: 1, top: 0xc8c8c2, low: 0x2a2d33, tone: 0.3, x: 0, z: 0, h: 0, ph: 0, placed: false }],
			off: 0.9, wait: 0, nextStop: 40 + rnd() * 120, r: -1, on: false,
		})
		nPeople++
	}

	// drawing: one mesh per build, instance colour = top, aLow = trousers or dress + skin tone, aWalk =
	// gait phase and swing
	const cap = Math.min(nPeople, small ? 900 : 2400), faceCap = Math.min(nPeople, small ? 250 : 600)
	const mat = material()
	const caps = [cap, cap, 1, faceCap, faceCap, faceCap / 2, faceCap / 2]
	const meshes = [0, 1, 2, 3, 4, 5, 6].map(kind => {
		const geo = kind < 3 ? figure(kind) : new THREE.BufferGeometry(), c = caps[kind]
		const low = new THREE.InstancedBufferAttribute(new Float32Array(c * 4), 4).setUsage(THREE.DynamicDrawUsage)
		const walk = new THREE.InstancedBufferAttribute(new Float32Array(c * 2), 2).setUsage(THREE.DynamicDrawUsage)
		geo.setAttribute('aLow', low); geo.setAttribute('aWalk', walk)
		const m = new THREE.InstancedMesh(geo, mat, Math.max(c, 1))
		m.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
		m.setColorAt(0, new THREE.Color()) // allocates instanceColor
		m.instanceColor.setUsage(THREE.DynamicDrawUsage)
		m.count = 0; m.frustumCulled = false; m.castShadow = true; m.receiveShadow = true
		m.userData = { low, walk }
		m.userData.ready = kind < 3 // the crowd's builds once loaded; drawn only with someone in them (update)
		group.add(m)
		return m
	})
	// the crowd's faces: off until setFaces(true) (the cheat code), which loads crowd.glb the first time
	let faces = false, wantFaces = false, crowd = null
	const setFaces = (on = !wantFaces) => {
		wantFaces = on
		if (on && !crowd && crowdUrl) crowd = loadCrowd(crowdUrl).catch(() => null).then(c => { if (c) dressCrowd(c); return c })
		faces = on && meshes[3].userData.ready
		return on
	}
	const dressCrowd = c => {
		const cmat = material(c.map, true)
		CROWD.forEach((name, i) => {
			const m = meshes[3 + i], g = c.geos[name]
			g.setAttribute('aLow', m.userData.low); g.setAttribute('aWalk', m.userData.walk)
			m.geometry.dispose(); m.geometry = g; m.material = cmat; m.userData.ready = true
		})
		solidify(meshes[3]) // the daytime lift, as the regular's (the material is shared)
		faces = wantFaces
	}

	// the regular in full (regularUrl): his own mesh sharing his instance (matrix, colour, gait); the box
	// figure stands in until it has loaded. In the figure's units already, with a part attribute for the gait.
	const reg = meshes[2]
	const own = new THREE.InstancedMesh(new THREE.BufferGeometry(), mat, 1)
	own.instanceMatrix = reg.instanceMatrix; own.instanceColor = reg.instanceColor
	own.count = 0; own.visible = false; own.frustumCulled = false; own.castShadow = true; own.receiveShadow = true
	group.add(own)
	if (regularUrl) loadGLB(regularUrl).then(root => {
		let src = null
		root?.updateMatrixWorld(true)
		root?.traverse(o => { if (o.isMesh && !src) src = o })
		if (!src) return
		// to plain floats: meshopt leaves attributes quantised (normalised integers)
		const g = plainGeometry(src)
		if (!g.attributes.part) return
		g.setAttribute('aLow', reg.userData.low); g.setAttribute('aWalk', reg.userData.walk)
		own.geometry.dispose()
		own.geometry = g
		own.material = material(src.material.map)
		solidify(own) // the daytime lift of the other downloaded models (the scan's texture has its own shading)
		own.userData.ready = true; reg.userData.ready = false
	})

	const turn = w => {
		const E = edges[w.e], at = w.dir === 0 ? E.b : E.a
		const hx = w.dir === 0 ? E.dx : -E.dx, hz = w.dir === 0 ? E.dz : -E.dz
		const opts = [], wts = []
		let sum = 0
		for (const o of adj[at]) {
			if (o === w.e || !live[o]) continue
			const F = edges[o], d = F.a === at ? 0 : 1, fx = d === 0 ? F.dx : -F.dx, fz = d === 0 ? F.dz : -F.dz
			const wt = (0.25 + Math.max(0, hx * fx + hz * fz) ** 2 * 3) * (w.special && F.prom ? 40 : 1) // mostly straight on
			sum += wt; opts.push([o, d]); wts.push(sum)
		}
		if (!opts.length) { w.dir ^= 1; return } // a dead end: back the way they came
		const t = rnd() * sum
		const [o, d] = opts[wts.findIndex(x => x >= t)]
		w.e = o; w.dir = d
	}

	const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v3 = new THREE.Vector3(), sc = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), col = new THREE.Color()
	const FACE2 = FACE * FACE
	let drawn = 0

	function update(dt, { cam, hour, y = 0.08 }) {
		dt = Math.min(Math.max(dt, 0), 0.25)
		const h0 = Math.floor(mod(hour, 24)), f = mod(hour, 1)
		const share = DAY[h0] + (DAY[(h0 + 1) % 24] - DAY[h0]) * f
		const cx = cam.x, cz = cam.z, far = cam.y > NEAR * 1.5 // too high up to see anyone
		const n = [0, 0, 0, 0, 0, 0, 0]
		for (const w of walkers) {
			const E0 = edges[w.e], s0 = w.dir === 0 ? w.s : E0.L - w.s
			const px = nodes[E0.a][0] + E0.dx * s0, pz = nodes[E0.a][1] + E0.dz * s0
			const d2 = (px - cx) ** 2 + (pz - cz) ** 2
			// out or home with the hour, but never in sight of the camera
			const want = w.r < share
			if (want !== w.on && (far || d2 > CALM * CALM)) { w.on = want; for (const m of w.members) m.placed = false }
			if (!w.on) continue
			// stroll, now and then stand a while
			if (w.wait > 0) { w.wait -= dt; w.vt = 0 }
			else { w.vt = w.v0; w.nextStop -= w.v * dt; if (w.nextStop < 0) { w.wait = 4 + rnd() * 25; w.nextStop = 60 + rnd() * 300 } }
			w.v += Math.sign(w.vt - w.v) * Math.min(Math.abs(w.vt - w.v), 1.2 * dt)
			w.s += w.v * dt
			let guard = 0
			while (w.s > edges[w.e].L && guard++ < 8) { w.s -= edges[w.e].L; turn(w) }
			if (far || d2 > NEAR * NEAR) { for (const m of w.members) m.placed = false; continue }
			// draw: side by side across the path, to the right of the way they walk
			const E = edges[w.e], s = w.dir === 0 ? w.s : E.L - w.s
			const hx = w.dir === 0 ? E.dx : -E.dx, hz = w.dir === 0 ? E.dz : -E.dz
			const bx = nodes[E.a][0] + E.dx * s, bz = nodes[E.a][1] + E.dz * s
			const k = Math.min(1, dt * 3)
			// standing still: a group turns in to talk (each to the group's middle, the middle one of three to one of
			// the others), someone alone on the promenade to the sea
			const still = w.wait > 0 && w.v < 0.3
			w.members.forEach((m, i) => {
				const o = w.off + (i - (w.n - 1) / 2) * 0.62
				const tx = bx - hz * o, tz = bz + hx * o
				if (!m.placed) { m.x = tx; m.z = tz; m.h = Math.atan2(hx, hz); m.placed = true }
				else {
					// eased, so the corners of the paths are rounded off
					const ox = m.x, oz = m.z
					m.x += (tx - m.x) * k; m.z += (tz - m.z) * k
					const mx = m.x - ox, mz = m.z - oz
					let th = null
					if (still) {
						if (w.n > 1) { const side = i - (w.n - 1) / 2 || 0.5; th = Math.atan2(hz * side, -hx * side) } // across the path, to the others
						else if (E.sea) th = Math.atan2(E.sea[0], E.sea[1])
					} else if (mx * mx + mz * mz > 1e-6) th = Math.atan2(mx, mz)
					if (th !== null) { const dh = mod(th - m.h + Math.PI, 2 * Math.PI) - Math.PI; m.h += dh * Math.min(1, dt * (still ? 1.5 : 6)) }
				}
				const stride = STRIDE * m.scale
				m.ph += w.v * dt / stride * 2 * Math.PI
				m.near = d2 < (m.near ? FACE2 * 1.1 : FACE2 * 0.9) // a margin, so no one flickers between the two at FACE
				let kind = faces && m.face > 2 && m.near ? m.face : m.kind
				if (n[kind] >= caps[kind]) kind = m.kind // the face builds full: a box figure
				const mesh = meshes[kind], j = n[kind]
				if (j >= caps[kind]) return
				n[kind]++
				mesh.setMatrixAt(j, m4.compose(v3.set(m.x, y, m.z), q.setFromAxisAngle(up, m.h), sc.set(m.scale * m.wide, m.scale, m.scale * (0.4 + 0.6 * m.wide))))
				mesh.setColorAt(j, col.setHex(m.top))
				col.setHex(m.low)
				mesh.userData.low.setXYZW(j, col.r, col.g, col.b, m.tone)
				mesh.userData.walk.setXY(j, m.ph, Math.min(1, w.v / 0.9) * (m.kind === 1 ? 0.34 : 0.42)) // shorter steps in a dress
			})
		}
		// an instanced mesh with no instances still costs a draw and a shadow draw
		meshes.forEach((m, i) => {
			m.count = n[i]; m.visible = n[i] > 0 && m.userData.ready
			m.instanceMatrix.needsUpdate = true; m.instanceColor.needsUpdate = true
			m.userData.low.needsUpdate = true; m.userData.walk.needsUpdate = true
		})
		own.count = n[2]; own.visible = n[2] > 0 && own.userData.ready === true
		drawn = n.reduce((a, b) => a + b, 0)
		return drawn
	}
	return {
		group, update, net, setFaces,
		get faces() { return wantFaces },
		get count() { return walkers.reduce((a, w) => a + (w.on ? w.n : 0), 0) },
		get drawn() { return drawn },
		total: nPeople,
		// where the regular is (for finding him from the console): [x, z]
		get regular() { const w = walkers.find(w => w.special); if (!w) return null; const E = edges[w.e], s = w.dir === 0 ? w.s : E.L - w.s; return [nodes[E.a][0] + E.dx * s, nodes[E.a][1] + E.dz * s] },
	}
}
