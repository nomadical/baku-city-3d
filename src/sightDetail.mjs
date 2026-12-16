// Detail for the sightseeing stops that are plain blocks in OSM: their footprints re-extruded with a
// facade in the building's own style (classical, gothic, arcaded, Stalinist, modern, Old City stone,
// stadium membrane) plus the parts photos show (towers, cupolas, spires, a domed pavilion, a stadium
// roof and pitch, fountains, gate towers). Footprints are OSM (data/city_detail.json `sights`, built by
// scripts/build_sight_detail.mjs); the forms are hand-modelled from photos and approximate.
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

const STYLE = { classic: 1, gothic: 2, arcade: 3, stalinist: 4, modern: 5, fins: 6, stone: 7, stadium: 8, pavilion: 7, venetian: 2, academy: 4, ogive: 9, constructivist: 10 }
const openRing = r => (r.length > 1 && r[0][0] === r.at(-1)[0] && r[0][1] === r.at(-1)[1] ? r.slice(0, -1) : r)
const centroid = P => P.reduce((a, p) => [a[0] + p[0] / P.length, a[1] + p[1] / P.length], [0, 0])
function pointInRing([x, y], ring) {
	let inside = false
	for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
		const [xi, yi] = ring[i], [xj, yj] = ring[j]
		if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
	}
	return inside
}
function paint(g, hex) {
	const c = new THREE.Color(hex), n = g.attributes.position.count, a = new Float32Array(n * 3)
	for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3)
	g.setAttribute('color', new THREE.BufferAttribute(a, 3))
	return g
}
const place = (g, x, y, z, ry = 0) => { g.rotateY(ry); g.translate(x, y, z); return g }
const merge = parts => mergeGeometries(parts.map(p => { p.deleteAttribute('uv'); return p.index ? p.toNonIndexed() : p }))

// principal axis of a footprint (scene metres): centre, unit axis, half-lengths along and across it
function frame(P) {
	const [cx, cz] = centroid(P)
	let sxx = 0, sxz = 0, szz = 0
	for (const [x, z] of P) { sxx += (x - cx) ** 2; sxz += (x - cx) * (z - cz); szz += (z - cz) ** 2 }
	const a = 0.5 * Math.atan2(2 * sxz, sxx - szz), ux = Math.cos(a), uz = Math.sin(a)
	let l0 = Infinity, l1 = -Infinity, w0 = Infinity, w1 = -Infinity
	for (const [x, z] of P) {
		const l = (x - cx) * ux + (z - cz) * uz, w = -(x - cx) * uz + (z - cz) * ux
		l0 = Math.min(l0, l); l1 = Math.max(l1, l); w0 = Math.min(w0, w); w1 = Math.max(w1, w)
	}
	const mid = [(l0 + l1) / 2, (w0 + w1) / 2]
	return { c: [cx + mid[0] * ux - mid[1] * uz, cz + mid[0] * uz + mid[1] * ux], u: [ux, uz], v: [-uz, ux], L: (l1 - l0) / 2, W: (w1 - w0) / 2 }
}
const at = (f, l, w) => [f.c[0] + f.u[0] * l + f.v[0] * w, f.c[1] + f.u[1] * l + f.v[1] * w]
// the side of the footprint facing a compass bearing (degrees, 0 = north, 90 = east): which half-axis
// points there, as the frame (l, w) of that side's middle and its outward direction
function front(f, bearing) {
	const d = [Math.sin(bearing * Math.PI / 180), -Math.cos(bearing * Math.PI / 180)] // north = -z
	const opts = [[f.u, f.L, f.v, f.W, 1], [f.u, f.L, f.v, f.W, -1], [f.v, f.W, f.u, f.L, 1], [f.v, f.W, f.u, f.L, -1]]
	let best = null, bd = -2
	for (const [n, depth, t, half, s] of opts) { const dot = (n[0] * d[0] + n[1] * d[1]) * s; if (dot > bd) { bd = dot; best = { n: [n[0] * s, n[1] * s], depth, t, half } } }
	return best
}

