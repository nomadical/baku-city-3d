// A 12 m low-floor city bus (BakuBus runs Iveco Urbanway / Crealis CNG buses), built in code: one merged
// geometry drawn instanced for the buses near the camera. Far away they stay the glowing route boxes.
//  - body: the side profile with its wheel arches, extruded across the width with rounded edges
//  - glazing: framed side panes, two-leaf doors on the right (-x), raked windscreen, rear window
//  - LED destination signs (front, right side, rear) that show the route number in a dot-matrix font
//  - roof CNG tank fairing + A/C unit, mirrors, wipers, bumpers, lamps, wheels with hubs
// Long axis is +z (travel), up +y, right-hand side -x. The instance origin sits ORIGIN_Y above the
// ground (where the box buses ride and picking looks); the road surface is ROAD_Y above the ground.
// Per-vertex aPart picks the shading in the shader (paint, glass lit at night, lamps, LED signs);
// the instanced aRouteNo is the number the signs show.
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

export const ORIGIN_Y = 3
const ROAD_Y = 0.3

const P = { paint: 0, glass: 1, head: 2, tail: 3, sign: 4, trim: 5, shade: 6, tyre: 7, hub: 8, screen: 9 }

const L2 = 6, W = 2.55, HW = W / 2, ROOF = 3.0, FLOOR = 0.32
const BS = 0.06 // body edge rounding (ExtrudeGeometry bevel: grows the outline by this much)
const AXLE_F = 3.3, AXLE_R = -2.7, WHEEL_R = 0.5, ARCH_R = 0.62
const SHELL_F = L2 + BS, SHELL_R = -L2 - BS // outer front / rear faces
// the windscreen leans back a little: front face z at height y
const RAKE = 0.05 / 1.93
const frontZ = y => SHELL_F - RAKE * (Math.min(Math.max(y, 0.95), 2.88) - 0.95)
const EPS = 0.012 // overlays float this far off the shell

// 3x5 dot-matrix digits, rows top to bottom, 3 bits per row (left = high bit)
const FONT = ['111101101101111', '010110010010111', '111001111100111', '111001111001111', '101101111001001',
	'111100111001111', '111100111101111', '111001001001001', '111101111101111', '111101111001111'].map(s => parseInt(s, 2))

function finish(g, part, hex, uv) {
	g = g.index ? g.toNonIndexed() : g
	g.deleteAttribute('uv')
	const n = g.attributes.position.count
	const c = new THREE.Color(hex)
	const col = new Float32Array(n * 3), pa = new Float32Array(n).fill(part), u = uv || new Float32Array(n * 3)
	for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3)
	g.setAttribute('color', new THREE.BufferAttribute(col, 3))
	g.setAttribute('aPart', new THREE.BufferAttribute(pa, 1))
	g.setAttribute('aUv', new THREE.BufferAttribute(u, 3))
	return g
}

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _n = new THREE.Vector3()
// quad a-b-c-d (bottom-left, bottom-right, top-right, top-left as seen from outside); wound to face `out`.
// uvw: sign coordinates per corner (dot columns, dot rows, sign width in columns)
function quad(pts, out, part, hex, uvw) {
	let [a, b, c, d] = pts.map(p => new THREE.Vector3(...p))
	let uv = uvw ? uvw.slice() : null
	_n.crossVectors(_a.subVectors(b, a), _b.subVectors(c, a)).normalize()
	if (_n.dot(new THREE.Vector3(...out)) < 0) { [b, d] = [d, b]; if (uv) [uv[1], uv[3]] = [uv[3], uv[1]]; _n.negate() }
	const vs = [a, b, c, a, c, d], us = uv ? [uv[0], uv[1], uv[2], uv[0], uv[2], uv[3]] : null
	const pos = new Float32Array(18), nrm = new Float32Array(18), u = new Float32Array(18)
	vs.forEach((v, i) => { pos.set([v.x, v.y, v.z], i * 3); nrm.set([_n.x, _n.y, _n.z], i * 3); if (us) u.set(us[i], i * 3) })
	const g = new THREE.BufferGeometry()
	g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
	g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3))
	return finish(g, part, hex, u)
}
// a rectangle on a side of the shell: s = +1 left (+x), -1 right (-x); z0 < z1, y0 < y1
function sideRect(s, z0, z1, y0, y1, off, part, hex, uvw) {
	const x = s * (HW + off)
	// seen from outside: on +x the viewer's right is -z, on -x it is +z
	const [zl, zr] = s > 0 ? [z1, z0] : [z0, z1]
	return quad([[x, y0, zl], [x, y0, zr], [x, y1, zr], [x, y1, zl]], [s, 0, 0], part, hex, uvw)
}
// a rectangle on the (raked) front face, x0 < x1 (viewer's right is +x)
function frontRect(x0, x1, y0, y1, off, part, hex, uvw) {
	const z0 = frontZ(y0) + off, z1 = frontZ(y1) + off
	return quad([[x0, y0, z0], [x1, y0, z0], [x1, y1, z1], [x0, y1, z1]], [0, RAKE, 1], part, hex, uvw)
}
// a rectangle on the rear face (viewer's right is -x)
function rearRect(x0, x1, y0, y1, off, part, hex, uvw) {
	const z = SHELL_R - off
	return quad([[x1, y0, z], [x0, y0, z], [x0, y1, z], [x1, y1, z]], [0, 0, -1], part, hex, uvw)
}
// LED sign coordinates: 7 dot rows over the height, square dots
const signUv = (w, h) => { const cols = Math.round(w / (h / 7)); return [[0, 0, cols], [cols, 0, cols], [cols, 7, cols], [0, 7, cols]] }
const box = (sx, sy, sz, x, y, z, part, hex) => finish(new THREE.BoxGeometry(sx, sy, sz).translate(x, y, z), part, hex)

