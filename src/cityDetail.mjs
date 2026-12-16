// City detail on top of the OSM extrusions: the Old City's fortress walls and towers, a dome and a
// minaret on each mapped mosque, the Carpet Museum's rolled-carpet vault, and boats in Baku Bay.
// Positions and outlines are OSM (data/city_detail.json); the forms are generic, hand-modelled.
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { buildSightDetail, sightBuildingKeys, sightKey } from './sightDetail.mjs?v=23'
import { orientedBox } from './footprint.mjs?v=1'

function pointInRing([x, y], ring) {
	let inside = false
	for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
		const [xi, yi] = ring[i], [xj, yj] = ring[j]
		if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
	}
	return inside
}
const centroid = P => P.reduce((a, p) => [a[0] + p[0] / P.length, a[1] + p[1] / P.length], [0, 0])
const openRing = r => (r.length > 1 && r[0][0] === r.at(-1)[0] && r[0][1] === r.at(-1)[1] ? r.slice(0, -1) : r)
function edgeDist(x, z, P) {
	let m = Infinity
	for (let i = 0; i < P.length; i++) {
		const [x1, z1] = P[i], [x2, z2] = P[(i + 1) % P.length]
		const dx = x2 - x1, dz = z2 - z1, L2 = dx * dx + dz * dz || 1
		const t = Math.max(0, Math.min(1, ((x - x1) * dx + (z - z1) * dz) / L2))
		m = Math.min(m, Math.hypot(x - x1 - dx * t, z - z1 - dz * t))
	}
	return m
}
// give a primitive a flat vertex colour so different parts merge into one mesh
function paint(g, hex) {
	const c = new THREE.Color(hex), n = g.attributes.position.count, a = new Float32Array(n * 3)
	for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3)
	g.setAttribute('color', new THREE.BufferAttribute(a, 3))
	return g
}
const place = (g, x, y, z, ry = 0) => { g.rotateY(ry); g.translate(x, y, z); return g }
// merge primitives into one geometry: drop uvs, make all non-indexed so mixed kinds combine
const merge = parts => mergeGeometries(parts.map(p => { p.deleteAttribute('uv'); return p.index ? p.toNonIndexed() : p }))