// ---------- facades: one material, the style per vertex ----------
function facadeMaterial(uNight, uTime) {
	const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0.02, envMapIntensity: 0.35 })
	mat.onBeforeCompile = sh => {
		sh.uniforms.uNight = uNight; sh.uniforms.uTime = uTime
		sh.vertexShader = sh.vertexShader
			.replace('#include <common>', '#include <common>\nattribute vec3 aS; varying vec3 vS; varying vec3 vFP; varying vec3 vFN;')
			.replace('#include <begin_vertex>', '#include <begin_vertex>\nvS = aS; vFP = (modelMatrix * vec4(transformed, 1.0)).xyz;')
			.replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nvFN = normalize(mat3(modelMatrix) * objectNormal);')
		sh.fragmentShader = sh.fragmentShader
			.replace('#include <common>', `#include <common>
				uniform float uNight; uniform float uTime; varying vec3 vS; varying vec3 vFP; varying vec3 vFN;
				float fHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
				// a window opening: rectangle with a round (k=0) or pointed (k=1) arch on top, in a 0..1 cell
				float arched(vec2 q, float x0, float x1, float y0, float y1, float k) {
					float hw = (x1 - x0) * 0.5, cx = (x0 + x1) * 0.5;
					float body = step(x0, q.x) * step(q.x, x1) * step(y0, q.y) * step(q.y, y1 - hw);
					vec2 d = vec2(abs(q.x - cx), q.y - (y1 - hw));
					float roundTop = step(d.y, 0.0001 + hw) * step(0.0, d.y) * step(length(d), hw);
					float pointTop = step(0.0, d.y) * step(length(vec2(d.x + hw * 0.6, d.y)), hw * 1.6);
					return max(body, mix(roundTop, pointTop * step(d.x, hw), k));
				}`)
			.replace('#include <color_fragment>', `#include <color_fragment>
				float sWin = 0.0, sLit = 0.0;
				{
					float st = vS.x, H = vS.y, fh = vS.z;
					float wall = 1.0 - step(0.6, abs(vFN.y));
					vec2 tg = normalize(vec2(-vFN.z, vFN.x) + 1e-5);
					float u = dot(vFP.xz, tg), y = vFP.y;
					vec3 base = diffuseColor.rgb;
					if (wall > 0.5) {
						if (st < 4.5) { // classic, gothic, arcade, Stalinist: storeys, bays, cornice
							float bay = st == 2.0 ? 3.2 : (st == 4.0 ? 3.0 : 4.2);
							vec2 q = vec2(fract(u / bay), fract(y / fh));
							float floorN = floor(y / fh);
							float top = H - y;
							float cornice = step(top, 1.1) * (1.0 - step(top, 0.0));
							float band = 1.0 - smoothstep(0.0, 0.035, min(q.y, 1.0 - q.y)) ;
							float pil = (st == 4.0 || st == 1.0) ? (1.0 - smoothstep(0.03, 0.06, min(q.x, 1.0 - q.x))) : 0.0;
							float rust = step(y, fh) * (1.0 - smoothstep(0.0, 0.08, fract(y / 0.6)));
							float win = arched(q, 0.33, 0.67, 0.2, 0.84, st == 2.0 ? 1.0 : 0.0) * step(top, H) * step(1.4, top);
							if (st == 3.0 && y < fh * 2.0) { // arcade: two-storey arches along the ground
								vec2 a2 = vec2(fract(u / 5.2), y / (fh * 2.0));
								win = arched(a2, 0.16, 0.84, 0.0, 0.92, 0.6);
							}
							base *= 1.0 + 0.12 * pil + 0.10 * cornice - 0.22 * band * (1.0 - cornice) - 0.25 * rust;
							sWin = win * (1.0 - cornice);
							sLit = step(0.45, fHash(vec2(floor(u / bay), floorN)));
						} else if (st == 5.0) { // modern: white with glass ribbons
							float r = fract(y / 4.5);
							sWin = step(0.45, r) * step(r, 0.85) * step(y, H - 1.5);
							sLit = step(0.3, fHash(vec2(floor(u / 6.0), floor(y / 4.5))));
						} else if (st == 6.0) { // fins: slim white piers, dark glass behind
							float f = fract(u / 2.4);
							sWin = step(0.22, f) * step(y, H - 2.2) * step(0.6, y);
							base *= 1.0 - 0.15 * step(f, 0.22) * smoothstep(0.0, 0.2, f);
							sLit = 0.8;
						} else if (st == 7.0) { // Old City limestone, 0.5 m courses
							float row = floor(y / 0.5);
							float uu = u / 1.1 + 0.5 * mod(row, 2.0);
							float joint = max(1.0 - smoothstep(0.0, 0.07, fract(y / 0.5)), 1.0 - smoothstep(0.0, 0.05, fract(uu)));
							base = mix(vec3(0.30, 0.20, 0.10), vec3(0.62, 0.48, 0.30), 1.0 - joint) * (0.9 + 0.2 * fHash(vec2(row, floor(uu))));
							vec2 q = vec2(fract(u / 6.0), fract(y / 4.0));
							sWin = arched(q, 0.42, 0.58, 0.25, 0.75, 1.0) * step(2.0, H - y);
							sLit = 0.0;
						} else if (st == 9.0) { // glass curtain wall: blue-green panes, slim mullions, a thin line at each floor
							float m = 1.0 - smoothstep(0.0, 0.035, min(fract(u / 1.5), 1.0 - fract(u / 1.5)));
							float sp = 1.0 - smoothstep(0.0, 0.03, min(fract(y / fh), 1.0 - fract(y / fh)));
							float frame = max(m * 0.8, sp);
							vec3 glass = mix(vec3(0.16, 0.30, 0.36), vec3(0.30, 0.44, 0.50), smoothstep(0.0, H, y)) * (0.94 + 0.12 * fHash(vec2(floor(u / 1.5), floor(y / fh))));
							base = mix(glass, vec3(0.62, 0.66, 0.68), frame);
							sWin = (1.0 - frame) * 0.35;
							sLit = step(0.55, fHash(vec2(floor(u / 3.0), floor(y / fh)))) * 0.7 * (1.0 - 0.6 * m);
						} else if (st == 10.0) { // constructivist (1920s-30s): smooth pale render, horizontal window bands in
							// steel frames (a grid of small panes), tall glazed stair strips, a plain plinth and a thin cornice
							float top = H - y, sw = 26.0;
							float su = fract(u / sw), stair = step(0.44, su) * step(su, 0.56) * step(1.0, y) * step(2.0, top);
							vec2 q = vec2(fract(u / 2.6), fract(y / fh));
							float win = step(0.18, q.x) * step(q.x, 0.82) * step(0.3, q.y) * step(q.y, 0.86) * step(fh * 0.6, y) * step(1.6, top);
							win = max(win * (1.0 - step(0.38, su) * step(su, 0.62)), stair);
							float pane = max(smoothstep(0.84, 0.9, abs(fract(u / 0.65) - 0.5) * 2.0), smoothstep(0.84, 0.9, abs(fract(y / 0.8) - 0.5) * 2.0));
							float plinth = step(y, 0.7), cornice = step(top, 0.6);
							base *= (1.0 - 0.18 * plinth) * (1.0 + 0.06 * cornice) * (1.0 - 0.06 * (1.0 - smoothstep(0.0, 0.04, q.y)));
							sWin = win * (1.0 - pane * 0.85);
							base = mix(base, vec3(0.62, 0.36, 0.20), win * pane * 0.9); // the frames, painted rust
							sLit = stair > 0.5 ? 0.9 : step(0.4, fHash(vec2(floor(u / 2.6), floor(y / fh))));
						} else { // stadium: diamond membrane panels
							vec2 d = vec2(u / 4.0 + y / 4.0, u / 4.0 - y / 4.0);
							float seam = 1.0 - smoothstep(0.0, 0.06, min(min(fract(d.x), 1.0 - fract(d.x)), min(fract(d.y), 1.0 - fract(d.y))));
							base *= 1.0 - 0.3 * seam;
							sWin = 1.0 - seam; // panels glow, seams stay dark at night
						}
						diffuseColor.rgb = st == 8.0 ? base : mix(base, vec3(0.06, 0.08, 0.10), sWin * 0.9);
					}
				}`)
			.replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.2, sWin * max(step(vS.x, 7.5), step(9.5, vS.x)));\nroughnessFactor = mix(roughnessFactor, 0.12, step(8.5, vS.x) * step(vS.x, 9.5) * step(abs(vFN.y), 0.6));')
			.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
				{
					float st = vS.x;
					// floodlit stone and lit windows at night; the stadium's facade cycles colour
					vec3 flood = diffuseColor.rgb * 0.3 * (1.0 - sWin);
					vec3 lit = sWin * sLit * vec3(1.0, 0.75, 0.45) * 1.4;
					if (st == 8.0 && abs(vFN.y) < 0.6) {
						// colour waves running round the ring (position along the wall, not the world angle)
						vec2 tg2 = normalize(vec2(-vFN.z, vFN.x) + 1e-5);
						float a = dot(vFP.xz, tg2) * 0.025 + uTime * 0.5;
						flood = (0.5 + 0.5 * cos(vec3(0.0, 2.1, 4.2) + a)) * 0.8 * (0.75 + 0.25 * sWin);
					}
					totalEmissiveRadiance += (flood + lit) * uNight;
				}`)
	}
	mat.customProgramCacheKey = () => 'sightFacade'
	return mat
}

function extrude(ring, holes, h, mh, proj, col, st, fh, out) {
	const shape = new THREE.Shape()
	openRing(ring).forEach(([lon, lat], i) => { const [x, z] = proj(lon, lat); i ? shape.lineTo(x, -z) : shape.moveTo(x, -z) })
	for (const hole of holes || []) shape.holes.push(new THREE.Path(openRing(hole).map(([lon, lat]) => { const [x, z] = proj(lon, lat); return new THREE.Vector2(x, -z) })))
	let g
	try { g = new THREE.ExtrudeGeometry(shape, { depth: h - mh, bevelEnabled: false }) } catch (e) { return }
	g.rotateX(-Math.PI / 2)
	if (mh) g.translate(0, mh, 0)
	g.deleteAttribute('uv')
	paint(g, col)
	const n = g.attributes.position.count, s = new Float32Array(n * 3)
	for (let i = 0; i < n; i++) s.set([st, h, fh], i * 3)
	g.setAttribute('aS', new THREE.BufferAttribute(s, 3))
	out.push(g)
}

// ---------- parts ----------
const DOME_GREY = 0x8d9aa0, GILT = 0xc9a04e, SLATE = 0x4d5560, WHITE = 0xf0ede4
function tower(parts, x, z, y0, w, h, col, cap, capCol) {
	parts.push(paint(place(new THREE.BoxGeometry(w, h, w), x, y0 + h / 2, z), col))
	parts.push(paint(place(new THREE.BoxGeometry(w + 0.8, 0.7, w + 0.8), x, y0 + h, z), col)) // cornice
	if (cap === 'dome') {
		const d = new THREE.SphereGeometry(w * 0.5, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2); d.scale(1, 1.3, 1)
		parts.push(paint(place(new THREE.CylinderGeometry(w * 0.45, w * 0.45, w * 0.3, 20), x, y0 + h + 0.35 + w * 0.15, z), col))
		parts.push(paint(place(d, x, y0 + h + 0.35 + w * 0.3, z), capCol))
		parts.push(paint(place(new THREE.ConeGeometry(0.18, w * 0.5, 6), x, y0 + h + 0.35 + w * 0.3 + w * 0.65 + w * 0.25, z), GILT))
	} else if (cap === 'spire') {
		parts.push(paint(place(new THREE.ConeGeometry(w * 0.72, w * 2.4, 4), x, y0 + h + 0.35 + w * 1.2, z, Math.PI / 4), capCol))
	}
}

function classicParts(s, P, H, parts) {
	const f = frame(P)
	// a verdigris mansard over the top storey, with a domed pavilion on each corner (Four Seasons)
	if (s.mansard) {
		const MH = 5.5, IN = 3, roof = 0x46685f
		const g = new THREE.BufferGeometry(), pos = []
		const c = [[1, 1], [-1, 1], [-1, -1], [1, -1]]
		for (let i = 0; i < 4; i++) {
			const [a1, b1] = c[i], [a2, b2] = c[(i + 1) % 4]
			const o1 = at(f, f.L * a1, f.W * b1), o2 = at(f, f.L * a2, f.W * b2)
			const i1 = at(f, (f.L - IN) * a1, (f.W - IN) * b1), i2 = at(f, (f.L - IN) * a2, (f.W - IN) * b2)
			pos.push(o1[0], H, o1[1], o2[0], H, o2[1], i2[0], H + MH, i2[1], o1[0], H, o1[1], i2[0], H + MH, i2[1], i1[0], H + MH, i1[1])
		}
		const t = c.map(([a, b]) => at(f, (f.L - IN) * a, (f.W - IN) * b))
		pos.push(t[0][0], H + MH, t[0][1], t[1][0], H + MH, t[1][1], t[2][0], H + MH, t[2][1], t[0][0], H + MH, t[0][1], t[2][0], H + MH, t[2][1], t[3][0], H + MH, t[3][1])
		g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals()
		parts.push(paint(g, roof))
		for (const [a, b] of c) { const [x, z] = at(f, (f.L - 4) * a, (f.W - 4) * b); tower(parts, x, z, H, 7, MH + 1, roof, 'dome', roof) }
	}
	if (s.cupolas) for (const l of [-0.55, 0.55]) { const [x, z] = at(f, f.L * l, 0); tower(parts, x, z, H, Math.min(6, f.W * 0.6), 2.5, s.col, 'dome', DOME_GREY) }
	if (s.towers) {
		const tw = s.towerW ?? 6.5, th = s.towerH ?? 9, fr = front(f, s.front ?? 180)
		const cx = f.c[0] + fr.n[0] * (fr.depth - tw / 2), cz = f.c[1] + fr.n[1] * (fr.depth - tw / 2)
		for (const k of [-1, 1]) {
			const o = (fr.half - tw / 2) * k
			tower(parts, cx + fr.t[0] * o, cz + fr.t[1] * o, H, tw, th, s.col, 'dome', s.towerCap ?? 0x4f7a6a)
		}
	}
	if (s.opera) operaParts(s, f, H, parts)
	// a stepped square tower over the corner entrance (Nizami cinema): three diminishing stages with
	// cornices and a flagpole, on the outline corner nearest the bearing s.stepTower from the centre
	if (s.stepTower !== undefined) {
		const b = s.stepTower * Math.PI / 180, d = [Math.sin(b), -Math.cos(b)], [cx, cz] = centroid(P)
		const C = P.reduce((m, p) => ((p[0] - cx) * d[0] + (p[1] - cz) * d[1] > (m[0] - cx) * d[0] + (m[1] - cz) * d[1] ? p : m), P[0])
		const l = Math.hypot(cx - C[0], cz - C[1]), x = C[0] + (cx - C[0]) / l * 5, z = C[1] + (cz - C[1]) / l * 5
		const stone = 0xa8896a // parts take full sun: darker than the facade colour
		let y = H
		for (const [w, h] of [[8, 4.5], [6, 3.5], [4, 2.8]]) {
			parts.push(paint(place(new THREE.BoxGeometry(w, h, w), x, y + h / 2, z), stone))
			parts.push(paint(place(new THREE.BoxGeometry(w + 0.7, 0.5, w + 0.7), x, y + h, z), 0x9a9288))
			y += h + 0.5
		}
		parts.push(paint(place(new THREE.CylinderGeometry(0.08, 0.1, 6, 5), x, y + 3, z), 0x6a6e70))
	}
}

// Opera and Ballet Theatre (Mailov theatre, 1911), from photos of its Nizami Street front: ochre brick on
// a dark green-grey stone base; two octagonal corner towers in the same brick rising a storey and a half
// over the roof, each with a lantern, a dark dome and a spire; a balcony on four columns over the entrance
// steps between them; the roof is verdigris on imagery.
function operaParts(s, f, H, parts) {
	const fr = front(f, s.front), t = fr.t, n = fr.n, ry = -Math.atan2(t[1], t[0])
	const pos = (l, w) => [f.c[0] + t[0] * l + n[0] * w, f.c[1] + t[1] * l + n[1] * w]
	const BASE = 0x3e4843, DARK = 0x2f3437, ROOF = 0x7ea08e, BRICK = 0x8a6a2c // parts take full sun: darker than the facade colour
	// the stone base: a band round the frame, a little proud of the wall
	const bandL = new THREE.BoxGeometry(fr.half * 2 + 0.6, 3.2, 0.6), bandW = new THREE.BoxGeometry(0.6, 3.2, fr.depth * 2 + 0.6)
	for (const k of [-1, 1]) {
		const [x1, z1] = pos(0, (fr.depth + 0.1) * k); parts.push(paint(place(bandL.clone(), x1, 1.6, z1, ry), BASE))
		const [x2, z2] = pos((fr.half + 0.1) * k, 0); parts.push(paint(place(bandW.clone(), x2, 1.6, z2, ry), BASE))
	}
	// verdigris roof slab and a cornice
	{ const [x, z] = pos(0, 0); parts.push(paint(place(new THREE.BoxGeometry(fr.half * 2 - 1, 0.5, fr.depth * 2 - 1), x, H + 0.25, z, ry), ROOF)) }
	{ const [x, z] = pos(0, 0); parts.push(paint(place(new THREE.BoxGeometry(fr.half * 2 + 0.8, 0.8, fr.depth * 2 + 0.8), x, H - 0.4, z, ry), BRICK)) }
	// corner towers: octagonal shafts from the ground, a lantern, a dark ribbed dome, a spire
	const R = 3.4, TH = H + 7
	for (const k of [-1, 1]) {
		const [x, z] = pos((fr.half - R * 0.7) * k, fr.depth - R * 0.7)
		parts.push(paint(place(new THREE.CylinderGeometry(R, R, TH, 8), x, TH / 2, z, Math.PI / 8 + ry), BRICK))
		parts.push(paint(place(new THREE.CylinderGeometry(R + 0.4, R + 0.4, 0.6, 8), x, TH, z, Math.PI / 8 + ry), BRICK))
		parts.push(paint(place(new THREE.CylinderGeometry(R * 0.72, R * 0.72, 3.4, 8), x, TH + 2, z, Math.PI / 8 + ry), BRICK))
		const d = new THREE.SphereGeometry(R * 0.78, 8, 6, 0, Math.PI * 2, 0, Math.PI / 2); d.scale(1, 1.5, 1)
		parts.push(paint(place(d, x, TH + 3.7, z, Math.PI / 8 + ry), DARK))
		parts.push(paint(place(new THREE.ConeGeometry(0.25, 5, 6), x, TH + 3.7 + R * 1.15 + 2.5, z), DARK))
	}
	// entrance: four columns, the balcony on them with its balustrade, steps
	const PD = 3 // portico depth in front of the wall
	for (const l of [-4.5, -1.5, 1.5, 4.5]) { const [x, z] = pos(l, fr.depth + PD - 0.6); parts.push(paint(place(new THREE.CylinderGeometry(0.42, 0.5, 6.4, 10), x, 3.2, z), BRICK)) }
	{ const [x, z] = pos(0, fr.depth + PD / 2); parts.push(paint(place(new THREE.BoxGeometry(11, 0.6, PD + 0.4), x, 6.7, z, ry), BRICK)) }
	{ const [x, z] = pos(0, fr.depth + PD - 0.1); parts.push(paint(place(new THREE.BoxGeometry(11, 1.0, 0.25), x, 7.5, z, ry), BRICK)) }
	for (let i = 0; i < 3; i++) { const [x, z] = pos(0, fr.depth + PD + 0.6 + i * 0.5); parts.push(paint(place(new THREE.BoxGeometry(12 - i * 0.6, 0.5 * (3 - i), 0.6), x, 0.25 * (3 - i), z, ry), BASE)) }
	// the great arched window over the balcony: a dark recess in the wall
	{ const g = archShape(7, 7.5), [x, z] = pos(0, fr.depth + 0.05); g.rotateY(Math.atan2(n[0], n[1])); parts.push(paint(place(g, x, 8.2, z), OPENING)) } // facing out (+Z turned to n) }
}

function gothicParts(s, P, H, parts) {
	const f = frame(P)
	// corner turrets with steep spires, a tall central gable tower on the long side
	for (const [l, w] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
		const [x, z] = at(f, (f.L - 2.2) * l, (f.W - 2.2) * w)
		parts.push(paint(place(new THREE.CylinderGeometry(2.2, 2.2, 4, 10), x, H + 2, z), s.col))
		parts.push(paint(place(new THREE.ConeGeometry(2.6, 7, 10), x, H + 4 + 3.5, z), SLATE))
	}
	const [x, z] = at(f, 0, f.W - 4)
	tower(parts, x, z, H, 8, 7, s.col, 'spire', SLATE)
	// steep slate roof over the long axis
	const roof = new THREE.CylinderGeometry(0.01, f.W * 0.8, f.L * 1.7, 4, 1, false, Math.PI / 4)
	roof.rotateZ(Math.PI / 2); roof.scale(1, 0.45, 1)
	parts.push(paint(place(roof, f.c[0], H + f.W * 0.35, f.c[1], -Math.atan2(f.u[1], f.u[0])), SLATE))
}

// Mukhtarov Palace / Palace of Happiness (1912), from photos: pale limestone, French-Gothic. On the street
// corner (s.tower, a bearing from the centre) a slim square tower carries a pale blue-grey scalloped dome
// and an open stone lantern with a needle spire; the far corners have bay turrets under the same blue
// domes; steep pointed gables with rose windows break the parapet, and pinnacles line every roof edge.
const PALE_DOME = 0x5b7382, ROSE = 0x2c3438
function mukhtarovParts(s, P, H, parts) {
	const [cx, cz] = centroid(P), stone = 0x7d776b // parts take full sun on plain faces: darker than the facade
	const b = (s.tower ?? 315) * Math.PI / 180, dir = [Math.sin(b), -Math.cos(b)]
	const V = P.filter((p, i) => Math.hypot(p[0] - P[(i + 1) % P.length][0], p[1] - P[(i + 1) % P.length][1]) > 0.5)
	const score = p => (p[0] - cx) * dir[0] + (p[1] - cz) * dir[1]
	const T = V.reduce((m, p) => (score(p) > score(m) ? p : m), V[0])
	const inward = (p, d) => { const l = Math.hypot(cx - p[0], cz - p[1]); return [p[0] + (cx - p[0]) / l * d, p[1] + (cz - p[1]) / l * d] }
	const dome = (x, z, y, r, k = 1.25) => {
		const d = new THREE.SphereGeometry(r, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2); d.scale(1, k, 1)
		parts.push(paint(place(d, x, y, z), PALE_DOME))
	}
	const needle = (x, z, y, r, h) => parts.push(paint(place(new THREE.ConeGeometry(r, h, 8), x, y + h / 2, z), PALE_DOME))
	// corner tower: shaft, cornice, dome, open lantern (four posts and a cap), needle spire
	const [tx, tz] = inward(T, 2.4)
	parts.push(paint(place(new THREE.BoxGeometry(5, 6, 5), tx, H + 3, tz), stone))
	parts.push(paint(place(new THREE.BoxGeometry(5.8, 0.6, 5.8), tx, H + 6.1, tz), stone))
	dome(tx, tz, H + 6.4, 2.9, 0.9)
	for (const [ox, oz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) parts.push(paint(place(new THREE.BoxGeometry(0.35, 3.2, 0.35), tx + ox * 1.1, H + 9.6 + 1.6, tz + oz * 1.1), stone))
	parts.push(paint(place(new THREE.BoxGeometry(2.8, 0.5, 2.8), tx, H + 13, tz), stone))
	needle(tx, tz, H + 13.2, 0.9, 5.5)
	// bay turrets on the two corners farthest from the tower
	const far = V.filter(p => p !== T).sort((p, q) => Math.hypot(q[0] - T[0], q[1] - T[1]) - Math.hypot(p[0] - T[0], p[1] - T[1])).slice(0, 2)
	for (const c of far) {
		const [x, z] = inward(c, 1.8)
		parts.push(paint(place(new THREE.CylinderGeometry(2, 2, 2.2, 12), x, H + 1.1, z), stone))
		dome(x, z, H + 2.2, 2.2)
		needle(x, z, H + 2.2 + 2.6, 0.25, 2.4)
	}
	// along every edge: pinnacles every ~4 m, and a pointed gable with a rose window on edges over 12 m
	for (let i = 0; i < V.length; i++) {
		const p = V[i], q = V[(i + 1) % V.length], L = Math.hypot(q[0] - p[0], q[1] - p[1])
		if (L < 3) continue
		const t = [(q[0] - p[0]) / L, (q[1] - p[1]) / L]
		let n = [t[1], -t[0]]
		const mx = (p[0] + q[0]) / 2, mz = (p[1] + q[1]) / 2
		if ((mx - cx) * n[0] + (mz - cz) * n[1] < 0) n = [-n[0], -n[1]] // outward
		const ry = Math.atan2(n[0], n[1])
		for (let k = 1, m = Math.max(1, Math.round(L / 4)); k < m; k++) {
			const x = p[0] + t[0] * L * k / m - n[0] * 0.3, z = p[1] + t[1] * L * k / m - n[1] * 0.3
			parts.push(paint(place(new THREE.BoxGeometry(0.4, 1.2, 0.4), x, H + 0.6, z), stone))
			parts.push(paint(place(new THREE.ConeGeometry(0.3, 1.3, 4), x, H + 1.85, z), stone))
		}
		if (L < 12) continue
		const sh = new THREE.Shape(); sh.moveTo(-2.8, 0); sh.lineTo(2.8, 0); sh.lineTo(0, 4.8); sh.lineTo(-2.8, 0)
		const g = new THREE.ExtrudeGeometry(sh, { depth: 1.2, bevelEnabled: false }); g.translate(0, 0, -1.2)
		parts.push(paint(place(g, mx - n[0] * 0.1, H - 0.2, mz - n[1] * 0.1, ry), stone))
		const rose = new THREE.CircleGeometry(0.85, 16); rose.deleteAttribute('uv')
		parts.push(paint(place(rose, mx + n[0] * 0.03, H + 1.8, mz + n[1] * 0.03, ry), ROSE))
		parts.push(paint(place(new THREE.ConeGeometry(0.3, 1.6, 4), mx - n[0] * 0.6, H + 4.8 + 0.6, mz - n[1] * 0.6), stone))
	}
	// low blue-grey hipped roof behind the parapet
	const f = frame(P)
	const roof = new THREE.CylinderGeometry(0.01, 1, 1, 4, 1, false, Math.PI / 4)
	roof.scale(f.L * 1.25, 3.2, f.W * 1.25)
	parts.push(paint(place(roof, f.c[0], H + 1.6, f.c[1], -Math.atan2(f.u[1], f.u[0])), PALE_DOME))
}

// House of Government (Rudnev, 1952), measured from a front-on photo: a U opening onto Freedom Square.
// The OSM outline extrudes to the 34 m main block; on top go the two 53 m wing towers with three tiers
// of arched loggias, crenellated parapets and corner pinnacles, small turrets where the wings meet the
// centre, merlons along every roof edge, and the stepped stone podium with its central tribune and stairs.
const OPENING = 0x2a2520
function archShape(w, h) {
	const r = w / 2, sh = new THREE.Shape()
	sh.moveTo(-r, 0); sh.lineTo(r, 0); sh.lineTo(r, h - r); sh.absarc(0, h - r, r, 0, Math.PI, false); sh.lineTo(-r, 0)
	const g = new THREE.ShapeGeometry(sh, 8)
	g.deleteAttribute('uv')
	return g
}
function stalinistParts(s, P, H, parts) {
	const f = frame(P), fr = front(f, s.front ?? 150)
	const t = fr.t, n = fr.n, W = fr.depth, L = fr.half, ry = -Math.atan2(t[1], t[0])
	const pos = (l, w) => [f.c[0] + t[0] * l + n[0] * w, f.c[1] + t[1] * l + n[1] * w]
	const stone = 0xb59c74, podium = 0xa88f68 // parts take full sun on plain faces: darker than the facade colour
	// box sized along the facade (wl), up (h) and front-to-back (ww), centred at (l, w), from y0
	const box = (wl, h, ww, l, y0, w, col = stone) => { const [x, z] = pos(l, w); parts.push(paint(place(new THREE.BoxGeometry(wl, h, ww), x, y0 + h / 2, z, ry), col)) }
	// an arched opening on a face: box centre (cl, cw), face normal (nl, nw) in frame units (one of them
	// +-1), the face `half` a box size out from the centre, `along` the face, from y0
	const arch = (cl, cw, nl, nw, half, along, y0, aw, ah) => {
		const [x, z] = pos(cl + nl * half + Math.abs(nw) * along, cw + nw * half + Math.abs(nl) * along)
		const nx = t[0] * nl + n[0] * nw, nz = t[1] * nl + n[1] * nw
		parts.push(paint(place(archShape(aw, ah), x + nx * 0.06, y0, z + nz * 0.06, Math.atan2(nx, nz)), OPENING))
	}
	// openings on all four faces of a box (wl x ww) centred at (l, w); `slots(faceWidth)` -> [[along, width, height]]
	const faces = (l, w, wl, ww, y0, slots) => {
		for (const sgn of [-1, 1]) {
			for (const [o, aw, ah] of slots(wl)) arch(l, w, 0, sgn, ww / 2, o, y0, aw, ah)
			for (const [o, aw, ah] of slots(ww)) arch(l, w, sgn, 0, wl / 2, o, y0, aw, ah)
		}
	}
	const merlons = (l, w, wl, ww, y) => {
		for (const [a, b, len, alongL] of [[0, ww / 2, wl, true], [0, -ww / 2, wl, true], [wl / 2, 0, ww, false], [-wl / 2, 0, ww, false]]) {
			const k = Math.max(2, Math.round(len / 1.5))
			for (let i = 0; i <= k; i++) {
				const o = -len / 2 + len * i / k
				box(alongL ? 0.55 : 0.45, 1.1, alongL ? 0.45 : 0.55, l + (alongL ? o : a), y, w + (alongL ? b : o))
			}
		}
	}
	const pinnacle = (l, w, y, h) => {
		const [x, z] = pos(l, w)
		parts.push(paint(place(new THREE.CylinderGeometry(0.45, 0.55, h * 0.45, 8), x, y + h * 0.225, z), stone))
		parts.push(paint(place(new THREE.ConeGeometry(0.5, h * 0.55, 8), x, y + h * 0.45 + h * 0.275, z), stone))
	}

	// wing towers
	const TW = 21, TD = 19.5
	for (const k of [-1, 1]) {
		const l = k * (L - TW / 2), w = W - TD / 2 - 0.5
		box(TW + 2, 24, TD + 2, l, 0, w)                                                    // arcade storey on the podium
		faces(l, w, TW + 2, TD + 2, 12.6, fw => [-1, 0, 1].map(i => [i * fw / 3.2, fw / 3.2 - 1.6, 10]))
		box(TW + 3.4, 0.9, TD + 3.4, l, 24, w)                                               // cornice
		for (const [y0, h] of [[24.9, 12.1], [37.7, 11.6]]) {
			box(TW, h, TD, l, y0, w)
			faces(l, w, TW, TD, y0 + 1, fw => [[0, 4.4, h - 2.6], [-fw * 0.3, 1.5, h * 0.55], [-fw * 0.4, 1.3, h * 0.5], [fw * 0.3, 1.5, h * 0.55], [fw * 0.4, 1.3, h * 0.5]])
			box(TW + 1.2, 0.7, TD + 1.2, l, y0 + h, w)
		}
		box(TW, 1.6, TD, l, 50, w)                                                           // parapet
		merlons(l, w, TW, TD, 51.6)
		for (const [a, b] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) pinnacle(l + a * (TW / 2 - 0.4), w + b * (TD / 2 - 0.4), 51.6, 6)
	}
	// turrets where the wings meet the central block (courtyard side)
	for (const k of [-1, 1]) {
		const l = k * (L - TW + 2.5), w = -W + 21
		box(6.5, 6, 6.5, l, H, w)
		faces(l, w, 6.5, 6.5, H + 1, fw => [[0, 1.6, 3.6]])
		box(7.3, 0.6, 7.3, l, H + 6, w)
		merlons(l, w, 6.5, 6.5, H + 6.6)
		for (const [a, b] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) pinnacle(l + a * 3, w + b * 3, H + 6.6, 3.5)
	}
	// merlons along the main block's roof edge
	for (let i = 0; i < P.length; i++) {
		const [x1, z1] = P[i], [x2, z2] = P[(i + 1) % P.length], len = Math.hypot(x2 - x1, z2 - z1), k = Math.floor(len / 1.6)
		const a = Math.atan2(-(z2 - z1), x2 - x1)
		for (let j = 1; j < k; j++) parts.push(paint(place(new THREE.BoxGeometry(0.55, 1, 0.45), x1 + (x2 - x1) * j / k, H + 0.5, z1 + (z2 - z1) * j / k, a), stone))
	}
	// podium: 9.5 m terrace across the front (filling the courtyard), 12 m under the towers, 6.7 m ends
	const F = W + 8, back = W - TD - 3
	box(2 * (L - TW - 1), 9.5, F + W - 19, 0, 0, (F - W + 19) / 2, podium)
	for (const k of [-1, 1]) {
		box(27, 12, F - back, k * (L - TW / 2 + 1.5), 0, (F + back) / 2, podium)
		box(16, 6.7, F - back, k * (L + 22), 0, (F + back) / 2, podium)
		box(27.6, 0.6, F - back + 0.6, k * (L - TW / 2 + 1.5), 12, (F + back) / 2, stone)
		arch(k * (L - TW - 3), F, 0, 1, 0, 0, 0, 4, 6)                                        // gates in the terrace front
		arch(k * (L + 22), F, 0, 1, 0, 0, 0, 2.4, 4.2)
		// stairs up to the terrace either side of the tribune: ten 0.95 m steps
		for (let i = 0; i < 10; i++) box(16, 0.95 * (i + 1), 1.4, k * 19, 0, F + 14 - i * 1.4 - 0.7, podium)
	}
	// tribune (reviewing stand) at the front of the terrace
	box(18, 13, 8, 0, 0, F + 1, stone)
	box(10, 4, 6, 0, 13, F + 1, stone)
	box(19, 0.6, 9, 0, 13, F + 1, stone)
	arch(0, F + 5, 0, 1, 0, 0, 0, 3, 5)
}

// Ismailiyya (Venetian Gothic, 1913): small pinnacles all along the parapet; on each corner bay a spire at
// the corner and a stepped gable over both its faces
function venetianParts(s, P, H, parts) {
	const col = 0xa98a57 // parts take full sun on plain faces: darker than the facade colour
	const pinnacle = (x, z, y, h, r) => {
		parts.push(paint(place(new THREE.CylinderGeometry(r * 0.8, r, h * 0.45, 6), x, y + h * 0.225, z), col))
		parts.push(paint(place(new THREE.ConeGeometry(r, h * 0.55, 6), x, y + h * 0.45 + h * 0.275, z), col))
	}
	for (let i = 0; i < P.length; i++) {
		const [x1, z1] = P[i], [x2, z2] = P[(i + 1) % P.length], len = Math.hypot(x2 - x1, z2 - z1), k = Math.floor(len / 2.2)
		for (let j = 1; j < k; j++) pinnacle(x1 + (x2 - x1) * j / k, z1 + (z2 - z1) * j / k, H, 1.8, 0.28)
	}
	const f = frame(P)
	for (const [a, b] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
		const [x, z] = at(f, (f.L - 0.6) * a, (f.W - 0.6) * b)
		pinnacle(x, z, H, 7, 0.75)
		// gables on the two faces of the corner bay, 4.5 m in from the corner
		for (const [l, w, ang] of [[(f.L - 0.4) * a, (f.W - 4.5) * b, Math.atan2(-f.u[1], f.u[0])], [(f.L - 4.5) * a, (f.W - 0.4) * b, Math.atan2(-f.v[1], f.v[0])]]) {
			const [gx, gz] = at(f, l, w)
			for (let k = 0; k < 4; k++) { // stepped: four courses, each narrower
				const g = new THREE.BoxGeometry(0.7, 1.1, 7 - k * 1.7)
				g.rotateY(ang); parts.push(paint(place(g, gx, H + 0.55 + k * 1.1, gz), col))
			}
			pinnacle(gx, gz, H + 4.4, 2.6, 0.35)
		}
	}
}

// Academy of Sciences main building: the nine-storey core's flat roof behind a parapet, a square tower on
// each of its corners with arched openings, a cornice, merlons and corner pinnacles
function academyParts(s, proj, parts) {
	const col = 0xb0956a, Hc = s.coreH, Ht = s.towerH, TW = 11
	const C = openRing(s.core).map(([lon, lat]) => proj(lon, lat))
	const box = (w, h, d, x, y0, z, ry) => parts.push(paint(place(new THREE.BoxGeometry(w, h, d), x, y0 + h / 2, z, ry), col))
	// parapet along the core's roof
	for (let i = 0; i < C.length; i++) {
		const [x1, z1] = C[i], [x2, z2] = C[(i + 1) % C.length], len = Math.hypot(x2 - x1, z2 - z1)
		box(len, 1.4, 0.5, (x1 + x2) / 2, Hc, (z1 + z2) / 2, Math.atan2(-(z2 - z1), x2 - x1))
	}
	for (let i = 0; i < C.length; i++) {
		const p = C[i], a = C[(i + 1) % C.length], b = C[(i + C.length - 1) % C.length]
		const ua = [a[0] - p[0], a[1] - p[1]], la = Math.hypot(...ua), ub = [b[0] - p[0], b[1] - p[1]], lb = Math.hypot(...ub)
		const x = p[0] + ua[0] / la * (TW / 2 - 0.5) + ub[0] / lb * (TW / 2 - 0.5), z = p[1] + ua[1] / la * (TW / 2 - 0.5) + ub[1] / lb * (TW / 2 - 0.5)
		const ry = Math.atan2(-ua[1], ua[0])
		box(TW, Ht, TW, x, Hc, z, ry)
		// arched openings: two on each face
		for (let side = 0; side < 4; side++) {
			const ang = ry + side * Math.PI / 2, nx = Math.cos(ang), nz = -Math.sin(ang), tx = -nz, tz = nx
			for (const o of [-2.2, 2.2]) parts.push(paint(place(archShape(1.6, 5), x + nx * (TW / 2 + 0.05) + tx * o, Hc + 1.8, z + nz * (TW / 2 + 0.05) + tz * o, Math.atan2(nx, nz)), OPENING))
		}
		box(TW + 1, 0.8, TW + 1, x, Hc + Ht, z, ry)
		const k = 6
		for (let side = 0; side < 4; side++) {
			const ang = ry + side * Math.PI / 2, nx = Math.cos(ang), nz = -Math.sin(ang), tx = -nz, tz = nx
			for (let j = 0; j < k; j++) { const o = -TW / 2 + 0.6 + (TW - 1.2) * j / (k - 1); box(0.7, 1.3, 0.5, x + nx * (TW / 2) + tx * o, Hc + Ht + 0.8, z + nz * (TW / 2) + tz * o, ang + Math.PI / 2) }
		}
		for (const [da, db] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
			const cx = x + Math.cos(ry) * da * (TW / 2) + Math.sin(ry) * db * (TW / 2), cz = z - Math.sin(ry) * da * (TW / 2) + Math.cos(ry) * db * (TW / 2)
			parts.push(paint(place(new THREE.CylinderGeometry(0.45, 0.55, 2, 8), cx, Hc + Ht + 0.8 + 1, cz), col))
			parts.push(paint(place(new THREE.ConeGeometry(0.55, 2.4, 8), cx, Hc + Ht + 0.8 + 2 + 1.2, cz), col))
		}
	}
}

function pavilion(P, parts) {
	// Shahidlar monument: eight piers under pointed arches, a dome, the eternal flame inside
	const [cx, cz] = centroid(P), R = 5.5, H = 16
	const stone = 0xd8c59b
	parts.push(paint(place(new THREE.CylinderGeometry(R + 2, R + 2.6, 1, 8), cx, 0.5, cz), 0xb9a684))
	for (let k = 0; k < 8; k++) {
		const a = (k + 0.5) * Math.PI / 4
		parts.push(paint(place(new THREE.BoxGeometry(1.6, H, 1.6), cx + Math.cos(a) * R, 1 + H / 2, cz + Math.sin(a) * R, -a), stone))
	}
	parts.push(paint(place(new THREE.CylinderGeometry(R + 0.9, R + 0.9, 3.2, 8, 1, true), cx, 1 + H + 1.6, cz), stone))
	parts.push(paint(place(new THREE.CylinderGeometry(R + 0.9, R + 0.9, 0.1, 8), cx, 1 + H + 0.05, cz), stone))
	// pointed arch heads between the piers: wedges closing the top of each opening
	for (let k = 0; k < 8; k++) {
		const a = k * Math.PI / 4
		const w = new THREE.ConeGeometry(2.1, 3.4, 3); w.rotateZ(Math.PI); w.scale(1, 1, 0.35)
		parts.push(paint(place(w, cx + Math.cos(a) * R, 1 + H - 1.7, cz + Math.sin(a) * R, -a + Math.PI / 2), stone))
	}
	const d = new THREE.SphereGeometry(R + 0.6, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2); d.scale(1, 0.8, 1)
	parts.push(paint(place(d, cx, 1 + H + 3.2, cz), stone))
	parts.push(paint(place(new THREE.CylinderGeometry(1.2, 1.6, 1.2, 12), cx, 1.6, cz), 0x6b6156)) // burner
	return [cx, cz]
}

// ---------- the Olympic Stadium: membrane facade ring, roof, stands, pitch and track ----------
function stadium(s, proj, facade, parts) {
	const P = openRing(s.ring).map(([lon, lat]) => proj(lon, lat))
	const f = frame(P), H = Math.max(...s.b.map(b => b.h), 32)
	const scaled = k => P.map(([x, z]) => [f.c[0] + (x - f.c[0]) * k, f.c[1] + (z - f.c[1]) * k])
	const toLL = Q => Q.map(([x, z]) => [x, z])
	// facade: the outline to 93 % of it, full height
	const ringGeo = (outer, inner, y0, y1, col, st, fh) => {
		const sh = new THREE.Shape(outer.map(([x, z]) => new THREE.Vector2(x, -z)))
		if (inner) sh.holes.push(new THREE.Path(inner.map(([x, z]) => new THREE.Vector2(x, -z))))
		const g = new THREE.ExtrudeGeometry(sh, { depth: y1 - y0, bevelEnabled: false, curveSegments: 1 })
		g.rotateX(-Math.PI / 2); g.translate(0, y0, 0); g.deleteAttribute('uv'); paint(g, col)
		if (st) { const n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) a.set([st, y1, fh], i * 3); g.setAttribute('aS', new THREE.BufferAttribute(a, 3)) }
		return g
	}
	facade.push(ringGeo(toLL(P), scaled(0.93), 0, H, 0xeef0f2, 8, 4))
	// roof: a thin canopy from the rim two thirds of the way in, white membrane
	parts.push(paint(ringGeo(scaled(1.0), scaled(0.6), H, H + 1.2), WHITE))
	// stands: stepped bowl in four tiers
	for (let t = 0; t < 4; t++) {
		const k0 = 0.5 + t * 0.1, y = 2 + t * (H - 8) / 4
		parts.push(paint(ringGeo(scaled(Math.min(k0 + 0.12, 0.93)), scaled(k0), 0, y + (H - 8) / 4), t % 2 ? 0xa03535 : 0x8a2d2d))
	}
	// pitch and running track
	const ry = -Math.atan2(f.u[1], f.u[0])
	const track = new THREE.CylinderGeometry(1, 1, 0.3, 48); track.scale(f.L * 0.48, 1, f.W * 0.47)
	parts.push(paint(place(track, f.c[0], 0.15, f.c[1], ry), 0xa5513a))
	parts.push(paint(place(new THREE.BoxGeometry(105, 0.4, 68), f.c[0], 0.25, f.c[1], ry), 0x3c8a3a))
	parts.push(paint(place(new THREE.BoxGeometry(0.4, 0.45, 68), f.c[0], 0.28, f.c[1], ry), 0xf2f2f2)) // halfway line
}

// ---------- Baku Sea Terminal (Dəniz Vağzalı, 1960s), from photos: a cream two-storey hall under a deep flat
// roof slab that overhangs it on every side, its fascia angled at the ends, carried along both long sides by
// a row of tapered piers standing clear of the glazed wall
function terminalParts(s, P, H, parts) {
	const f = frame(P), ry = -Math.atan2(f.u[1], f.u[0]), CREAM = 0xe3dccb, OV = 4.5, R0 = H + 1.2, RT = 2.2
	// the roof slab and its fascia band (a touch lighter), the ends cut back like the photos' angled corners
	parts.push(paint(place(new THREE.BoxGeometry(f.L * 2 + OV * 2, RT, f.W * 2 + OV * 2), f.c[0], R0 + RT / 2, f.c[1], ry), CREAM))
	parts.push(paint(place(new THREE.BoxGeometry(f.L * 2 + OV * 2 + 0.3, 0.5, f.W * 2 + OV * 2 + 0.3), f.c[0], R0 + 0.25, f.c[1], ry), 0xcfc7b4))
	// a band of wall between the hall's roof and the slab
	parts.push(paint(place(new THREE.BoxGeometry(f.L * 2, R0 - H, f.W * 2), f.c[0], H + (R0 - H) / 2, f.c[1], ry), 0xd8d0bd))
	// tapered piers every ~7 m along both long sides, out under the eaves
	const n = Math.max(3, Math.round(f.L * 2 / 7))
	for (let i = 0; i <= n; i++) {
		const l = -f.L + 2 * f.L * i / n
		for (const w of [f.W + OV * 0.55, -(f.W + OV * 0.55)]) {
			const [x, z] = at(f, l, w)
			const g = new THREE.CylinderGeometry(0.75, 0.4, R0, 4, 1); g.rotateY(Math.PI / 4); g.scale(1, 1, 0.6)
			parts.push(paint(place(g, x, R0 / 2, z, ry), CREAM))
		}
	}
	// the steps up to the forecourt, along the city side
	const fr = front(f, s.front ?? 0)
	for (let k = 0; k < 3; k++) {
		const d = fr.depth + OV + 1 + k * 0.6, [x, z] = [f.c[0] + fr.n[0] * d, f.c[1] + fr.n[1] * d]
		parts.push(paint(place(new THREE.BoxGeometry(fr.half * 1.6, 0.6 - k * 0.2, 0.6), x, (0.6 - k * 0.2) / 2, z, -Math.atan2(fr.t[1], fr.t[0])), 0xbdb5a3))
	}
}

// ---------- the Ritz-Carlton (ex-Trump Tower, 2015), from photos: a slab whose broad faces are a tall
// pointed arch, the walls curving in from low down to meet at the top; bronze floor bands with glass
// ribbons between them; a canopy over the entrance. The footprint's frame gives the slab's width and depth.
function ogive(s, P, H, st, facades, parts) {
	const f = frame(P), L = f.L, W = f.W * 0.92, y0 = s.y0 ?? 35, N = 40
	// a pointed arch over the width 2L: two arcs of radius R meeting at height H above the springing y0
	const rise = H - y0, R = (rise * rise + L * L) / (2 * L)
	const yAt = l => y0 + Math.sqrt(Math.max(0, R * R - (Math.abs(l) + R - L) ** 2))
	const pos = [], push = (...v) => { for (const p of v) pos.push(...p) }
	const pt = (l, w, y) => { const [x, z] = at(f, l, w); return [x, y, z] }
	for (let i = 0; i < N; i++) {
		const la = -L + 2 * L * i / N, lb = -L + 2 * L * (i + 1) / N, ya = yAt(la), yb = yAt(lb)
		for (const w of [W, -W]) { // the broad faces, wound to face out
			const q = [pt(la, w, 0), pt(lb, w, 0), pt(lb, w, yb), pt(la, w, ya)]
			if (w > 0) push(q[0], q[2], q[1], q[0], q[3], q[2]); else push(q[0], q[1], q[2], q[0], q[2], q[3])
		}
		// the curved crown between them
		const a1 = pt(la, W, ya), b1 = pt(lb, W, yb), a2 = pt(la, -W, ya), b2 = pt(lb, -W, yb)
		push(a1, a2, b2, a1, b2, b1)
	}
	for (const [l, sg] of [[-L, -1], [L, 1]]) { // the narrow ends, up to the springing
		const q = [pt(l, W, 0), pt(l, -W, 0), pt(l, -W, y0), pt(l, W, y0)]
		if (sg > 0) push(q[0], q[1], q[2], q[0], q[2], q[3]); else push(q[0], q[2], q[1], q[0], q[3], q[2])
	}
	const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals()
	paint(g, s.col)
	const n = g.attributes.position.count, a = new Float32Array(n * 3)
	for (let i = 0; i < n; i++) a.set([st, H, s.fh || 4.5], i * 3)
	g.setAttribute('aS', new THREE.BufferAttribute(a, 3))
	facades.push(g)
	// entrance canopy on the broad face nearest the street
	const fr = front(f, s.front ?? 0), [cx, cz] = [f.c[0] + fr.n[0] * (fr.depth + 4), f.c[1] + fr.n[1] * (fr.depth + 4)]
	parts.push(paint(place(new THREE.BoxGeometry(18, 0.8, 9), cx, 7, cz, -Math.atan2(fr.t[1], fr.t[0])), 0x3a3634))
	for (const k of [-1, 1]) parts.push(paint(place(new THREE.CylinderGeometry(0.4, 0.4, 7, 8), cx + fr.t[0] * 7 * k + fr.n[0] * 3, 3.5, cz + fr.t[1] * 7 * k + fr.n[1] * 3), 0x3a3634))
}

// ---------- fountains (Fountains Square) and the Double Gates' towers ----------
function fountains(s, proj, parts) {
	const P = openRing(s.ring).map(([lon, lat]) => proj(lon, lat))
	const f = frame(P), spots = []
	for (let l = -0.7; l <= 0.71; l += 0.35) for (const w of [-0.3, 0.3]) {
		const p = at(f, f.L * l, f.W * w * (Math.abs(l) > 0.5 ? 0 : 1))
		if (pointInRing(p, P) && !spots.some(q => Math.hypot(q[0] - p[0], q[1] - p[1]) < 18)) spots.push(p)
	}
	for (const [x, z] of spots) {
		parts.push(paint(place(new THREE.CylinderGeometry(4.6, 4.8, 0.7, 28), x, 0.35, z), 0xb9a98a))
		parts.push(paint(place(new THREE.CylinderGeometry(3.4, 3.8, 1.1, 24), x, 0.9, z), 0xc8b996))
		parts.push(paint(place(new THREE.CylinderGeometry(1.4, 1.8, 1.6, 16), x, 1.9, z), 0xc8b996))
	}
	return spots
}

// buildings re-modelled here, keyed by their first vertex (for the OSM extrusion filter)
const key = r => r[0][0].toFixed(6) + ',' + r[0][1].toFixed(6)
export function sightBuildingKeys(doc) {
	const k = new Set()
	for (const s of doc.sights || []) for (const b of s.b) k.add(key(b.r))
	return k
}
export const sightKey = b => key(b.r)

export function buildSightDetail(doc, proj, uNight, stoneMat) {
	const group = new THREE.Group(), uTime = { value: 0 }
	const facades = [], parts = [], stone = [], flames = [], jets = []
	for (const s of doc.sights || []) {
		const st = STYLE[s.style]
		if (s.style === 'stadium') { stadium(s, proj, facades, parts); continue }
		if (s.style === 'fountains') { jets.push(...fountains(s, proj, parts)); continue }
		if (s.style === 'gate-towers') continue // the Double Gates are drawn with the Old City wall (cityDetail.mjs)
		for (const b of s.b) {
			const P = openRing(b.r).map(([lon, lat]) => proj(lon, lat))
			if (s.style === 'pavilion') { flames.push(pavilion(P, parts)); continue }
			if (s.style === 'ogive') { ogive(s, P, b.h, st, facades, parts); continue }
			extrude(b.r, b.i, b.h, b.mh, proj, s.col ?? 0xc0a27a, st, s.fh || 4, facades)
			if (s.style === 'classic') classicParts(s, P, b.h, parts)
			if (s.style === 'gothic') (s.id === 'palace-of-happiness' ? mukhtarovParts : gothicParts)(s, P, b.h, parts)
			if (s.style === 'stalinist') stalinistParts(s, P, b.h, parts)
			if (s.style === 'venetian') venetianParts(s, P, b.h, parts)
			if (s.terminal) terminalParts(s, P, b.h, parts)
		}
		// the Academy's nine-storey core rises from the wings' roofs
		if (s.style === 'academy' && s.core) { extrude(s.core, null, s.coreH, s.h, proj, s.col, st, s.fh, facades); academyParts(s, proj, parts) }
	}
	if (facades.length) {
		const m = new THREE.Mesh(merge(facades.map(g => g)), facadeMaterial(uNight, uTime))
		m.castShadow = m.receiveShadow = true; group.add(m)
	}
	if (stone.length) { const m = new THREE.Mesh(merge(stone), stoneMat); m.castShadow = m.receiveShadow = true; group.add(m) }
	if (parts.length) {
		const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.1 })
		mat.onBeforeCompile = sh => {
			sh.uniforms.uNight = uNight
			sh.fragmentShader = sh.fragmentShader
				.replace('#include <common>', '#include <common>\nuniform float uNight;')
				.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * 0.4 * uNight;')
		}
		mat.customProgramCacheKey = () => 'sightParts'
		const m = new THREE.Mesh(merge(parts), mat); m.castShadow = m.receiveShadow = true; group.add(m)
	}
	// animated: the eternal flame and the fountain jets (spray, translucent)
	const anim = []
	const flameMat = new THREE.MeshBasicMaterial({ color: 0xffa040, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending })
	for (const [x, z] of flames) {
		for (let k = 0; k < 3; k++) {
			const m = new THREE.Mesh(new THREE.ConeGeometry(0.9 - k * 0.2, 3.2 - k * 0.6, 10, 1, true), flameMat)
			m.position.set(x, 2.2 + 1.6, z); group.add(m); anim.push(t => { const s = 1 + 0.18 * Math.sin(t * (9 + k * 3) + k); m.scale.set(1 / Math.sqrt(s), s, 1 / Math.sqrt(s)); m.rotation.y = t * (1 + k) })
		}
		const light = new THREE.PointLight(0xff9a3c, 0, 30, 2); light.position.set(x, 4, z); group.add(light)
		anim.push((t, night) => { light.intensity = (2 + 0.4 * Math.sin(t * 13)) * 40 * (0.2 + night) })
	}
	const jetMat = new THREE.MeshStandardMaterial({ color: 0xe8f4ff, transparent: true, opacity: 0.6, roughness: 0.1, depthWrite: false })
	const waterMat = new THREE.MeshStandardMaterial({ color: 0x3f7f9c, roughness: 0.05, metalness: 0.3 })
	jets.forEach(([x, z], i) => {
		const pool = new THREE.Mesh(new THREE.CylinderGeometry(3.3, 3.3, 0.1, 24), waterMat); pool.position.set(x, 1.4, z); group.add(pool)
		const jet = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.9, 1, 10, 1, true), jetMat); group.add(jet)
		const crown = new THREE.Mesh(new THREE.SphereGeometry(1.4, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), jetMat); group.add(crown)
		anim.push(t => {
			const h = 4.5 + 1.2 * Math.sin(t * 0.9 + i * 1.7)
			jet.scale.set(1, h, 1); jet.position.set(x, 2.7 + h / 2, z)
			crown.position.set(x, 2.7 + h - 0.6, z); crown.scale.set(1, 1.3, 1)
		})
	})
	const t0 = performance.now()
	return {
		group,
		update() { const t = (performance.now() - t0) / 1000; uTime.value = t; for (const a of anim) a(t, uNight.value) },
	}
}
