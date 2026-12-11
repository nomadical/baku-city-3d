// Streets from OSM: asphalt carriageways with lane markings, kerbed sidewalks, zebra crossings at the
// mapped crossing nodes, service lanes, footpaths and paved pedestrian squares. Markings are drawn in the
// shader from per-vertex street coordinates (distance along, offset across), so no textures are needed.
// Each street vertex also carries its clearance from the nearest junction (markings stop inside junctions)
// and its signed distance to the nearest crossing; extra vertices sit wherever those functions kink, so
// linear interpolation between vertices is exact.
import * as THREE from 'three'
import earcut from 'https://esm.sh/earcut@2.2.4'
import { NOISE } from './surfaceDetail.mjs?v=13'
import { forkGores } from './gores.mjs?v=1'

const LANE_W = 3.4
const LANES_TWO_WAY = [6, 4, 4, 2], LANES_ONE_WAY = [3, 2, 2, 1]
const SIDEWALK_W = [4, 4.5, 3.5, 2.5]
// carriageway heights by rank: wider streets lie on top where they cross (log depth keeps cm apart)
const ROAD_Y = [0.3, 0.28, 0.26, 0.24], GORE_Y = 0.22, MINOR_Y = 0.21, WALK_Y = 0.18, PATH_Y = 0.16, PLAZA_Y = 0.14
const JUNCTION_PAD = 1.5, CLR_MAX = 2, DC_MAX = 5

export const key = ([lon, lat]) => lon + ',' + lat
// half width of a carriageway (m)
export const hwOf = r => r.n ? 2.6 : (r.l || (r.o ? LANES_ONE_WAY : LANES_TWO_WAY)[r.k]) * LANE_W / 2

// faces up (CCW seen from above) so the front face catches the sun; see groundLayers.faceUp
function faceUp(pos, idx) {
	for (let t = 0; t < idx.length; t += 3) {
		const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3
		const cy = (pos[c] - pos[a]) * (pos[b + 2] - pos[a + 2]) - (pos[b] - pos[a]) * (pos[c + 2] - pos[a + 2])
		if (cy < 0) { const tmp = idx[t + 1]; idx[t + 1] = idx[t + 2]; idx[t + 2] = tmp }
	}
	return idx
}

// points and unit tangents along a projected polyline at the given (sorted) distances;
// at original vertices the tangent is the mitred average of the two segments
function sampleLine(P, cum, us) {
	const out = []
	let i = 0
	for (const u of us) {
		while (i < P.length - 2 && cum[i + 1] <= u) i++
		const a = P[i], b = P[i + 1], L = cum[i + 1] - cum[i] || 1
		const t = Math.min(Math.max((u - cum[i]) / L, 0), 1)
		let dx = (b[0] - a[0]) / L, dz = (b[1] - a[1]) / L, miter = 1
		const atVertex = Math.abs(u - cum[i]) < 1e-6 ? i : Math.abs(u - cum[i + 1]) < 1e-6 ? i + 1 : -1
		if (atVertex > 0 && atVertex < P.length - 1) {
			const p = P[atVertex - 1], q = P[atVertex], r = P[atVertex + 1]
			let ax = q[0] - p[0], az = q[1] - p[1]; const la = Math.hypot(ax, az) || 1; ax /= la; az /= la
			let bx = r[0] - q[0], bz = r[1] - q[1]; const lb = Math.hypot(bx, bz) || 1; bx /= lb; bz /= lb
			dx = ax + bx; dz = az + bz; const l = Math.hypot(dx, dz)
			if (l < 1e-3) { dx = ax; dz = az } else { dx /= l; dz /= l; miter = 1 / Math.max(dx * ax + dz * az, 0.5) }
		}
		out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, dx, dz, miter])
	}
	return out
}

function cumulative(P) {
	const cum = [0]
	for (let i = 1; i < P.length; i++) cum.push(cum[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]))
	return cum
}

// sorted, de-duplicated sample distances: the original vertices plus every kink of the marking functions
function samplePoints(cum, specials) {
	const total = cum[cum.length - 1], us = [...cum]
	for (const list of specials) {
		list.sort((a, b) => a.u - b.u)
		list.forEach((s, j) => {
			for (const d of s.kinks) us.push(s.u + d, s.u - d)
			us.push(s.u)
			if (j) us.push((s.u + list[j - 1].u) / 2)
		})
	}
	us.sort((a, b) => a - b)
	const out = []
	for (const u of us) if (u >= 0 && u <= total && (!out.length || u - out[out.length - 1] > 0.05)) out.push(u)
	if (out[out.length - 1] < total - 1e-6) out.push(total)
	return out
}

