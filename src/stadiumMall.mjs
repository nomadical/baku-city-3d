// Tofiq Bahramov Republican Stadium and Ganjlik Mall, modelled from Esri aerial imagery (layout, heights
// read off the shadows) and photos (reference only): a Wikimedia Commons interior view of the stadium
// after its 2012 rebuild, the architect's (Chapman Taylor) photos of the mall.
//
// Stadium: a single-tier bowl round a running track, under a white membrane ring roof whose outer edge
// is scalloped between the radial panels, carried on V-columns behind the stands. The south main stand
// has its own straight roof; the 1951 clock tower stands where the two roofs meet, the old entrance
// block with its courtyard on the north side.
// Mall: a sandstone box with scattered square windows (lit magenta at night), a glazed top floor with a
// terrace along the avenue under a wing-shaped louvred canopy on slender columns, LED-lit at night.
import * as THREE from 'three'
import { baseOf } from './terrain.mjs?v=5'

const C3 = hex => { const c = new THREE.Color(hex); return [c.r, c.g, c.b] }

// one non-indexed mesh: per-vertex colour, night glow and a pattern (aW = kind, u, v; see the shader)
export class Mesher {
	constructor() { this.pos = []; this.col = []; this.em = []; this.w = [] }
	v(p, c, em, w) { this.pos.push(p[0], p[1], p[2]); this.col.push(...c); this.em.push(...em); this.w.push(...w) }
	// triangle / quad; uv per corner, in metres along the surface (pattern units)
	// face: 1 = make the normal point up, -1 = down (flat parts: lit and shadowed from the right side)
	tri(a, b, c, col, { em = [0, 0, 0], k = 0, uv = [[0, 0], [0, 0], [0, 0]], face = 0 } = {}) {
		const cc = C3(col)
		const ny = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2])
		if (face && ny * face < 0) { [b, c] = [c, b]; uv = [uv[0], uv[2], uv[1]] }
		this.v(a, cc, em, [k, ...uv[0]]); this.v(b, cc, em, [k, ...uv[1]]); this.v(c, cc, em, [k, ...uv[2]])
	}
	quad(a, b, c, d, col, o = {}) {
		const uv = o.uv || [[0, 0], [0, 0], [0, 0], [0, 0]]
		this.tri(a, b, c, col, { ...o, uv: [uv[0], uv[1], uv[2]] })
		this.tri(a, c, d, col, { ...o, uv: [uv[0], uv[2], uv[3]] })
	}
	// vertical wall along a polyline from y0 to y1, u = distance along it
	wall(P, y0, y1, col, o = {}, closed = false) {
		let s = 0
		const n = closed ? P.length : P.length - 1
		for (let i = 0; i < n; i++) {
			const a = P[i], b = P[(i + 1) % P.length], L = Math.hypot(b[0] - a[0], b[1] - a[1])
			this.quad([a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], y1, b[1]], [a[0], y1, a[1]], col,
				{ ...o, uv: [[s, y0], [s + L, y0], [s + L, y1], [s, y1]] })
			s += L
		}
	}
	// flat polygon (convex, or star-shaped round its first point) at height y
	cap(P, y, col, o = {}) {
		for (let i = 1; i + 1 < P.length; i++) this.tri([P[0][0], y, P[0][1]], [P[i + 1][0], y, P[i + 1][1]], [P[i][0], y, P[i][1]], col, { face: 1, ...o })
	}
	// box on a ground quad (4 corners, any order round it)
	prism(Q, y0, y1, col, o = {}, top = col) {
		this.wall(Q, y0, y1, col, o, true)
		this.cap(Q, y1, top)
	}
	// round column / strut between two points
	strut(a, b, r, col, o = {}) {
		const g = new THREE.CylinderGeometry(r, r, 1, 8, 1, true)
		const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A)
		g.scale(1, d.length(), 1)
		g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()))
		g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2)
		const p = g.toNonIndexed().attributes.position.array, cc = C3(col)
		for (let i = 0; i < p.length; i += 3) this.v([p[i], p[i + 1], p[i + 2]], cc, o.em || [0, 0, 0], [o.k || 0, 0, 0])
	}
	mesh(mat) {
		const g = new THREE.BufferGeometry()
		g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3))
		g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3))
		g.setAttribute('aEm', new THREE.Float32BufferAttribute(this.em, 3))
		g.setAttribute('aW', new THREE.Float32BufferAttribute(this.w, 3))
		g.computeVertexNormals()
		const m = new THREE.Mesh(g, mat)
		m.castShadow = true; m.receiveShadow = true
		return m
	}
}