// ---------- Old City (İçərişəhər) fortress walls ----------
// Absheron limestone in large coursed blocks; same colours and grade as the Maiden Tower's stone
function stoneMaterial(uNight) {
	const mat = new THREE.MeshStandardMaterial({ color: 0xaa906d, roughness: 0.92, metalness: 0 })
	mat.onBeforeCompile = sh => {
		sh.uniforms.uNight = uNight
		sh.vertexShader = sh.vertexShader
			.replace('#include <common>', '#include <common>\nvarying vec3 vSP; varying vec3 vSN;')
			.replace('#include <begin_vertex>', '#include <begin_vertex>\nvSP = position; vSN = normal;')
		sh.fragmentShader = sh.fragmentShader
			.replace('#include <common>', `#include <common>
				uniform float uNight; varying vec3 vSP; varying vec3 vSN;
				float sHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }`)
			.replace('#include <color_fragment>', `#include <color_fragment>
				{
					// 0.5 m courses, staggered 1.1 m blocks, each block a slightly different tone
					float row = floor(vSP.y / 0.5);
					float u = (abs(vSN.x) > abs(vSN.z) ? vSP.z : vSP.x) / 1.1 + 0.5 * mod(row, 2.0);
					float joint = max(1.0 - smoothstep(0.0, 0.06, fract(vSP.y / 0.5)), 1.0 - smoothstep(0.0, 0.04, fract(u)));
					joint *= 1.0 - smoothstep(0.55, 0.9, abs(normalize(vSN).y));
					float tone = sHash(vec2(row, floor(u)));
					vec3 stone = mix(vec3(0.2270, 0.1384, 0.0612), vec3(0.4020, 0.2789, 0.1529), 1.0 - joint);
					stone *= 0.9 + 0.2 * tone;
					diffuseColor.rgb *= stone / vec3(0.4020, 0.2789, 0.1529) * vec3(0.47, 0.37, 0.26);
				}`)
			.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
				// floodlit at night, as the Old City walls are
				totalEmissiveRadiance += vec3(1.0, 0.72, 0.42) * diffuseColor.rgb * 0.5 * uNight;`)
	}
	return mat
}

// Layout shared by the renderer and walk-mode collision. The fortress is a 9 m curtain wall with
// half-round bastions every ~28 m projecting outward; where a street or footpath crosses it (OSM, see
// build_city_detail) there is a 5 m gate under a lintel between two piers. The Shirvanshahs' Palace
// enclosure is a plain 5.5 m wall with 3 m openings.
const WALL = { H: 9, T: 3.2, TR: 4.4, TH: 10.5, GW: 5, GH: 5.5, every: 28 }
// The Double Gates (Qoşa Qala Qapısı, 1877): two round towers ~28.6 m apart (their bumps in the OSM
// outline, aerial imagery), between them a taller crenellated portal pierced by two pointed arches
const PORTAL = { half: 14.3, R: 3.6, TH: 13, H: 11, AW: 4.6, AH: 7, AX: 3.6 }
function wallLayout(walls, gates, proj, sights) {
	const portals = (sights || []).filter(s => s.style === 'gate-towers').map(s => proj(...s.at))
	// a street gate at a portal is the portal's own passage
	const G = (gates || []).map(([lon, lat]) => proj(lon, lat)).filter(([x, z]) => !portals.some(([px, pz]) => Math.hypot(x - px, z - pz) < PORTAL.half + 2))
		.map(([x, z]) => [x, z, null]).concat(portals.map(([x, z]) => [x, z, 'portal']))
	const pieces = [], bastions = [], gatehouses = []
	for (const { k, p, c } of walls) {
		const fortress = k === 'fortress'
		const T = fortress ? WALL.T : 1.4, H = fortress ? WALL.H : 5.5
		const gw = kind => kind === 'portal' ? PORTAL.half * 2 : fortress ? WALL.GW : 3
		const P = p.map(([lon, lat]) => proj(lon, lat))
		const closed = p.length > 2 && p[0][0] === p.at(-1)[0] && p[0][1] === p.at(-1)[1]
		const C = c ? proj(...c) : centroid(closed ? P.slice(0, -1) : P)
		let since = WALL.every / 2
		for (let i = 0; i < P.length - 1; i++) {
			const [x0, z0] = P[i], [x1, z1] = P[i + 1]
			const L = Math.hypot(x1 - x0, z1 - z0)
			if (L < 0.5) continue
			const ux = (x1 - x0) / L, uz = (z1 - z0) / L
			let nx = -uz, nz = ux
			const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2
			if ((mx + nx - C[0]) ** 2 + (mz + nz - C[1]) ** 2 < (mx - C[0]) ** 2 + (mz - C[1]) ** 2) { nx = -nx; nz = -nz }
			const at = s => [x0 + ux * s, z0 + uz * s]
			// gates on this segment, as distances along it
			const gs = G.map(([gx, gz, kind]) => {
				const s = (gx - x0) * ux + (gz - z0) * uz, d = Math.abs((gx - x0) * uz - (gz - z0) * ux), W = gw(kind)
				if (s > -W / 2 && s < L + W / 2 && d < 4) return { s, kind, W, gx, gz }
				// a portal also swallows the short wiggles of the outline round its towers
				if (kind && Math.hypot((x0 + x1) / 2 - gx, (z0 + z1) / 2 - gz) < W / 2 + 1) return { s: L / 2, kind: 'swallow', W: 2 * L + 2 }
				return null
			}).filter(Boolean).sort((a, b) => a.s - b.s)
			let s0 = 0, ext0 = true
			const seg = (a, b, e0, e1) => {
				if (b - a < 0.3) return
				pieces.push({ a: at(a), b: at(b), ux, uz, nx, nz, T, H, fortress, e0, e1 })
			}
			for (const { s: g, kind, W, gx: px, gz: pz } of gs) {
				seg(s0, g - W / 2, ext0, false)
				const [gx, gz] = kind ? [px, pz] : at(Math.min(Math.max(g, 0), L))
				if (kind !== 'swallow' && !gatehouses.some(h => Math.hypot(h.x - gx, h.z - gz) < (kind ? W / 2 : 4)))
					gatehouses.push({ x: gx, z: gz, ux, uz, nx, nz, T, H, GW: W, fortress, kind })
				s0 = Math.max(s0, g + W / 2); ext0 = false
			}
			seg(s0, L, ext0, true)
			if (!fortress) continue
			// bastions, kept clear of gates
			let last = -since
			for (let s = last + WALL.every; s < L; s += WALL.every) {
				last = s
				if (gs.some(g => Math.abs(g.s - s) < g.W / 2 + WALL.TR + 1)) continue
				const [bx, bz] = at(s)
				bastions.push({ x: bx, z: bz, nx, nz })
			}
			since = L - last
		}
	}
	return { pieces, bastions, gatehouses }
}

// a pointed (two-centred) arch, as a THREE.Path opening at x = cx, w wide, h high
function pointedArch(path, cx, w, h) {
	const sp = h - w * 0.55
	path.moveTo(cx - w / 2, 0); path.lineTo(cx + w / 2, 0); path.lineTo(cx + w / 2, sp)
	path.quadraticCurveTo(cx + w / 2, h - w * 0.12, cx, h); path.quadraticCurveTo(cx - w / 2, h - w * 0.12, cx - w / 2, sp)
	path.lineTo(cx - w / 2, 0)
	return path
}
// a slab in the wall's plane (x along the wall, y up) with pointed arches cut through, d thick
function archedSlab(x0, x1, h, d, arches) {
	const shape = new THREE.Shape([new THREE.Vector2(x0, 0), new THREE.Vector2(x1, 0), new THREE.Vector2(x1, h), new THREE.Vector2(x0, h)])
	for (const [cx, w, ah] of arches) shape.holes.push(pointedArch(new THREE.Path(), cx, w, ah))
	return new THREE.ExtrudeGeometry(shape, { depth: d, bevelEnabled: false, curveSegments: 6 }).translate(0, 0, -d / 2)
}

// The wall stands on the ground as one piece per segment, bastion or gate: each gets the lowest ground
// under it as its base (aTBase, see rebase), not the per-vertex footprint bases the rest of the city
// detail takes, which tilted pieces that touch a house at one end.
function buildWalls(walls, gates, proj, uNight, sights) {
	const { pieces, bastions, gatehouses } = wallLayout(walls, gates, proj, sights)
	const parts = [], feet = []
	let tagged = 0
	const footing = pts => { // close a group: the parts added since the last call stand on pts
		for (; tagged < parts.length; tagged++) parts[tagged].userData.group = feet.length
		feet.push(pts)
	}
	const merlonsAlong = (x0, z0, x1, z1, y, ox, oz) => {
		const L = Math.hypot(x1 - x0, z1 - z0), n = Math.floor(L / 2.4), ang = -Math.atan2(z1 - z0, x1 - x0)
		for (let k = 0; k < n; k++) {
			const t = (k + 0.5) / n
			parts.push(place(new THREE.BoxGeometry(1.3, 1.4, 0.8), x0 + (x1 - x0) * t + ox, y + 0.7, z0 + (z1 - z0) * t + oz, ang))
		}
	}
	for (const w of pieces) {
		// extend into the corner at segment joints (not at gates) so corners close
		const a = [w.a[0] - (w.e0 ? w.ux * w.T / 4 : 0), w.a[1] - (w.e0 ? w.uz * w.T / 4 : 0)]
		const b = [w.b[0] + (w.e1 ? w.ux * w.T / 4 : 0), w.b[1] + (w.e1 ? w.uz * w.T / 4 : 0)]
		const L = Math.hypot(b[0] - a[0], b[1] - a[1]), ang = -Math.atan2(w.uz, w.ux)
		const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2
		const foot = []
		for (let k = 0, n = Math.max(1, Math.ceil(L / 3)); k <= n; k++) foot.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n])
		if (!w.fortress) {
			parts.push(place(new THREE.BoxGeometry(L, w.H, w.T), mx, w.H / 2, mz, ang))
			parts.push(place(new THREE.BoxGeometry(L + 0.3, 0.35, w.T + 0.4), mx, w.H + 0.15, mz, ang))
			footing(foot)
			continue
		}
		// the curtain reaches 1.5 m below its base, so it meets ground that rises along it
		parts.push(place(new THREE.BoxGeometry(L, w.H + 1.5, w.T), mx, (w.H - 1.5) / 2, mz, ang))
		merlonsAlong(a[0], a[1], b[0], b[1], w.H, w.nx * (w.T / 2 - 0.4), w.nz * (w.T / 2 - 0.4))
		footing(foot)
	}
	const { TR, TH } = WALL
	for (const { x, z, nx, nz } of bastions) {
		const phi = Math.atan2(nx, nz) // cylinder angle 0 points along +z, x = sin, z = cos
		parts.push(place(new THREE.CylinderGeometry(TR, TR * 1.12, TH, 14, 1, false, phi - Math.PI / 2, Math.PI), x, TH / 2, z))
		for (let k = 0; k < 7; k++) {
			const a = phi - Math.PI / 2 + ((k + 0.5) / 7) * Math.PI
			parts.push(place(new THREE.BoxGeometry(1.2, 1.3, 0.7), x + Math.sin(a) * (TR - 0.35), TH + 0.65, z + Math.cos(a) * (TR - 0.35), a))
		}
		footing([[x, z], [x + nx * TR, z + nz * TR]])
	}
	for (const g of gatehouses) {
		if (!g.fortress) continue
		if (g.kind === 'portal') { portal(g); continue }
		const ang = -Math.atan2(g.uz, g.ux), half = g.GW / 2
		// two piers standing proud of the wall, a lintel over the opening, battlements on top
		for (const sgn of [-1, 1]) {
			const px = g.x + g.ux * sgn * (half + 1.3), pz = g.z + g.uz * sgn * (half + 1.3)
			parts.push(place(new THREE.BoxGeometry(2.6, WALL.TH + 0.5, g.T + 1.6), px, (WALL.TH + 0.5) / 2, pz, ang))
		}
		const lh = g.H - WALL.GH
		parts.push(place(new THREE.BoxGeometry(g.GW + 0.2, lh, g.T), g.x, WALL.GH + lh / 2, g.z, ang))
		parts.push(place(new THREE.BoxGeometry(g.GW + 0.6, 0.5, g.T + 0.6), g.x, WALL.GH, g.z, ang)) // moulded impost band
		merlonsAlong(g.x - g.ux * half, g.z - g.uz * half, g.x + g.ux * half, g.z + g.uz * half, g.H, g.nx * (g.T / 2 - 0.4), g.nz * (g.T / 2 - 0.4))
		footing([[g.x - g.ux * (half + 2.6), g.z - g.uz * (half + 2.6)], [g.x, g.z], [g.x + g.ux * (half + 2.6), g.z + g.uz * (half + 2.6)]])
	}
	// the Double Gates: two round towers, between them a taller portal with two pointed arches, each
	// arch in a shallow frame on the outer face, a cornice and battlements over the whole
	function portal(g) {
		const { half, R, TH: PT, H: PH, AW, AH, AX } = PORTAL
		const ang = -Math.atan2(g.uz, g.ux), T = g.T + 0.8, x1 = half - R * 0.5
		const at = (u, n = 0) => [g.x + g.ux * u + g.nx * n, g.z + g.uz * u + g.nz * n]
		const arches = [[-AX, AW, AH], [AX, AW, AH]]
		parts.push(place(archedSlab(-x1, x1, PH, T, arches), g.x, 0, g.z, ang))
		for (const [cx] of arches) { // the frames, standing proud of the outer face
			const [fx, fz] = at(0, T / 2 + 0.2)
			parts.push(place(archedSlab(cx - AW / 2 - 0.8, cx + AW / 2 + 0.8, AH + 1.2, 0.4, [[cx, AW, AH]]), fx, 0, fz, ang))
		}
		parts.push(place(new THREE.BoxGeometry(2 * x1 + 0.4, 0.5, T + 0.6), g.x, PH + 0.25, g.z, ang)) // cornice
		const [m0x, m0z] = at(-x1), [m1x, m1z] = at(x1)
		merlonsAlong(m0x, m0z, m1x, m1z, PH + 0.5, g.nx * (T / 2 - 0.4), g.nz * (T / 2 - 0.4))
		merlonsAlong(m0x, m0z, m1x, m1z, PH + 0.5, -g.nx * (T / 2 - 0.4), -g.nz * (T / 2 - 0.4))
		const foot = [at(-x1), at(0), at(x1)]
		for (const sgn of [-1, 1]) {
			const [tx, tz] = at(sgn * half, 0.6)
			parts.push(place(new THREE.CylinderGeometry(R, R * 1.1, PT + 1.5, 20), tx, (PT - 1.5) / 2, tz))
			parts.push(place(new THREE.CylinderGeometry(R + 0.45, R, 0.9, 20), tx, PT + 0.45, tz)) // corbelled parapet
			for (let k = 0; k < 10; k++) {
				const a = k / 10 * Math.PI * 2
				parts.push(place(new THREE.BoxGeometry(1.2, 1.3, 0.7), tx + Math.sin(a) * (R + 0.1), PT + 1.55, tz + Math.cos(a) * (R + 0.1), a))
			}
			foot.push([tx, tz])
		}
		footing(foot)
	}
	if (!parts.length) return null
	// merge, carrying each part's group as a vertex attribute for rebase
	const flat = parts.map(p => {
		const grp = p.userData.group
		p.deleteAttribute('uv'); const q = p.index ? p.toNonIndexed() : p
		q.setAttribute('aGroup', new THREE.BufferAttribute(new Float32Array(q.attributes.position.count).fill(grp), 1))
		return q
	})
	const m = new THREE.Mesh(mergeGeometries(flat), stoneMaterial(uNight))
	m.castShadow = true; m.receiveShadow = true
	m.userData.feet = feet
	return m
}
// one base per wall group: the lowest ground under its footing
function rebaseWalls(m, ground) {
	const base = m.userData.feet.map(pts => Math.min(...pts.map(([x, z]) => ground(x, z))))
	const g = m.geometry, grp = g.attributes.aGroup.array, a = new Float32Array(grp.length)
	for (let i = 0; i < grp.length; i++) a[i] = base[grp[i]]
	g.setAttribute('aTBase', new THREE.BufferAttribute(a, 1))
}

// ---------- mosques: dome on a drum over the prayer hall, a minaret at the far corner ----------
// The Old City's small neighbourhood mosques are not the generic big-domed kind: a low dome of the same
// limestone as the walls over the prayer hall, and a short round minaret only where there is one
// (OSM ways, matched by the mosque point: Khidir w1325630834, 1301, its minaret beside the hall; the Shah
// Mosque w299450765 in the Shirvanshahs' Palace, 1441, minaret about 22 m; Seyid Murtuza w299418023)
const OLD_CITY_MOSQUES = [
	{ at: [49.834222, 40.364904], minaret: 12 }, // Khidir
	{ at: [49.833003, 40.366063], minaret: 22 }, // Shah Mosque
	{ at: [49.835331, 40.364722], minaret: 0 },  // Seyid Murtuza
]
const OLD_STONE = 0xc9b48c, OLD_DOME = 0xb9a682
function oldCityMosque(parts, P, C, rIn, h, minaretH) {
	const r = Math.min(Math.max(rIn * 0.6, 2), 4.5)
	parts.push(paint(place(new THREE.CylinderGeometry(r * 1.05, r * 1.05, r * 0.3, 20), C[0], h + r * 0.15, C[1]), OLD_STONE))
	const dome = new THREE.SphereGeometry(r, 20, 8, 0, Math.PI * 2, 0, Math.PI / 2)
	dome.scale(1, 0.85, 1)
	parts.push(paint(place(dome, C[0], h + r * 0.3, C[1]), OLD_DOME))
	if (!minaretH) return
	// beside the hall: at the footprint corner furthest from the centre, pulled 1.5 m inside
	const far = P.reduce((m, p) => (Math.hypot(p[0] - C[0], p[1] - C[1]) > Math.hypot(m[0] - C[0], m[1] - C[1]) ? p : m), P[0])
	const dl = Math.hypot(far[0] - C[0], far[1] - C[1]) || 1
	const mx = far[0] + (C[0] - far[0]) * 1.5 / dl, mz = far[1] + (C[1] - far[1]) * 1.5 / dl
	const H = Math.max(minaretH, h + 4), R = minaretH > 15 ? 1.3 : 0.9
	parts.push(paint(place(new THREE.CylinderGeometry(R * 0.85, R, H * 0.8, 12), mx, H * 0.4, mz), OLD_STONE))
	parts.push(paint(place(new THREE.CylinderGeometry(R * 1.45, R * 0.9, 0.7, 12), mx, H * 0.8, mz), OLD_STONE)) // corbelled balcony
	parts.push(paint(place(new THREE.CylinderGeometry(R * 0.7, R * 0.8, H * 0.12, 12), mx, H * 0.8 + H * 0.06, mz), OLD_STONE))
	parts.push(paint(place(new THREE.ConeGeometry(R * 0.85, H * 0.08, 12), mx, H * 0.92 + H * 0.04, mz), OLD_DOME))
}
// bathhouses: OSM's Underground Bathhouse (w1377852174, by the Maiden Tower, Haji Gayib's) and the
// amenity=public_bath point (n4440388484); their halls under a cluster of low domes, each with a small
// glazed oculus at the top to light the steam rooms
const OLD_CITY_HAMMAMS = [[49.832441, 40.365918], [49.8324021, 40.3651643]]
function hammamDomes(parts, P, h) {
	const box = orientedBox(P)
	if (!box) return
	const { cx, cz, ux, uz, vx, vz, hl, hs } = box
	const step = 4.6, na = Math.max(1, Math.floor((hl * 2 - 1) / step)), nb = Math.max(1, Math.floor((hs * 2 - 1) / step))
	const r = Math.min(step * 0.42, hs * 0.9)
	for (let i = 0; i < na; i++) for (let j = 0; j < nb; j++) {
		const a = (i - (na - 1) / 2) * step, b = (j - (nb - 1) / 2) * step
		const x = cx + ux * a + vx * b, z = cz + uz * a + vz * b
		if (!pointInRing([x, z], P)) continue
		const big = (i === Math.floor(na / 2) && j === Math.floor(nb / 2)) ? 1.25 : 1 // the hot room's dome, a little larger
		const d = new THREE.SphereGeometry(r * big, 16, 6, 0, Math.PI * 2, 0, Math.PI / 2)
		d.scale(1, 0.6, 1)
		parts.push(paint(place(d, x, h, z), OLD_DOME))
		parts.push(paint(place(new THREE.CylinderGeometry(0.28, 0.32, 0.25, 8), x, h + r * big * 0.6 + 0.05, z), 0x3a4650)) // oculus
	}
}

function buildMosques(points, buildings, proj, uNight) {
	// coarse grid over building bounding boxes, to find the building under each mosque point
	const cell = 0.002, grid = new Map()
	for (const b of buildings) {
		let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity
		for (const [lon, lat] of b.r) { x0 = Math.min(x0, lon); x1 = Math.max(x1, lon); y0 = Math.min(y0, lat); y1 = Math.max(y1, lat) }
		for (let i = Math.floor(x0 / cell); i <= Math.floor(x1 / cell); i++)
			for (let j = Math.floor(y0 / cell); j <= Math.floor(y1 / cell); j++) {
				const k = i + ',' + j
				if (!grid.has(k)) grid.set(k, [])
				grid.get(k).push(b)
			}
	}
	const DOMES = [0x7f8e98, 0x7f8e98, 0x3f7a5c, 0x3a8a8c, 0xc4a052] // lead grey, green, turquoise, gilt
	const STONE = 0xd9c9a6
	const parts = [], used = new Set()
	const under = (lon, lat) => (grid.get(Math.floor(lon / cell) + ',' + Math.floor(lat / cell)) || []).find(c => pointInRing([lon, lat], c.r))
	points.forEach(([lon, lat], idx) => {
		const b = under(lon, lat)
		if (!b || used.has(b) || b.h > 40) return
		used.add(b)
		const P = openRing(b.r).map(([x, y]) => proj(x, y))
		const C = centroid(P)
		const rIn = edgeDist(C[0], C[1], P)
		const old = OLD_CITY_MOSQUES.find(m => Math.hypot(m.at[0] - lon, m.at[1] - lat) < 0.0002)
		if (old) { oldCityMosque(parts, P, C, rIn, b.h, old.minaret); return }
		if (rIn < 3) return
		const h = b.h, r = Math.min(Math.max(rIn * 0.75, 3), 14)
		const domeCol = DOMES[idx % DOMES.length]
		parts.push(paint(place(new THREE.CylinderGeometry(r, r, r * 0.35, 28), C[0], h + r * 0.175, C[1]), STONE))
		const dome = new THREE.SphereGeometry(r, 28, 12, 0, Math.PI * 2, 0, Math.PI / 2)
		dome.scale(1, 1.12, 1)
		parts.push(paint(place(dome, C[0], h + r * 0.35, C[1]), domeCol))
		parts.push(paint(place(new THREE.ConeGeometry(0.25, r * 0.4, 6), C[0], h + r * 0.35 + r * 1.12 + r * 0.2, C[1]), 0xc4a052))
		// minaret at the footprint corner furthest from the centre, pulled 2 m inside
		const far = P.reduce((m, p) => (Math.hypot(p[0] - C[0], p[1] - C[1]) > Math.hypot(m[0] - C[0], m[1] - C[1]) ? p : m), P[0])
		const dl = Math.hypot(far[0] - C[0], far[1] - C[1]) || 1
		const mx = far[0] + (C[0] - far[0]) * 2.5 / dl, mz = far[1] + (C[1] - far[1]) * 2.5 / dl
		const H = Math.min(Math.max(h + 20, 24), 50)
		parts.push(paint(place(new THREE.CylinderGeometry(1.35, 1.6, H * 0.78, 12), mx, H * 0.39, mz), STONE))
		parts.push(paint(place(new THREE.CylinderGeometry(2.2, 1.5, 0.9, 12), mx, H * 0.78, mz), STONE)) // şərəfə balcony
		parts.push(paint(place(new THREE.CylinderGeometry(1.0, 1.15, H * 0.14, 12), mx, H * 0.78 + H * 0.07, mz), STONE))
		parts.push(paint(place(new THREE.ConeGeometry(1.25, H * 0.1, 12), mx, H * 0.92 + H * 0.05, mz), domeCol))
	})
	// the Old City's bathhouses: low stone domes over their halls
	for (const at of OLD_CITY_HAMMAMS) {
		const b = under(...at)
		if (!b || used.has(b)) continue
		used.add(b)
		hammamDomes(parts, openRing(b.r).map(([x, y]) => proj(x, y)), b.h)
	}
	if (!parts.length) return null
	const g = merge(parts)
	const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.15 })
	mat.onBeforeCompile = sh => {
		sh.uniforms.uNight = uNight
		sh.fragmentShader = sh.fragmentShader
			.replace('#include <common>', '#include <common>\nuniform float uNight;')
			.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * 0.45 * uNight;')
	}
	const m = new THREE.Mesh(g, mat)
	m.castShadow = true; m.receiveShadow = true
	return m
}

// ---------- Carpet Museum (Franz Janz, 2014): a rolled carpet lying on a glazed ground floor ----------
// From Wikimedia Commons photos: a tube ~123 m long along the footprint's long axis, 15 m across at the
// open end (away from the Flame Towers), tapering and drooping towards the other; its skin pale panels
// with gold eight-pointed stars; the open end glazed inside five stepped gold rings; under it a glazed
// ground floor with gold bands round its top, over the whole footprint.
// OSM maps the museum as a U wrapped round a second building that shares its edges: the same block.
// Both go (see makeDetailFilter) and the carpet rolls over the convex hull of the two.
const sharesEdges = (b, ring) => {
	const keys = new Set(ring.map(p => p.join()))
	return openRing(b.r).filter(p => keys.has(p.join())).length >= 3
}
function hull(pts) {
	const P = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1])
	const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
	const lo = [], hi = []
	for (const p of P) { while (lo.length > 1 && cross(lo.at(-2), lo.at(-1), p) <= 0) lo.pop(); lo.push(p) }
	for (const p of P.reverse()) { while (hi.length > 1 && cross(hi.at(-2), hi.at(-1), p) <= 0) hi.pop(); hi.push(p) }
	return lo.slice(0, -1).concat(hi.slice(0, -1))
}
function carpetFootprint(ring, buildings) {
	if (!ring) return null
	const pts = [...openRing(ring)]
	for (const b of buildings) if (sharesEdges(b, ring)) pts.push(...openRing(b.r))
	return hull(pts)
}
function buildCarpetMuseum(ring, proj, uNight) {
	if (!ring) return null
	const P = openRing(ring).map(([lon, lat]) => proj(lon, lat))
	const box = orientedBox(P)
	if (!box) return null
	// the open (big) end: the one away from the Flame Towers
	const ft = proj(49.8253, 40.3593), sgn = ((ft[0] - box.cx) * box.ux + (ft[1] - box.cz) * box.uz) > 0 ? -1 : 1
	const L = box.hl * 2 - 4, R0 = 7.5, R1 = 5, B0 = 4.6, B1 = 3.2, SEG = 40, NL = 40
	const axis = t => { const u = sgn * (box.hl - 2 - t * L); return [box.cx + box.ux * u, box.cz + box.uz * u] }
	const rad = t => R0 + (R1 - R0) * t, cy = t => B0 + (B1 - B0) * t * t + rad(t)
	// tube: vertices ring by ring; aC = metres along, metres around (for the pattern)
	const pos = [], aC = [], idx = []
	const nx = -box.uz, nz = box.ux // across the axis, horizontal
	for (let j = 0; j <= NL; j++) {
		const t = j / NL, [ax, az] = axis(t), r = rad(t), y = cy(t)
		for (let i = 0; i <= SEG; i++) {
			const a = i / SEG * 2 * Math.PI
			pos.push(ax + nx * Math.cos(a) * r, y + Math.sin(a) * r, az + nz * Math.cos(a) * r)
			aC.push(t * L, a * (R0 + R1) / 2)
		}
	}
	for (let j = 0; j < NL; j++) for (let i = 0; i < SEG; i++) { const p = j * (SEG + 1) + i, q = p + SEG + 1; idx.push(p, q, p + 1, p + 1, q, q + 1) }
	const tube = new THREE.BufferGeometry()
	tube.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
	tube.setAttribute('aC', new THREE.Float32BufferAttribute(aC, 2))
	tube.setIndex(idx)
	tube.computeVertexNormals()
	const skin = new THREE.MeshStandardMaterial({ color: 0xe6e2da, roughness: 0.4, metalness: 0.25, side: THREE.DoubleSide })
	skin.onBeforeCompile = sh => {
		sh.uniforms.uNight = uNight
		sh.vertexShader = sh.vertexShader
			.replace('#include <common>', '#include <common>\nattribute vec2 aC; varying vec2 vC;')
			.replace('#include <begin_vertex>', '#include <begin_vertex>\nvC = aC;')
		sh.fragmentShader = sh.fragmentShader
			.replace('#include <common>', '#include <common>\nuniform float uNight; varying vec2 vC;')
			.replace('#include <color_fragment>', `#include <color_fragment>
				// 5.4 m panels, each with a gold eight-pointed star; thin gold seams
				vec2 c = vC / 5.4, f = fract(c) - 0.5, a = abs(f);
				float sq = max(a.x, a.y), di = (a.x + a.y) * 0.7071;
				float star = 1.0 - step(0.3, min(sq * 1.08, di * 1.08) + 0.0) ;
				star = 1.0 - step(0.27, max(min(sq, di * 1.0), 0.0));
				float inner = 1.0 - step(0.12, max(sq, di));
				float seam = step(0.47, max(a.x, a.y));
				vec3 gold = vec3(0.62, 0.47, 0.22);
				diffuseColor.rgb = mix(diffuseColor.rgb, gold, clamp(star - inner * 0.6 + seam * 0.8, 0.0, 1.0));`)
			.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
				totalEmissiveRadiance += diffuseColor.rgb * 0.35 * uNight;`)
	}
	const group = new THREE.Group()
	const tubeMesh = new THREE.Mesh(tube, skin); tubeMesh.castShadow = tubeMesh.receiveShadow = true
	group.add(tubeMesh)
	// the open end: five stepped gold rings round a glazed disc; the far end closed in gold
	const gold = new THREE.MeshStandardMaterial({ color: 0xb8913f, roughness: 0.3, metalness: 0.8, side: THREE.DoubleSide })
	const glass = new THREE.MeshStandardMaterial({ color: 0x2a3d4a, roughness: 0.08, metalness: 0.6, emissive: 0xffd9a0, emissiveIntensity: 0 })
	glass.onBeforeCompile = sh => { sh.uniforms.uNight = uNight; sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uNight;').replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance = vec3(1.0, 0.85, 0.6) * 0.55 * uNight;') }
	const [ex, ez] = axis(0), out = [box.ux * sgn, box.uz * sgn], y0 = cy(0)
	const ringGeo = []
	for (let k = 0; k < 5; k++) {
		const r = R0 + 0.05 + k * 0.22, w = 0.18, d0 = -0.3 + k * 0.45, d1 = d0 + 0.9
		const g = new THREE.CylinderGeometry(r, r, d1 - d0, 48, 1, true)
		const g2 = new THREE.RingGeometry(r - w, r + 0.02, 48)
		g2.rotateX(-Math.PI / 2); g2.translate(0, (d1 - d0) / 2, 0)
		const m = mergeGeometries([g.toNonIndexed(), g2.toNonIndexed()].map(x => { x.deleteAttribute('uv'); return x }))
		m.translate(0, (d0 + d1) / 2, 0)
		ringGeo.push(m)
	}
	const cap = new THREE.CircleGeometry(R1, 40); cap.deleteAttribute('uv')
	const rings = mergeGeometries(ringGeo)
	// local +y = out of the open end
	const orient = (g, [px, py, pz], dir) => {
		const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(dir[0], 0, dir[1]))
		g.applyQuaternion(q); g.translate(px, py, pz); return g
	}
	group.add(new THREE.Mesh(orient(rings, [ex, y0, ez], out), gold))
	const disc = new THREE.CircleGeometry(R0 - 0.1, 40); disc.rotateX(-Math.PI / 2); disc.translate(0, -1.4, 0)
	group.add(new THREE.Mesh(orient(disc, [ex, y0, ez], out), glass))
	const [fx, fz] = axis(1); cap.rotateX(-Math.PI / 2)
	group.add(new THREE.Mesh(orient(cap, [fx, cy(1), fz], [-out[0], -out[1]]), gold))
	// ground floor: glazed walls round the footprint, gold bands at the top, a flat roof
	const n = P.length, wpos = [], bpos = []
	let A = 0; for (let i = 0; i < n; i++) { const p = P[i], q = P[(i + 1) % n]; A += p[0] * q[1] - q[0] * p[1] }
	for (let i = 0; i < n; i++) {
		const p = P[i], q = P[(i + 1) % n]
		const quad = (arr, y0, y1, o) => { const a = [p[0] + o[0], y0, p[1] + o[1]], b = [q[0] + o[0], y0, q[1] + o[1]], c = [q[0] + o[0], y1, q[1] + o[1]], d = [p[0] + o[0], y1, p[1] + o[1]]; arr.push(...a, ...b, ...c, ...a, ...c, ...d) }
		quad(wpos, 0, 3.6, [0, 0])
		for (let k = 0; k < 3; k++) quad(bpos, 3.6 + k * 0.4, 3.85 + k * 0.4, [0, 0])
	}
	const tri = THREE.ShapeUtils.triangulateShape(P.map(([x, z]) => new THREE.Vector2(x, z)), [])
	const rpos = []
	for (const [a, b, c] of tri) rpos.push(P[a][0], 4.8, P[a][1], P[c][0], 4.8, P[c][1], P[b][0], 4.8, P[b][1])
	const wg = new THREE.BufferGeometry(); wg.setAttribute('position', new THREE.Float32BufferAttribute(wpos, 3)); wg.computeVertexNormals()
	const bg = new THREE.BufferGeometry(); bg.setAttribute('position', new THREE.Float32BufferAttribute(bpos, 3)); bg.computeVertexNormals()
	const glassSide = glass.clone(); glassSide.side = THREE.DoubleSide; glassSide.onBeforeCompile = glass.onBeforeCompile
	const roofMat = new THREE.MeshStandardMaterial({ color: 0x8d8b86, roughness: 0.8 })
	const roofG = new THREE.BufferGeometry(); roofG.setAttribute('position', new THREE.Float32BufferAttribute(rpos, 3)); roofG.computeVertexNormals()
	group.add(new THREE.Mesh(wg, glassSide), new THREE.Mesh(bg, gold), new THREE.Mesh(roofG, roofMat))
	group.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true } })
	group.userData.footprint = P // the page stands it level on the lowest ground under this
	return group
}