class Ribbons {
	constructor(attrs) { this.pos = []; this.idx = []; this.attrs = Object.fromEntries(attrs.map(([n, s]) => [n, { s, a: [] }])) }
	// one strip: rows of vertices across (offsets) at each sample; vals(i, j) gives attribute values
	strip(samples, offsets, y, vals) {
		const base = this.pos.length / 3, n = offsets.length
		samples.forEach(([x, z, dx, dz, miter], i) => {
			const yy = typeof y === 'number' ? y : y[i] // per-sample heights: bridges and their ramps
			for (let j = 0; j < n; j++) {
				const o = offsets[j] * miter
				this.pos.push(x - dz * o, yy, z + dx * o) // offset > 0 = right of travel
				const v = vals(i, j)
				for (const [name, at] of Object.entries(this.attrs)) at.a.push(...v[name])
			}
			if (i) for (let j = 0; j < n - 1; j++) {
				const a = base + (i - 1) * n + j, b = a + n
				this.idx.push(a, b, a + 1, a + 1, b, b + 1)
			}
		})
	}
	poly(P, holes, y, vals) {
		const base = this.pos.length / 3, flat = [], holeIdx = []
		for (const p of P) flat.push(p[0], p[1])
		for (const h of holes) { holeIdx.push(flat.length / 2); for (const p of h) flat.push(p[0], p[1]) }
		const tris = earcut(flat, holeIdx.length ? holeIdx : null)
		for (let i = 0; i < flat.length; i += 2) {
			this.pos.push(flat[i], y, flat[i + 1])
			const v = vals(flat[i], flat[i + 1])
			for (const [name, at] of Object.entries(this.attrs)) at.a.push(...v[name])
		}
		for (const t of tris) this.idx.push(base + t)
	}
	geometry() {
		const g = new THREE.BufferGeometry()
		g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3))
		g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(this.pos.length).map((_, i) => i % 3 === 1 ? 1 : 0), 3))
		for (const [name, at] of Object.entries(this.attrs)) g.setAttribute(name, new THREE.Float32BufferAttribute(at.a, at.s))
		g.setIndex(faceUp(this.pos, this.idx))
		return g
	}
}

const ASPHALT_GLSL = `
	float u = vRd.x, s = vRd.y, hw = vRd.z, clr = vRd.w;
	float dc = vRx.x, L = vRx.y, ow = vRx.z, mode = vRx.w;
	float dist = length(vViewPosition);
	// asphalt: grain, patched repairs, darker worn wheel tracks
	float grain = sdNoise(sdW.xz / 1.5), patchy = smoothstep(0.55, 0.7, sdNoise(sdW.xz / 18.0 + 3.1));
	float near = 1.0 - clamp(dist / 2500.0, 0.0, 1.0);
	float lw = 2.0 * hw / max(L, 1.0);
	float inLane = abs(fract((s + hw) / lw) - 0.5) * 2.0; // 0 mid-lane, 1 at lane lines
	float tracks = mode > -0.5 ? smoothstep(0.25, 0.45, inLane) * (1.0 - smoothstep(0.55, 0.75, inLane)) : 0.0;
	diffuseColor.rgb *= mix(1.0, mix(0.88, 1.1, grain) * mix(1.0, 0.84, patchy) * (1.0 - 0.07 * tracks), near);
	// markings, antialiased across by the screen-space width of a metre
	float aa = max(fwidth(s), 0.02);
	#define LINE(x, c, w) (1.0 - smoothstep(w * 0.5 - aa, w * 0.5 + aa, abs((x) - (c))))
	float m = 0.0, open = step(0.0, clr);
	if (mode > 0.5) {
		float centreI = ow > 0.5 ? -1.0 : floor(L * 0.5);
		for (int i = 1; i < 10; i++) {
			float fi = float(i);
			if (fi >= L) break;
			float c = -hw + fi * lw;
			if (fi == centreI) {
				if (mode > 2.5) m = max(m, max(LINE(s, c - 0.16, 0.12), LINE(s, c + 0.16, 0.12)));
				else if (mode > 1.5) m = max(m, LINE(s, c, 0.15));
				else m = max(m, LINE(s, c, 0.12) * step(fract(u / 6.0), 0.5));
			} else if (mode > 1.5 || ow > 0.5) {
				m = max(m, LINE(s, c, 0.12) * step(fract(u / 12.0), 0.25)); // lane lines: 3 m dash, 9 m gap
			}
		}
		if (mode > 1.5) m = max(m, max(LINE(s, -hw + 0.35, 0.15), LINE(s, hw - 0.35, 0.15))); // edge lines
		m *= open;
		// stop lines before a crossing, on the inbound half (traffic keeps right)
		if (mode > 1.5) {
			float before = 1.0 - smoothstep(0.2, 0.2 + aa, abs(dc + 3.0));
			float after = 1.0 - smoothstep(0.2, 0.2 + aa, abs(dc - 3.0));
			m = max(m, ow > 0.5 ? before : before * step(0.0, s) + after * step(s, 0.0));
		}
	}
	// zebra crossing: 4 m deep, 0.6 m stripes along the street
	if (abs(dc) < 2.0 && mode > -0.5) m = max(m, step(fract((s + hw) / 1.2), 0.5) * step(abs(s), hw - 0.3));
	m *= (1.0 - smoothstep(350.0, 1100.0, dist)) * mix(0.55, 0.95, sdNoise(sdW.xz / 3.0 + 9.1));
	diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.78, 0.78, 0.74), m);
`