// pattern kinds: 1 sandstone with scattered square windows, 2 curtain glass, 3 louvres, 4 pitch,
// 5 stone with a regular window grid, 6 seating rows, 7 paving
export function material(uNight) {
	const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, metalness: 0.02, envMapIntensity: 0.4, side: THREE.DoubleSide })
	mat.onBeforeCompile = sh => {
		sh.uniforms.uNight = uNight
		sh.vertexShader = sh.vertexShader
			.replace('#include <common>', '#include <common>\nattribute vec3 aEm; attribute vec3 aW; varying vec3 vEm; varying vec3 vW;')
			.replace('#include <begin_vertex>', '#include <begin_vertex>\nvEm = aEm; vW = aW;')
		sh.fragmentShader = sh.fragmentShader
			.replace('#include <common>', `#include <common>
				uniform float uNight; varying vec3 vEm; varying vec3 vW;
				float h21(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }`)
			.replace('#include <color_fragment>', `#include <color_fragment>
				float kind = floor(vW.x + 0.5), lit = 0.0; vec3 litC = vec3(0.0);
				vec2 q = vW.yz;
				if (kind == 1.0) {
					// sandstone panels; a tall slit window in about one cell in four
					vec2 cell = floor(q / vec2(4.5, 4.2)), f = fract(q / vec2(4.5, 4.2));
					float r = h21(cell);
					float win = step(0.74, r) * step(0.4, f.x) * step(f.x, 0.56) * step(0.15, f.y) * step(f.y, 0.82) * step(2.0, q.y);
					float joint = step(0.96, fract(q.y / 1.05)) + step(0.985, fract(q.x / 1.5));
					diffuseColor.rgb *= 1.0 - 0.08 * min(joint, 1.0);
					diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.16, 0.18, 0.2), win);
					lit = win; litC = vec3(1.0, 0.28, 0.72) * (0.6 + 0.5 * fract(r * 7.0));
				} else if (kind == 2.0) {
					float mul = step(0.93, fract(q.x / 1.6)) + step(0.94, fract(q.y / 3.5));
					diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.82, 0.84, 0.86), min(mul, 1.0) * 0.7);
					float r = h21(floor(q / vec2(4.8, 3.5)));
					lit = (1.0 - min(mul, 1.0)) * step(0.45, r); litC = vec3(1.0, 0.86, 0.62) * 0.4;
				} else if (kind == 3.0) {
					diffuseColor.rgb *= 0.55 + 0.45 * step(0.45, fract(q.y / 1.4));
				} else if (kind == 4.0) {
					// mown stripes, touchlines, goal lines, halfway line, centre circle, penalty boxes
					diffuseColor.rgb *= 0.92 + 0.08 * step(0.5, fract(q.x / 11.0));
					vec2 a = abs(q);
					float ln = 0.0, w = 0.12;
					ln += step(abs(a.y - 34.0), w) * step(a.x, 52.5) + step(abs(a.x - 52.5), w) * step(a.y, 34.0);
					ln += step(a.x, w) * step(a.y, 34.0) + step(abs(length(q) - 9.15), w);
					ln += step(abs(a.x - 36.0), w) * step(a.y, 20.16) * step(36.0, a.x + w) + step(abs(a.y - 20.16), w) * step(36.0, a.x) * step(a.x, 52.5);
					diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.92), min(ln, 1.0));
				} else if (kind == 5.0) {
					vec2 cell = floor(q / vec2(3.6, 3.6)), f = fract(q / vec2(3.6, 3.6));
					float win = step(0.28, f.x) * step(f.x, 0.72) * step(0.25, f.y) * step(f.y, 0.75) * step(1.5, q.y);
					diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.22, 0.24, 0.26), win);
					lit = win * step(0.55, h21(cell)); litC = vec3(1.0, 0.82, 0.55) * 0.5;
				} else if (kind == 6.0) {
					diffuseColor.rgb *= 0.9 + 0.1 * step(0.5, fract(q.x / 0.85));
				} else if (kind == 7.0) {
					// stone paving: 1.2 m slabs, a little tone from slab to slab, joints
					vec2 cell = floor(q / 1.2), f = fract(q / 1.2);
					diffuseColor.rgb *= 0.9 + 0.14 * h21(cell);
					diffuseColor.rgb *= 1.0 - 0.18 * (step(f.x, 0.03) + step(f.y, 0.03));
				}`)
			.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
				totalEmissiveRadiance += (vEm + litC * lit) * uNight;`)
	}
	return mat
}

// helpers on projected points
const sub = (a, b) => [a[0] - b[0], a[1] - b[1]], add = (a, b) => [a[0] + b[0], a[1] + b[1]]
const mul = (a, k) => [a[0] * k, a[1] * k], lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
const len = a => Math.hypot(a[0], a[1]), unit = a => mul(a, 1 / (len(a) || 1))
const open = R => (R.length > 1 && R[0][0] === R.at(-1)[0] && R[0][1] === R.at(-1)[1] ? R.slice(0, -1) : R)
// furthest crossing of the ray c + t d with a ring
function rayHit(P, c, d) {
	let best = 0
	for (let i = 0; i < P.length; i++) {
		const a = P[i], b = P[(i + 1) % P.length], e = sub(b, a), den = d[0] * e[1] - d[1] * e[0]
		if (Math.abs(den) < 1e-9) continue
		const w = sub(a, c), t = (w[0] * e[1] - w[1] * e[0]) / den, s = (w[0] * d[1] - w[1] * d[0]) / den
		if (s >= 0 && s <= 1 && t > best) best = t
	}
	return add(c, mul(d, best))
}
// principal axes of a ring: centre, unit major axis
function axes(P) {
	const c = P.reduce((a, p) => add(a, mul(p, 1 / P.length)), [0, 0])
	let sxx = 0, sxz = 0, szz = 0
	for (const [x, z] of P) { sxx += (x - c[0]) ** 2; sxz += (x - c[0]) * (z - c[1]); szz += (z - c[1]) ** 2 }
	const a = 0.5 * Math.atan2(2 * sxz, sxx - szz)
	return { c, u: [Math.cos(a), Math.sin(a)] }
}
const angDiff = (a, b) => { let d = a - b; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d }

// ---------- Tofiq Bahramov Republican Stadium ----------
// ground(x, z): the terrain; the model stands on the lowest ground under its outline (index.html), the
// pitch on the level pad build_terrain.mjs makes inside the stands, F m higher
export function bahramovStadium(spec, proj, uNight, ground = null) {
	const pr = R => open(R).map(([lon, lat]) => proj(lon, lat))
	const OUT = pr(spec.ring), IN = pr(spec.inner), STAND = pr(spec.stand), NORTH = pr(spec.north)
	const { c: C, u: U } = axes(IN), V = [-U[1], U[0]]
	const F = ground ? Math.max(0, ground(C[0], C[1]) - baseOf(ground, OUT)) : 0
	const m = new Mesher()
	const WHITE = 0xf1f1ee, UNDER = 0xd6d8d8, SEATS = 0xc4c7ca, STONE = 0xe0d3b4, CONC = 0xb4aea3
	// rays round the bowl: inner (track side) and outer (roof edge) point per angle
	const N = 240, RIB = 4
	const rays = []
	for (let i = 0; i < N; i++) {
		const a = (i / N) * Math.PI * 2, d = [Math.cos(a), Math.sin(a)]
		rays.push({ a, i: rayHit(IN, C, d), o: rayHit(OUT, C, d) })
	}
	const pt = (r, t) => lerp(r.i, r.o, t)
	// the ring roof stops at the north entrance block's wall
	const inQuad = p => { let s = false; for (let a = 0, b = NORTH.length - 1; a < NORTH.length; b = a++) { const [xa, za] = NORTH[a], [xb, zb] = NORTH[b]; if ((za > p[1]) !== (zb > p[1]) && p[0] < (xb - xa) * (p[1] - za) / (zb - za) + xa) s = !s } return s }
	for (const r of rays) { let t = 1; while (t > 0.3 && inQuad(pt(r, t))) t -= 0.01; r.roof = t }
	// the main stand's sector: between the bearings of its outer corners, a little wider (the ring roof
	// stops short of the straight roof)
	const bear = p => Math.atan2(p[1] - C[1], p[0] - C[0])
	const s0 = bear(STAND[3]), s1 = bear(STAND[2]), sMid = s0 + angDiff(s1, s0) / 2, sHalf = Math.abs(angDiff(s1, s0)) / 2 + 0.04
	const inMain = a => Math.abs(angDiff(a, sMid)) < sHalf

	// track and pitch
	m.cap([C, ...IN, IN[0]], F + 0.3, 0xa9533c)
	const at = (l, w, y) => [C[0] + U[0] * l + V[0] * w, y, C[1] + U[1] * l + V[1] * w]
	// the grass inside the track: straights 84.4 m, bends r 36.5 m
	const inf = []
	for (let k = 0; k <= 24; k++) { const t = -Math.PI / 2 + Math.PI * k / 24; inf.push([42.2 + 36.5 * Math.cos(t), 36.5 * Math.sin(t)]) }
	for (let k = 0; k <= 24; k++) { const t = Math.PI / 2 + Math.PI * k / 24; inf.push([-42.2 + 36.5 * Math.cos(t), 36.5 * Math.sin(t)]) }
	for (let k = 0; k < inf.length; k++) {
		const a = inf[k], b = inf[(k + 1) % inf.length], A = at(...a, 0), B = at(...b, 0)
		m.tri(at(0, 0, F + 0.38), [B[0], F + 0.38, B[2]], [A[0], F + 0.38, A[2]], 0x3f7f3a, { k: 4, face: 1, uv: [[0, 0], [b[0], b[1]], [a[0], a[1]]] })
	}

	// stands: rows stepping up from the track to the back of the bowl
	const ROWS = 16, T_BACK = 0.8, Y0 = F + 1.2, Y_BACK = Math.max(15.5, F + 12)
	for (let k = 0; k < N; k++) {
		const r0 = rays[k], r1 = rays[(k + 1) % N]
		for (let s = 0; s < ROWS; s++) {
			const t0 = T_BACK * s / ROWS, t1 = T_BACK * (s + 1) / ROWS
			const y0 = Y0 + (Y_BACK - Y0) * s / ROWS, y1 = Y0 + (Y_BACK - Y0) * (s + 1) / ROWS
			const a0 = pt(r0, t0), b0 = pt(r1, t0), a1 = pt(r0, t1), b1 = pt(r1, t1)
			const tone = (s % 4 === 3) ? 0xa9adb1 : SEATS // a darker aisle band every few rows
			m.quad([a0[0], y0, a0[1]], [b0[0], y0, b0[1]], [b0[0], y1, b0[1]], [a0[0], y1, a0[1]], 0x9d9a94) // riser
			m.quad([a0[0], y1, a0[1]], [b0[0], y1, b0[1]], [b1[0], y1, b1[1]], [a1[0], y1, a1[1]], tone, { k: 6, face: 1, uv: [[0, 0], [0, 0], [0.85, 0], [0.85, 0]] })
		}
		// front wall down to the track, back wall down to the concourse, outer colonnade wall
		const f0 = pt(r0, 0), f1 = pt(r1, 0), b0 = pt(r0, T_BACK), b1 = pt(r1, T_BACK), o0 = pt(r0, 0.97), o1 = pt(r1, 0.97)
		m.quad([f0[0], 0, f0[1]], [f1[0], 0, f1[1]], [f1[0], Y0, f1[1]], [f0[0], Y0, f0[1]], 0xe9e6df)
		m.quad([b0[0], 0, b0[1]], [b1[0], 0, b1[1]], [b1[0], Y_BACK + 1.1, b1[1]], [b0[0], Y_BACK + 1.1, b0[1]], CONC)
		m.quad([o0[0], 0, o0[1]], [o1[0], 0, o1[1]], [o1[0], 6, o1[1]], [o0[0], 6, o0[1]], STONE, { k: 5, uv: [[k * 6, 0], [k * 6 + 6, 0], [k * 6 + 6, 6], [k * 6, 6]] })
		m.quad([b0[0], 6, b0[1]], [b1[0], 6, b1[1]], [o1[0], 6, o1[1]], [o0[0], 6, o0[1]], CONC, { face: 1 }) // concourse deck
	}

	// the ring roof: membrane panels between radial ribs, rising inward; scalloped outer edge
	const YI = 27, YO = 17, T_IN = -0.04
	const roofY = t => YO + (YI - YO) * (1 - Math.max(t, 0) ** 2)
	// between two ribs the outer edge bows in a little
	const scallop = k => 1 - 0.025 * Math.sin(Math.PI * (k % RIB) / RIB)
	const TS = [T_IN, 0.2, 0.4, 0.6, 0.8, 1]
	for (let k = 0; k < N; k++) {
		const r0 = rays[k], r1 = rays[(k + 1) % N]
		if (inMain(r0.a) || inMain(r1.a)) continue
		const panel = Math.floor(k / RIB) % 2 ? 0xe9eae8 : WHITE
		for (let j = 0; j + 1 < TS.length; j++) {
			const ta = TS[j], tb = TS[j + 1]
			const ea = tb === 1 ? scallop(k) : 1, eb = tb === 1 ? scallop(k + 1) : 1
			const ra = Math.min(ta, r0.roof), rb = Math.min(ta, r1.roof) // inner edge of this band, clipped
			const a0 = pt(r0, ra), b0 = pt(r1, rb), a1 = lerp(C, pt(r0, Math.min(tb, r0.roof)), ea), b1 = lerp(C, pt(r1, Math.min(tb, r1.roof)), eb)
			const ya = roofY(ta), yb = roofY(tb)
			m.quad([a0[0], ya, a0[1]], [a1[0], yb, a1[1]], [b1[0], yb, b1[1]], [b0[0], ya, b0[1]], panel, { face: 1 })
			const da = ta < 0.5 ? 3.2 : 1.6, db = tb < 0.5 ? 3.2 : 1.6 // the truss is deepest towards the inner edge
			m.quad([a0[0], ya - da, a0[1]], [b0[0], ya - da, b0[1]], [b1[0], yb - db, b1[1]], [a1[0], yb - db, a1[1]], UNDER, { face: -1 })
		}
		// fascias: inner edge (a row of floodlights in it, faint at night), outer edge
		const fi0 = pt(r0, T_IN), fi1 = pt(r1, T_IN), fo0 = lerp(C, pt(r0, r0.roof), scallop(k)), fo1 = lerp(C, pt(r1, r1.roof), scallop(k + 1))
		m.quad([fi0[0], YI - 3.2, fi0[1]], [fi1[0], YI - 3.2, fi1[1]], [fi1[0], YI, fi1[1]], [fi0[0], YI, fi0[1]], 0xdfe1e1, { em: [0.25, 0.25, 0.22] })
		m.quad([fo0[0], YO - 1.6, fo0[1]], [fo1[0], YO - 1.6, fo1[1]], [fo1[0], YO, fo1[1]], [fo0[0], YO, fo0[1]], WHITE)
		// V-columns behind the stands, every third rib
		if (k % (RIB * 3) === 0) {
			const foot = pt(r0, 0.86), l = pt(rays[(k + N - 1) % N], 0.6), r = pt(rays[(k + 1) % N], 0.6)
			m.strut([foot[0], 0, foot[1]], [l[0], roofY(0.6) - 2.4, l[1]], 0.35, 0xe6e6e4)
			m.strut([foot[0], 0, foot[1]], [r[0], roofY(0.6) - 2.4, r[1]], 0.35, 0xe6e6e4)
		}
	}

	// main stand: its own straight roof (inner edge 30 m, sloping to 27 m at the back), a block of
	// boxes and offices behind the seats, four masts at the back
	const [A, B, Cc, D] = STAND
	const lift = (p, y) => [p[0], y, p[1]]
	m.quad(lift(A, 30), lift(B, 30), lift(Cc, 27), lift(D, 27), WHITE, { face: 1 })
	m.quad(lift(A, 28.2), lift(D, 25.6), lift(Cc, 25.6), lift(B, 28.2), UNDER, { face: -1 })
	m.wall([A, B], 28.2, 30, 0xdfe1e1, { em: [0.3, 0.3, 0.27] })
	m.wall([D, Cc, B], 25.6, 30, WHITE)
	m.wall([A, D], 25.6, 30, WHITE)
	const back = (p, q, t) => lerp(p, q, t)
	const blk = [back(D, A, 0.0), back(Cc, B, 0.0), back(Cc, B, 0.45), back(D, A, 0.45)]
	m.prism(blk, 0, 19, 0xd9d0bf, { k: 5 }, 0x8d9195)
	m.wall([back(D, A, 0.45), back(Cc, B, 0.45)], 13, 18, 0x33414c, { k: 2 }) // glazed boxes facing the pitch
	for (const t of [0.04, 0.35, 0.65, 0.96]) {
		const p = back(lerp(D, Cc, t), lerp(A, B, t), 0.1)
		m.strut([p[0], 0, p[1]], [p[0], 26, p[1]], 0.5, 0xe6e6e4)
	}

	// the clock tower (1951): square stone shaft, clock stage, lantern and spire
	const T = proj(...spec.tower), tu = unit(sub(B, A)), tv = [-tu[1], tu[0]]
	const sq = (c, h) => [add(c, add(mul(tu, -h), mul(tv, -h))), add(c, add(mul(tu, h), mul(tv, -h))), add(c, add(mul(tu, h), mul(tv, h))), add(c, add(mul(tu, -h), mul(tv, h)))]
	m.prism(sq(T, 4.5), 0, 31, STONE, { k: 5 })
	m.prism(sq(T, 5), 31, 32, 0xcfc2a2)
	m.prism(sq(T, 4.3), 32, 38.5, STONE)
	for (const [n, s] of [[tv, 1], [tv, -1], [tu, 1], [tu, -1]]) { // clock faces, softly lit at night
		const c = add(T, mul(n, 4.35 * s)), e = mul([-n[1], n[0]], 2)
		m.quad([c[0] - e[0], 33.3, c[1] - e[1]], [c[0] + e[0], 33.3, c[1] + e[1]], [c[0] + e[0], 37.3, c[1] + e[1]], [c[0] - e[0], 37.3, c[1] - e[1]], 0xf4efe0, { em: [0.5, 0.45, 0.32] })
	}
	m.prism(sq(T, 3.2), 38.5, 43, STONE)
	const top = sq(T, 3.2)
	for (let i = 0; i < 4; i++) m.tri(lift(top[i], 43), lift(top[(i + 1) % 4], 43), lift(T, 51), 0xb9a36e, { face: 1 })
	m.strut([T[0], 51, T[1]], [T[0], 55, T[1]], 0.12, 0xc9a04e)

	// north block: stone, three storeys of windows, hipped roof round a courtyard
	const NB = NORTH, nc = NB.reduce((a, p) => add(a, mul(p, 0.25)), [0, 0])
	m.prism(NB, 0, 14, STONE, { k: 5 }, 0x9aa0a4)
	const inset = (P, k) => P.map(p => lerp(p, nc, k))
	const ridge = inset(NB, 0.25), court = inset(NB, 0.5)
	for (let i = 0; i < 4; i++) {
		const a = NB[i], b = NB[(i + 1) % 4], ra = ridge[i], rb = ridge[(i + 1) % 4], ca = court[i], cb = court[(i + 1) % 4]
		m.quad(lift(a, 14), lift(b, 14), lift(rb, 18), lift(ra, 18), 0x9aa0a4, { face: 1 })
		m.quad(lift(ra, 18), lift(rb, 18), lift(cb, 15.5), lift(ca, 15.5), 0x8a9094, { face: 1 })
	}
	m.wall(court, 0.5, 15.5, 0xcfc2a2, { k: 5 }, true)
	m.cap(court, 0.5, 0x4f7a43)

	return m.mesh(material(uNight))
}

// ---------- Ganjlik Mall ----------
export function ganjlikMall(spec, proj, uNight) {
	const P = open(spec.ring).map(([lon, lat]) => proj(lon, lat))
	const H = spec.h, m = new Mesher()
	const SAND = 0xcbb08a, GLASS = 0x3b4b57, WHITE = 0xf2f2f0, PINK = [0.9, 0.25, 0.65]
	// body: sandstone with scattered square windows
	m.wall(P, 0, H, SAND, { k: 1 }, true)
	m.wall(P, H, H + 1.2, 0xd8c3a0, {}, true) // parapet
	// flat roof: fan from the centroid (the outline is star-shaped round it)
	const c = P.reduce((a, p) => add(a, mul(p, 1 / P.length)), [0, 0])
	for (let i = 0; i < P.length; i++) {
		const a = P[i], b = P[(i + 1) % P.length]
		m.tri([c[0], H, c[1]], [a[0], H, a[1]], [b[0], H, b[1]], 0xb3b0a8, { face: 1 })
	}
	// the avenue front: from vertex f0 to f1; n points into the building
	const F0 = P[spec.front[0]], F1 = P[spec.front[1]], u = unit(sub(F1, F0)), L = len(sub(F1, F0))
	let n = [-u[1], u[0]]
	if ((c[0] - F0[0]) * n[0] + (c[1] - F0[1]) * n[1] < 0) n = mul(n, -1)
	const at = (s, d, y) => { const p = add(F0, add(mul(u, s), mul(n, d))); return [p[0], y, p[1]] }
	const rect = (s0, s1, d0, d1) => [[s0, d0], [s1, d0], [s1, d1], [s0, d1]].map(([s, d]) => add(F0, add(mul(u, s), mul(n, d))))
	// glazed top floor set back behind a terrace along the front
	const TF = H + 6
	m.prism(rect(14, L - 14, 15, 52), H, TF, GLASS, { k: 2 }, 0xa9a7a1)
	// atrium skylight and solar panels on the roof
	m.prism(rect(30, L - 40, 58, 70), H, H + 1.5, 0x7d97aa, { k: 2 })
	m.prism(rect(45, L - 55, 74, 88), H, H + 0.6, 0x2e3d55)
	// wing canopy over the terrace: louvred, sloping up to the front, overhanging the ends
	const YF = 31, YB = 28.5, s0 = -7, s1 = L + 7, d0 = -4, d1 = 22
	m.quad(at(s0, d0, YF), at(s1, d0, YF), at(s1, d1, YB), at(s0, d1, YB), 0xe3e4e4, { k: 3, face: 1, uv: [[0, 0], [0, 0], [0, 26], [0, 26]] })
	m.quad(at(s0, d0, YF - 1.3), at(s0, d1, YB - 1.3), at(s1, d1, YB - 1.3), at(s1, d0, YF - 1.3), 0xd9dbdc, { k: 3, face: -1, uv: [[0, 0], [0, 26], [0, 26], [0, 0]] })
	// its white frame, LED-lit at night
	const edge = (a, b, ya, yb) => m.quad([a[0], ya - 1.3, a[2]], [b[0], yb - 1.3, b[2]], [b[0], yb + 0.2, b[2]], [a[0], ya + 0.2, a[2]], WHITE, { em: PINK })
	edge(at(s0, d0, YF), at(s1, d0, YF), YF, YF); edge(at(s1, d0, YF), at(s1, d1, YB), YF, YB)
	edge(at(s0, d1, YB), at(s1, d1, YB), YB, YB); edge(at(s0, d0, YF), at(s0, d1, YB), YF, YB)
	// slender round columns along the front, pairs at the ends
	for (let s = 0; s <= L + 0.1; s += L / 6) {
		const p = at(s, -2.5, 0)
		m.strut(p, [p[0], YF - 1.3, p[2]], 0.6, 0xeeeeec)
	}
	for (const s of [-3.5, L + 3.5]) { const p = at(s, -1, 0); m.strut(p, [p[0], YF - 1.3, p[2]], 0.6, 0xeeeeec) }
	// glass curtain wall at the front corners (entrances) and a lit band across the terrace
	for (const s of [6, L - 22]) {
		const a = at(s, 0.3, 0), b = at(s + 16, 0.3, 0)
		m.quad([a[0], 0, a[2]], [b[0], 0, b[2]], [b[0], 12, b[2]], [a[0], 12, a[2]], GLASS, { k: 2, uv: [[0, 0], [16, 0], [16, 12], [0, 12]] })
		// entrance canopy
		m.prism(rect(s - 1, s + 17, -6, 0.3), 8.5, 9.5, WHITE)
	}
	m.wall([at(0, 0.2, 0), at(L, 0.2, 0)].map(p => [p[0], p[2]]), H - 0.8, H, WHITE, { em: [0.6, 0.18, 0.45] })
	return m.mesh(material(uNight))
}