// ---------- glass pyramids: the İçərişəhər metro entrance, after the Louvre's ----------
// OSM maps the plaza it stands in (a triangle there), so the pyramid is a square fitted inside that
// outline: centred on the point farthest from its edges, one side parallel to the longest edge (the
// street), base 1.6x that clearance, height 0.62x the base (the Louvre's 21.6 m on 35 m).
function pyramidSquares(list, proj) {
	return list.map(({ r, h }) => {
		const P = openRing(r).map(([lon, lat]) => proj(lon, lat))
		const clear = (x, z) => edgeDist(x, z, P)
		let best = [0, 0], bestD = -1
		const xs = P.map(p => p[0]), zs = P.map(p => p[1])
		for (let x = Math.min(...xs); x <= Math.max(...xs); x += 0.5)
			for (let z = Math.min(...zs); z <= Math.max(...zs); z += 0.5)
				if (pointInRing([x, z], P)) { const d = clear(x, z); if (d > bestD) { bestD = d; best = [x, z] } }
		let L = 0, ang = 0
		P.forEach((p, i) => { const q = P[(i + 1) % P.length], l = Math.hypot(q[0] - p[0], q[1] - p[1]); if (l > L) { L = l; ang = Math.atan2(q[1] - p[1], q[0] - p[0]) } })
		const side = Math.min(1.6 * bestD, 35), H = h || 0.62 * side, hs = side / 2
		const ux = Math.cos(ang), uz = Math.sin(ang), vx = -uz, vz = ux
		const Q = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => [best[0] + (a * ux + b * vx) * hs, best[1] + (a * uz + b * vz) * hs])
		return { Q, H, C: best, side }
	})
}
function buildPyramids(list, proj, uNight) {
	const pos = [], uv = []
	for (const { Q, H, C: best, side } of pyramidSquares(list, proj)) {
		const hs = side / 2, slant = Math.hypot(hs, H)
		for (let i = 0; i < 4; i++) {
			const a = Q[i], b = Q[(i + 1) % 4]
			pos.push(a[0], 0, a[1], b[0], 0, b[1], best[0], H, best[1])
			// u: along the base edge (apex at its middle), v: up the slant, in metres for the lattice
			uv.push(0, 0, side, 0, side / 2, slant)
		}
	}
	if (!pos.length) return null
	const g = new THREE.BufferGeometry()
	g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
	g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
	g.computeVertexNormals()
	const mat = new THREE.MeshStandardMaterial({ color: 0xa9c3d2, metalness: 0.35, roughness: 0.05, envMapIntensity: 1.5, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false })
	mat.onBeforeCompile = sh => {
		sh.uniforms.uNight = uNight
		sh.vertexShader = sh.vertexShader
			.replace('#include <common>', '#include <common>\nvarying vec2 vPU;')
			.replace('#include <begin_vertex>', '#include <begin_vertex>\nvPU = uv;')
		sh.fragmentShader = sh.fragmentShader
			.replace('#include <common>', '#include <common>\nuniform float uNight; varying vec2 vPU; float pyrFrame;')
			.replace('#include <color_fragment>', `#include <color_fragment>
				// rhombus panes from two diagonal families of mullions, as on the Louvre pyramid
				float a1 = abs(fract((vPU.x + vPU.y) / 2.8) - 0.5), a2 = abs(fract((vPU.x - vPU.y) / 2.8) - 0.5);
				pyrFrame = max(step(0.46, a1), step(0.46, a2));
				diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.2, 0.22, 0.24), pyrFrame);
				diffuseColor.a = mix(diffuseColor.a, 1.0, pyrFrame);`)
			.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
				totalEmissiveRadiance += vec3(1.0, 0.86, 0.62) * (1.0 - pyrFrame) * 0.9 * uNight;`)
	}
	const m = new THREE.Mesh(g, mat)
	m.renderOrder = 2
	return m
}

// ---------- boats in Baku Bay ----------
// Sightseeing boats and yachts circling loops checked to lie in open water. Simulated, like the buses:
// position is a function of the clock, so they are right after load and in time-lapse.
// Loops found by rasterising data/water.json and keeping ellipses that stay 90 m clear of any shore:
// [centre lon, lat, semi-axis m, semi-axis m, rotation rad (ccw), boats, speed m/s]
export const BAY_LOOPS = [
	[49.858, 40.358, 1600, 650, -0.3, 4, 6.5], // across the bay, Bayil to the port
	[49.8505, 40.3655, 900, 320, 0.3, 4, 5],   // along the boulevard
	[49.8565, 40.3565, 650, 320, 0, 3, 7.5],    // mid-bay
]
function boatGeometry(L, W, cabin) {
	const s = new THREE.Shape()
	s.moveTo(-L / 2, -W / 2); s.lineTo(L * 0.25, -W / 2); s.quadraticCurveTo(L / 2, -W * 0.25, L / 2, 0)
	s.quadraticCurveTo(L / 2, W * 0.25, L * 0.25, W / 2); s.lineTo(-L / 2, W / 2); s.closePath()
	const hull = new THREE.ExtrudeGeometry(s, { depth: 1.8, bevelEnabled: false, curveSegments: 6 })
	hull.rotateX(-Math.PI / 2) // shape y -> -z, extrusion -> +y
	const parts = [paint(hull, 0xf4f4f2)]
	const cab = new THREE.BoxGeometry(L * cabin, 2.2, W * 0.7)
	parts.push(paint(place(cab, -L * 0.08, 1.8 + 1.1, 0), 0x2b3b4a))
	if (L > 20) parts.push(paint(place(new THREE.BoxGeometry(L * cabin * 0.6, 0.25, W * 0.75), -L * 0.12, 4.15, 0), 0xf4f4f2)) // sun deck
	const g = merge(parts)
	return g
}
function loopPath(lon, lat, ax, ay, rot, reverse, proj) {
	const KX = Math.cos(lat * Math.PI / 180) * 111320, KY = 110540
	const pts = []
	for (let k = 0; k <= 128; k++) {
		const a = (k / 128) * Math.PI * 2, x = ax * Math.cos(a), y = ay * Math.sin(a)
		pts.push([lon + (x * Math.cos(rot) - y * Math.sin(rot)) / KX, lat + (x * Math.sin(rot) + y * Math.cos(rot)) / KY])
	}
	if (reverse) pts.reverse()
	// two laps, so a wake behind the boat never runs off the start of the path
	const two = pts.concat(pts.slice(1))
	const cum = [0]
	const xz = two.map(([a, b]) => proj(a, b))
	for (let i = 1; i < xz.length; i++) cum.push(cum[i - 1] + Math.hypot(xz[i][0] - xz[i - 1][0], xz[i][1] - xz[i - 1][1]))
	return { pts: two, cum, xz, lap: cum[128] }
}
function buildBoats(loops, proj, uNight) {
	const types = [{ L: 26, W: 7, cabin: 0.55 }, { L: 13, W: 4, cabin: 0.35 }]
	const fleet = []
	loops.forEach(([lon, lat, ax, ay, rot, n, speed], li) => {
		const path = loopPath(lon, lat, ax, ay, rot, li % 2 === 1, proj)
		for (let i = 0; i < n; i++) fleet.push({ path, speed: speed * (0.85 + 0.3 * ((i * 7 + li * 3) % 5) / 4), phase: (i / n) * path.lap, type: (i + li) % 3 === 0 ? 0 : 1, dist: 0 })
	})
	const meshes = types.map((t, ti) => {
		const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: 0.1 })
		mat.onBeforeCompile = sh => {
			sh.uniforms.uNight = uNight
			sh.fragmentShader = sh.fragmentShader
				.replace('#include <common>', '#include <common>\nuniform float uNight;')
				// cabins lit warm at night (the dark cabin colour marks them)
				.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += step(diffuseColor.r, 0.3) * vec3(1.0, 0.8, 0.5) * 1.2 * uNight;')
		}
		const im = new THREE.InstancedMesh(boatGeometry(t.L, t.W, t.cabin), mat, Math.max(1, fleet.filter(b => b.type === ti).length))
		im.castShadow = true; im.receiveShadow = true
		im.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
		return im
	})
	const dummy = new THREE.Object3D()
	function update(tSec) {
		const k = [0, 0]
		for (const b of fleet) {
			const P = b.path, lap = P.lap
			const d = lap + ((b.phase + b.speed * tSec) % lap + lap) % lap // second lap: the wake has a lap behind it
			let i = 1
			while (i < P.cum.length - 1 && P.cum[i] < d) i++
			const t = (d - P.cum[i - 1]) / (P.cum[i] - P.cum[i - 1] || 1)
			const [x0, z0] = P.xz[i - 1], [x1, z1] = P.xz[i]
			const x = x0 + (x1 - x0) * t, z = z0 + (z1 - z0) * t
			const hx = x1 - x0, hz = z1 - z0
			dummy.position.set(x, 0.1 + 0.15 * Math.sin(tSec * 1.3 + b.phase), z)
			dummy.rotation.set(0, Math.atan2(-hz, hx), 0.03 * Math.sin(tSec * 0.9 + b.phase))
			dummy.updateMatrix()
			meshes[b.type].setMatrixAt(k[b.type]++, dummy.matrix)
			b.dist = d
		}
		meshes.forEach((m, i) => { m.count = k[i]; m.instanceMatrix.needsUpdate = true })
	}
	return { meshes, fleet, update }
}

export function buildCityDetail(doc, buildings, proj, uNight, loops) {
	const group = new THREE.Group()
	const walls = buildWalls(doc.walls || [], doc.gates, proj, uNight, doc.sights)
	if (walls) group.add(walls)
	const mosques = buildMosques(doc.mosques || [], buildings, proj, uNight)
	if (mosques) group.add(mosques)
	const carpet = buildCarpetMuseum(carpetFootprint(doc.carpet, buildings), proj, uNight)
	if (carpet) group.add(carpet)
	const pyramids = buildPyramids(doc.pyramids || [], proj, uNight)
	if (pyramids) group.add(pyramids)
	const boats = buildBoats(loops, proj, uNight)
	boats.meshes.forEach(m => group.add(m))
	// sightseeing stops re-modelled from photos (src/sightDetail.mjs)
	const sights = buildSightDetail(doc, proj, uNight, stoneMaterial(uNight))
	group.add(sights.group)
	// after the page's per-vertex footprint bases (baseFromFootprints), stand the wall pieces level
	const rebase = ground => { if (walls) rebaseWalls(walls, ground) }
	return { group, carpet, boats: boats.fleet, rebase, update: t => { boats.update(t); sights.update() } }
}

// is a building replaced by a model here (Carpet Museum, glass pyramids)?
export function makeDetailFilter(doc) {
	const rings = [doc.carpet, ...(doc.pyramids || []).map(p => p.r)].filter(Boolean)
	const sightKeys = sightBuildingKeys(doc)
	// OSM maps stretches of the fortress wall as thin buildings along it (one spans the Double Gates):
	// the wall model stands there instead. Thin = area under 1.5 m per metre of outline.
	const M = 111320 * Math.cos(40.37 * Math.PI / 180), N = 110540
	const wall = (doc.walls || []).filter(w => w.k === 'fortress').map(w => w.p.map(([lon, lat]) => [lon * M, lat * N]))
	const wallStrip = r => {
		if (!wall.length) return false
		const Q = r.map(([lon, lat]) => [lon * M, lat * N])
		let A = 0, L = 0
		for (let i = 0; i + 1 < Q.length; i++) { A += Q[i][0] * Q[i + 1][1] - Q[i + 1][0] * Q[i][1]; L += Math.hypot(Q[i + 1][0] - Q[i][0], Q[i + 1][1] - Q[i][1]) }
		if (!L || Math.abs(A) / 2 / L > 1.5) return false
		const near = (x, z) => wall.some(P => P.some((p, i) => {
			if (i + 1 === P.length) return false
			const [x1, z1] = p, dx = P[i + 1][0] - x1, dz = P[i + 1][1] - z1, L2 = dx * dx + dz * dz || 1
			const t = Math.max(0, Math.min(1, ((x - x1) * dx + (z - z1) * dz) / L2))
			return Math.hypot(x - x1 - dx * t, z - z1 - dz * t) < 4
		}))
		return Q.filter(([x, z]) => near(x, z)).length >= Q.length / 2
	}
	return b => {
		if (sightKeys.has(sightKey(b))) return true
		if (Math.abs(b.r[0][0] - 49.835) < 0.006 && Math.abs(b.r[0][1] - 40.367) < 0.006 && wallStrip(b.r)) return true
		if (doc.carpet && sharesEdges(b, doc.carpet)) return true
		const c = centroid(openRing(b.r)); return rings.some(r => pointInRing(c, r))
	}
}

// ---------- walk mode: what a walker bumps into ----------
// Solid prisms in scene metres: outline P [[x, z]], courtyard holes, bottom and top heights. Buildings
// (except the plaza OSM maps round the metro pyramid), the Old City wall with its gates and bastions,
// and the pyramid itself. A building carries its floor's height (base) once the page has set it, and
// its walls' plinth below that (foot, stand.mjs).
export function walkColliders(doc, buildings, proj) {
	const out = []
	const pr = ([lon, lat]) => proj(lon, lat)
	const plazas = (doc.pyramids || []).map(p => p.r)
	for (const b of buildings) {
		const r = openRing(b.r)
		if (plazas.some(pl => pointInRing(centroid(r), pl))) continue
		out.push({ P: r.map(pr), holes: (b.i || []).map(h => openRing(h).map(pr)), bottom: b.mh || b.foot || 0, top: b.h, base: b.base })
	}
	const rect = (a, b, nx, nz, t) => [[a[0] + nx * t, a[1] + nz * t], [b[0] + nx * t, b[1] + nz * t], [b[0] - nx * t, b[1] - nz * t], [a[0] - nx * t, a[1] - nz * t]]
	const { pieces, bastions, gatehouses } = wallLayout(doc.walls || [], doc.gates, proj, doc.sights)
	for (const w of pieces) out.push({ P: rect(w.a, w.b, w.nx, w.nz, w.T / 2), holes: [], bottom: 0, top: w.H + (w.fortress ? 1.4 : 0.35) })
	for (const { x, z, nx, nz } of bastions) {
		const phi = Math.atan2(nx, nz), P = []
		for (let k = 0; k <= 8; k++) { const a = phi - Math.PI / 2 + (k / 8) * Math.PI; P.push([x + Math.sin(a) * WALL.TR * 1.1, z + Math.cos(a) * WALL.TR * 1.1]) }
		out.push({ P, holes: [], bottom: 0, top: WALL.TH + 1.3 })
	}
	for (const g of gatehouses) {
		const half = g.GW / 2
		const a = [g.x - g.ux * half, g.z - g.uz * half], b = [g.x + g.ux * half, g.z + g.uz * half]
		if (g.kind === 'portal') { // the piers between and beside the arches, the attic over them, the towers
			const { R, H: PH, AW, AH, AX } = PORTAL, x1 = half - R * 0.5, T = g.T + 0.8
			const at = u => [g.x + g.ux * u, g.z + g.uz * u]
			for (const [u0, u1] of [[-x1, -AX - AW / 2], [-AX + AW / 2, AX - AW / 2], [AX + AW / 2, x1]]) out.push({ P: rect(at(u0), at(u1), g.nx, g.nz, T / 2), holes: [], bottom: 0, top: PH + 1.8 })
			out.push({ P: rect(at(-x1), at(x1), g.nx, g.nz, T / 2), holes: [], bottom: AH - 0.2, top: PH + 1.8 })
			for (const sgn of [-1, 1]) {
				const [cx, cz] = at(sgn * half), P = []
				for (let k = 0; k < 10; k++) { const t = k / 10 * Math.PI * 2; P.push([cx + g.nx * 0.6 + Math.sin(t) * (R + 0.5), cz + g.nz * 0.6 + Math.cos(t) * (R + 0.5)]) }
				out.push({ P, holes: [], bottom: 0, top: PORTAL.TH + 2.2 })
			}
		} else if (g.fortress) {
			out.push({ P: rect(a, b, g.nx, g.nz, g.T / 2), holes: [], bottom: WALL.GH - 0.25, top: g.H + 1.4 }) // lintel: walk under it
			for (const sgn of [-1, 1]) {
				const c = [g.x + g.ux * sgn * (half + 1.3), g.z + g.uz * sgn * (half + 1.3)]
				const e = [g.ux * 1.3, g.uz * 1.3]
				out.push({ P: rect([c[0] - e[0], c[1] - e[1]], [c[0] + e[0], c[1] + e[1]], g.nx, g.nz, g.T / 2 + 0.8), holes: [], bottom: 0, top: WALL.TH + 0.5 })
			}
		}
	}
	for (const { Q, H } of pyramidSquares(doc.pyramids || [], proj)) out.push({ P: Q, holes: [], bottom: 0, top: H })
	return out
}