const PAVE_GLSL = `
	float u = vPv.x, a = vPv.y, kind = vPv.z;
	float dist = length(vViewPosition), near = 1.0 - smoothstep(150.0, 700.0, dist);
	vec2 t = kind > 1.5 ? sdW.xz / 0.9 : vec2(u / 0.6, a / 0.6); // squares: larger slabs on a world grid
	vec2 f = abs(fract(t) - 0.5);
	float joint = smoothstep(0.43, 0.5, max(f.x, f.y));
	float slab = sdNoise(floor(t) * 0.37);
	diffuseColor.rgb *= mix(1.0, (0.92 + 0.14 * slab) * (1.0 - 0.18 * joint), near);
	diffuseColor.rgb *= mix(0.86, 1.06, sdFbm(sdW.xz / 40.0)); // grime
	// granite kerb along the carriageway edge
	if (kind < 0.5 && a < 0.3) diffuseColor.rgb = vec3(0.56, 0.55, 0.52) * (0.9 + 0.1 * sdNoise(sdW.xz));
`

function patch(mat, attrs, body, key) {
	mat.onBeforeCompile = (sh) => {
		const decl = attrs.map(([n, t]) => `varying ${t} v${n.slice(1)};`).join('\n')
		sh.vertexShader = sh.vertexShader
			.replace('#include <common>', '#include <common>\nvarying vec3 sdW;\n' + attrs.map(([n, t]) => `attribute ${t} ${n};`).join('\n') + '\n' + decl)
			.replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nsdW = (modelMatrix * vec4(transformed, 1.0)).xyz;\n' + attrs.map(([n]) => `v${n.slice(1)} = ${n};`).join('\n'))
		sh.fragmentShader = sh.fragmentShader
			.replace('#include <common>', '#include <common>\nvarying vec3 sdW;\n' + decl + '\n' + NOISE)
			.replace('#include <color_fragment>', '#include <color_fragment>\n{' + body + '}')
	}
	mat.customProgramCacheKey = () => key
}