export function busGeometry({ paint = 0xb3141f, trim = 0x16181b, glass = 0x1c2530 } = {}) {
	const parts = []

	// --- body: side profile (z, y) with wheel arches, extruded across the width ---
	const s = new THREE.Shape()
	s.moveTo(-L2 + 0.15, FLOOR)
	for (const ax of [AXLE_R, AXLE_F]) {
		s.lineTo(ax - ARCH_R, FLOOR)
		s.lineTo(ax - ARCH_R, WHEEL_R)
		s.absarc(ax, WHEEL_R, ARCH_R, Math.PI, 0, true)
		s.lineTo(ax + ARCH_R, FLOOR)
	}
	s.lineTo(L2 - 0.2, FLOOR)
	s.quadraticCurveTo(L2, FLOOR, L2, 0.55)
	s.lineTo(L2, 0.95)
	s.lineTo(L2 - 0.05, 2.88)
	s.quadraticCurveTo(L2 - 0.06, ROOF, L2 - 0.25, ROOF)
	s.lineTo(-L2 + 0.3, ROOF)
	s.quadraticCurveTo(-L2, ROOF, -L2, ROOF - 0.3)
	s.lineTo(-L2, 0.55)
	s.quadraticCurveTo(-L2, FLOOR, -L2 + 0.15, FLOOR)
	const depth = W - 2 * BS
	const body = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelThickness: BS, bevelSize: BS, bevelSegments: 2, curveSegments: 6 })
	body.translate(0, 0, -depth / 2).rotateY(-Math.PI / 2)
	parts.push(finish(body, P.paint, paint))

	// --- side glazing: black frame band, panes on top; doors on the right (-x) ---
	const DOORS = [[4.55, 5.75], [-0.1, 1.2], [-5.0, -3.8]]
	const WY0 = 1.1, WY1 = 2.8
	const panes = (sd, z0, z1) => {
		parts.push(sideRect(sd, z0, z1, WY0, WY1, EPS, P.trim, trim))
		const n = Math.max(1, Math.round((z1 - z0) / 1.35)), step = (z1 - z0) / n
		for (let i = 0; i < n; i++) parts.push(sideRect(sd, z0 + i * step + 0.05, z0 + (i + 1) * step - 0.05, WY0 + 0.06, WY1 - 0.06, EPS * 2, P.glass, glass))
	}
	// left: one long run and the driver's window
	panes(1, -L2 + 0.35, 4.3)
	panes(1, 4.4, L2 - 0.25)
	// right: the runs between the doors
	panes(-1, -L2 + 0.35, DOORS[2][0] - 0.1)
	panes(-1, DOORS[2][1] + 0.1, DOORS[1][0] - 0.1)
	panes(-1, DOORS[1][1] + 0.1, DOORS[0][0] - 0.1)
	for (const [z0, z1] of DOORS) {
		const m = (z0 + z1) / 2
		parts.push(sideRect(-1, z0 - 0.06, z1 + 0.06, FLOOR - BS + 0.02, WY1, EPS, P.trim, trim))
		parts.push(sideRect(-1, z0 + 0.04, m - 0.025, 0.42, WY1 - 0.07, EPS * 2, P.glass, glass))
		parts.push(sideRect(-1, m + 0.025, z1 - 0.04, 0.42, WY1 - 0.07, EPS * 2, P.glass, glass))
	}
	// route number beside the front door, in the top of the first pane behind it
	{
		const z0 = 3.85, z1 = 4.35, y0 = 2.45, y1 = 2.68
		parts.push(sideRect(-1, z0, z1, y0, y1, EPS * 3, P.sign, 0x050505, signUv(z1 - z0, y1 - y0)))
	}
	// dark skirt along the sill, broken by arches and doors
	const ARCHES = [[AXLE_R - ARCH_R - 0.02, AXLE_R + ARCH_R + 0.02], [AXLE_F - ARCH_R - 0.02, AXLE_F + ARCH_R + 0.02]]
	for (const sd of [1, -1]) {
		const cuts = [...ARCHES, ...(sd < 0 ? DOORS.map(([a, b]) => [a - 0.06, b + 0.06]) : [])].sort((a, b) => a[0] - b[0])
		let z = -L2 + 0.2
		for (const [a, b] of [...cuts, [L2 - 0.2, L2]]) {
			if (a - z > 0.05) parts.push(sideRect(sd, z, a, FLOOR - BS + 0.01, 0.52, EPS, P.trim, 0x3a3d42))
			z = Math.max(z, b)
		}
	}

	// --- front: windscreen, destination sign, lamps, bumper, wipers ---
	parts.push(frontRect(-HW + 0.12, HW - 0.12, 0.92, 2.6, EPS, P.trim, trim))
	parts.push(frontRect(-HW + 0.17, HW - 0.17, 0.97, 2.55, EPS * 2, P.screen, glass))
	{
		const y0 = 2.62, y1 = 2.86
		parts.push(frontRect(-0.98, 0.98, y0, y1, EPS, P.sign, 0x050505, signUv(1.96, y1 - y0)))
	}
	for (const sx of [-1, 1]) {
		const [x0, x1] = sx < 0 ? [-1.13, -0.76] : [0.76, 1.13]
		parts.push(frontRect(x0 - 0.03, x1 + 0.03, 0.58, 0.86, EPS, P.trim, trim))
		parts.push(frontRect(x0, x1, 0.62, 0.82, EPS * 2, P.head, 0xf2f2ee))
		// wiper resting along the bottom of the screen, tilted up towards the middle
		const xa = sx * 0.95, xb = sx * 0.12, ya = 1.02, yb = 1.18, t = 0.02
		const za = frontZ(ya) + EPS * 3, zb = frontZ(yb) + EPS * 3
		parts.push(quad([[xa, ya - t, za], [xb, yb - t, zb], [xb, yb + t, zb], [xa, ya + t, za]], [0, 0, 1], P.trim, 0x0b0b0c))
	}
	parts.push(box(W - 0.06, 0.26, 0.16, 0, 0.42, SHELL_F + 0.02, P.trim, 0x2a2c30))
	// mirrors on "rabbit ear" arms ahead of the screen
	for (const sx of [-1, 1]) {
		parts.push(box(0.04, 0.04, 0.42, sx * 1.2, 2.74, SHELL_F + 0.2, P.trim, trim))
		parts.push(box(0.12, 0.44, 0.14, sx * 1.2, 2.5, SHELL_F + 0.42, P.trim, trim))
	}

	// --- rear: window, number sign, tail lamps, engine grille, bumper ---
	parts.push(rearRect(-1.0, 1.0, 1.95, 2.58, EPS, P.glass, glass))
	{
		const y0 = 2.62, y1 = 2.84
		parts.push(rearRect(-0.22, 0.22, y0, y1, EPS, P.sign, 0x050505, signUv(0.44, y1 - y0)))
	}
	for (const sx of [-1, 1]) {
		const [x0, x1] = sx < 0 ? [-1.15, -0.97] : [0.97, 1.15]
		parts.push(rearRect(x0, x1, 0.62, 1.78, EPS, P.tail, 0x6e0b0b))
	}
	parts.push(rearRect(-0.75, 0.75, 0.62, 1.5, EPS, P.trim, 0x25272a))
	for (let i = 0; i < 6; i++) { const y = 0.7 + i * 0.14; parts.push(rearRect(-0.7, 0.7, y, y + 0.035, EPS * 2, P.trim, 0x55595e)) }
	parts.push(box(W - 0.06, 0.26, 0.16, 0, 0.42, SHELL_R - 0.02, P.trim, 0x2a2c30))

	// --- roof: CNG tank fairing over the front two thirds, A/C unit behind it ---
	{
		const c = new THREE.Shape()
		c.moveTo(-1.1, 0); c.lineTo(1.1, 0); c.lineTo(1.1, 0.18)
		c.quadraticCurveTo(1.1, 0.36, 0.88, 0.36); c.lineTo(-0.88, 0.36)
		c.quadraticCurveTo(-1.1, 0.36, -1.1, 0.18); c.closePath()
		const pod = new THREE.ExtrudeGeometry(c, { depth: 5.8, bevelEnabled: true, bevelThickness: 0.08, bevelSize: 0.04, bevelSegments: 2, curveSegments: 4 })
		pod.translate(0, ROOF + BS - 0.02, -1.4)
		parts.push(finish(pod, P.paint, paint))
		parts.push(box(1.7, 0.22, 1.5, 0, ROOF + BS + 0.09, -3.3, P.trim, 0xa3a8ad))
	}

	// --- wheels: single front, twin rear (only the outer tyre shows) ---
	for (const [az, w] of [[AXLE_F, 0.32], [AXLE_R, 0.58]]) {
		for (const sx of [-1, 1]) {
			const x = sx * (HW - 0.05 - w / 2)
			parts.push(finish(new THREE.CylinderGeometry(WHEEL_R, WHEEL_R, w, 20).rotateZ(Math.PI / 2).translate(x, WHEEL_R, az), P.tyre, 0x161616))
			parts.push(finish(new THREE.CylinderGeometry(0.28, 0.28, 0.02, 16).rotateZ(Math.PI / 2).translate(sx * (HW - 0.05 + 0.005), WHEEL_R, az), P.hub, 0xb7bbc0))
		}
	}

	// --- the dark under the bus (no moving shadow: the shadow map is cached) ---
	parts.push(quad([[-HW + 0.1, 0.03, L2 - 0.2], [HW - 0.1, 0.03, L2 - 0.2], [HW - 0.1, 0.03, -L2 + 0.2], [-HW + 0.1, 0.03, -L2 + 0.2]], [0, 1, 0], P.shade, 0x000000))

	const g = mergeGeometries(parts, false)
	g.translate(0, ROAD_Y - ORIGIN_Y, 0)
	g.computeBoundingSphere()
	return g
}