// elev: optional buildElevation() result; bridges and their ramps follow its height profiles
// far: the version for tiles over a kilometre away, where the markings have faded out: samples only at
// the polyline's own vertices (and a bridge's height samples), no kinks for junctions and crossings, and
// sidewalks without the separate kerb strip (its colour comes from the interpolated distance anyway).
// mats: share the near version's materials ({ asphaltMat, paveMat }).
export function buildStreets(doc, proj, elev = null, { far = false, mats = null } = {}) {
	const roads = doc.roads.filter(r => r.p.length > 1)
	// junctions: nodes with three or more street arms (an end node is one arm, an inner node two)
	const arms = new Map(), jhw = new Map()
	for (const r of roads) {
		const hw = hwOf(r)
		r.p.forEach((c, i) => {
			const k = key(c), a = i === 0 || i === r.p.length - 1 ? 1 : 2
			arms.set(k, (arms.get(k) || 0) + a)
			jhw.set(k, Math.max(jhw.get(k) || 0, hw))
		})
	}
	const crossings = new Set((doc.crossings || []).map(key))

	const asphalt = new Ribbons([['aRd', 4], ['aRx', 4]])
	const pave = new Ribbons([['aPv', 3]])
	for (const r of roads) {
		const P = r.p.map(([lon, lat]) => proj(lon, lat)), cum = cumulative(P)
		const L = r.l || (r.o ? LANES_ONE_WAY : LANES_TWO_WAY)[r.k]
		const hw = hwOf(r)
		const junctions = [], cross = []
		r.p.forEach((c, i) => {
			const k = key(c)
			if (arms.get(k) >= 3) { const pad = jhw.get(k) + JUNCTION_PAD; junctions.push({ u: cum[i], pad, kinks: [pad, pad + CLR_MAX] }) }
			if (crossings.has(k)) cross.push({ u: cum[i], kinks: [DC_MAX, 2, 2.8, 3.2] })
		})
		const E = elev?.of(r)
		const lifts = E ? E.us.map(u => ({ u, kinks: [] })) : []
		const us = samplePoints(cum, far ? [lifts] : [junctions, cross, lifts])
		const S = sampleLine(P, cum, us)
		const clr = us.map(u => { let c = CLR_MAX; for (const j of junctions) c = Math.min(c, Math.abs(u - j.u) - j.pad); return c })
		const dc = us.map(u => { let best = DC_MAX; for (const c of cross) { const d = u - c.u; if (Math.abs(d) < Math.abs(best)) best = d } return Math.max(-DC_MAX, Math.min(DC_MAX, best)) })
		const mode = r.n ? 0 : r.k <= 1 ? (r.o ? 2 : 3) : r.k === 2 ? 2 : (L >= 2 && r.l ? 1 : 0)
		const lift = E ? us.map(u => E.h(u)) : null, ys = y => lift ? lift.map(h => y + h) : y
		asphalt.strip(S, [-hw, hw], ys(ROAD_Y[r.k]), (i, j) => ({ aRd: [us[i], j ? hw : -hw, hw, clr[i]], aRx: [dc[i], L, r.o ? 1 : 0, mode] }))
		if (r.n || r.m) continue
		const sw = SIDEWALK_W[r.k]
		for (const side of [-1, 1]) {
			const as = far ? [0, sw] : [0, 0.3, sw], offs = as.map(a => (hw + a) * side)
			pave.strip(S, offs, ys(WALK_Y), (i, j) => ({ aPv: [us[i], as[j], 0] }))
		}
	}
	// asphalt between carriageways that split or merge at a shallow angle (gores.mjs); not on ramps
	for (const g of forkGores(roads.filter(r => !elev?.of(r)), proj, hwOf))
		asphalt.poly(g, [], GORE_Y, () => ({ aRd: [0, 0, 3, -1], aRx: [DC_MAX, 1, 0, -1] }))
	for (const m of doc.minor || []) {
		if (m.p.length < 2) continue
		const P = m.p.map(([lon, lat]) => proj(lon, lat)), cum = cumulative(P)
		const S = sampleLine(P, cum, cum)
		asphalt.strip(S, [-2.2, 2.2], MINOR_Y, (i, j) => ({ aRd: [cum[i], j ? 2.2 : -2.2, 2.2, -1], aRx: [DC_MAX, 1, 0, -1] }))
	}
	for (const p of doc.paths || []) {
		if (p.p.length < 2) continue
		const P = p.p.map(([lon, lat]) => proj(lon, lat)), cum = cumulative(P), w = p.s ? 1.6 : 1.2
		const E = elev?.ofPath(p)
		const us = E ? samplePoints(cum, [E.us.map(u => ({ u, kinks: [] }))]) : cum
		pave.strip(sampleLine(P, cum, us), [-w, w], E ? us.map(u => PATH_Y + E.h(u)) : PATH_Y, (i, j) => ({ aPv: [us[i], j * 2 * w, 1] }))
	}
	for (const pl of doc.plazas || []) {
		const P = pl.r.slice(0, -1).map(([lon, lat]) => proj(lon, lat))
		if (P.length < 3) continue
		pave.poly(P, (pl.i || []).map(h => h.slice(0, -1).map(([lon, lat]) => proj(lon, lat))), pl.y ?? PLAZA_Y, () => ({ aPv: [0, 1, 2] })) // y: parks paved under their lawns
	}

	let asphaltMat, paveMat
	if (mats) ({ asphaltMat, paveMat } = mats)
	else {
		asphaltMat = new THREE.MeshStandardMaterial({ color: 0x2c2e32, roughness: 0.93, envMapIntensity: 0.3 })
		patch(asphaltMat, [['aRd', 'vec4'], ['aRx', 'vec4']], ASPHALT_GLSL, 'streets-asphalt')
		paveMat = new THREE.MeshStandardMaterial({ color: 0x8f8a80, roughness: 0.9, envMapIntensity: 0.3 })
		patch(paveMat, [['aPv', 'vec3']], PAVE_GLSL, 'streets-pave')
	}
	const group = new THREE.Group()
	for (const [rib, mat] of [[asphalt, asphaltMat], [pave, paveMat]]) {
		const mesh = new THREE.Mesh(rib.geometry(), mat)
		mesh.receiveShadow = true
		group.add(mesh)
	}
	return { group, asphaltMat, paveMat }
}