// Instanced bus mesh: callers write mesh.instanceMatrix.array directly, the route via setRoute(i, route),
// then commit(count) once per frame
export function buildBusModel(max, uNight) {
	const geo = busGeometry()
	const route = new THREE.InstancedBufferAttribute(new Float32Array(max), 1)
	route.setUsage(THREE.DynamicDrawUsage)
	geo.setAttribute('aRouteNo', route)
	const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: 0.1 })
	mat.customProgramCacheKey = () => 'busModel'
	mat.onBeforeCompile = sh => {
		sh.uniforms.uNight = uNight
		sh.vertexShader = sh.vertexShader
			.replace('#include <common>', `#include <common>
				attribute float aPart; attribute vec3 aUv; attribute float aRouteNo;
				varying float vPart; varying vec3 vSign; varying float vRouteNo;`)
			.replace('#include <begin_vertex>', `#include <begin_vertex>
				vPart = aPart; vSign = aUv; vRouteNo = aRouteNo;`)
		sh.fragmentShader = sh.fragmentShader
			.replace('#include <common>', `#include <common>
				uniform float uNight;
				varying float vPart; varying vec3 vSign; varying float vRouteNo;
				const int FONT[10] = int[10](${FONT.join(', ')});
				float hash12(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
				// 0..1: is the LED at this dot of the sign lit (route number, then a destination-like dot text)
				float ledOn(vec3 s, float no) {
					vec2 cell = floor(s.xy);
					int cx = int(cell.x), cy = int(cell.y) - 1; // glyph rows 0..4 from the bottom
					if (cy < 0 || cy > 4) return 0.0;
					int n = int(no + 0.5);
					int nd = n >= 100 ? 3 : (n >= 10 ? 2 : 1);
					int c = cx - 2;
					if (n > 0 && c >= 0 && c < nd * 4) {
						int di = c / 4, dc = c - di * 4;
						if (dc == 3) return 0.0;
						int d = n;
						for (int k = 0; k < 2; k++) if (k < nd - 1 - di) d /= 10;
						d -= (d / 10) * 10;
						return float((FONT[d] >> (3 * cy + 2 - dc)) & 1);
					}
					int t = cx - 16;
					if (t < 0 || cx > int(s.z) - 3) return 0.0;
					int gi = t / 4;
					if (t - gi * 4 == 3 || hash12(vec2(float(gi), no)) < 0.18) return 0.0;
					return step(0.5, hash12(cell + no * 3.1));
				}`)
			.replace('#include <color_fragment>', `#include <color_fragment>
				int part = int(vPart + 0.5);`)
			.replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
				// glass: glossy by day; matte at night, when the (below-horizon, unshadowed) sun would glint off it
				roughnessFactor = part == 1 || part == 9 ? mix(0.12, 1.0, uNight) : part == 2 ? 0.15 : part == 5 ? 0.65 : part >= 6 && part <= 7 ? 0.9 : part == 4 ? 0.5 : roughnessFactor;`)
			.replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
				metalnessFactor = part == 8 ? 0.7 : part == 0 ? 0.15 : 0.0;`)
			.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
				if (part == 1) totalEmissiveRadiance += vec3(0.75, 0.82, 0.9) * 0.012 * uNight; // cabin lights through tinted glass
				else if (part == 9) totalEmissiveRadiance += vec3(0.5, 0.55, 0.6) * 0.003 * uNight; // dim driver's area
				else if (part == 2) totalEmissiveRadiance += vec3(1.0, 0.96, 0.88) * (0.35 + 2.8 * uNight);
				else if (part == 3) totalEmissiveRadiance += vec3(1.0, 0.07, 0.04) * (0.25 + 1.5 * uNight);
				else if (part == 4) {
					vec2 f = fract(vSign.xy) - 0.5;
					float dotMask = 1.0 - smoothstep(0.26, 0.42, length(f));
					float on = ledOn(vSign, vRouteNo);
					totalEmissiveRadiance += vec3(1.0, 0.52, 0.06) * dotMask * mix(0.025, 1.3 + 1.6 * uNight, on);
				}`)
	}
	const mesh = new THREE.InstancedMesh(geo, mat, max)
	mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
	mesh.frustumCulled = false // instances move every frame; a few hundred at most, cheap to draw
	mesh.receiveShadow = true
	mesh.count = 0
	const routeNo = new Map()
	return {
		mesh,
		setRoute(i, r) {
			let n = routeNo.get(r)
			if (n === undefined) { n = parseInt(String(r).replace(/\D/g, ''), 10) || 0; routeNo.set(r, n) }
			route.array[i] = n
		},
		commit(n) {
			mesh.count = n
			mesh.instanceMatrix.needsUpdate = true
			route.needsUpdate = true
		},
	}
}
