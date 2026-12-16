// Night layers: street lights from the OSM road network, and the Flame Towers with their LED fire facade.
import * as THREE from 'three'

// ---------- street lights ----------
// rank 0 motorway/trunk, 1 primary, 2 secondary/tertiary, 3 residential
const RANK_GLOW = [1.0, 0.85, 0.6, 0.3]
const LAMP_SPACING = [26, 30, 34, 46]
const SODIUM = new THREE.Color(1.0, 0.56, 0.22), LED = new THREE.Color(1.0, 0.86, 0.66)

// lamp heads: soft additive sprites, world-sized but never smaller than ~1.6 px so the grid survives at altitude
function lampHeadMaterial(uNight) {
	return new THREE.ShaderMaterial({
		uniforms: { uNight, uScale: { value: 400 } },
		vertexShader: `
			#include <common>
			#include <logdepthbuf_pars_vertex>
			attribute float size; attribute vec3 color; varying vec3 vCol; varying float vFade;
			uniform float uScale;
			void main() {
				vCol = color;
				vec4 mv = modelViewMatrix * vec4(position, 1.0);
				gl_Position = projectionMatrix * mv;
				gl_PointSize = max(size * uScale / -mv.z, 1.6);
				// distant lamps pile up into a solid band at the horizon: thin them out with distance
				vFade = clamp(1.0 - (-mv.z - 4000.0) / 14000.0, 0.12, 1.0);
				#include <logdepthbuf_vertex>
			}`,
		fragmentShader: `
			#include <common>
			#include <logdepthbuf_pars_fragment>
			uniform float uNight; varying vec3 vCol; varying float vFade;
			void main() {
				#include <logdepthbuf_fragment>
				float d = length(gl_PointCoord - 0.5) * 2.0;
				float a = smoothstep(1.0, 0.0, d); a *= a;
				float core = smoothstep(0.35, 0.0, d);
				gl_FragColor = vec4(vCol * (a * 1.4 + core * 2.2) * uNight * vFade, 1.0);
			}`,
		transparent: true, blending: THREE.AdditiveBlending, depthWrite: false
	})
}

// lamp heads for lamps placed elsewhere (parks, the seaside promenade): spots [x, y, z] in scene metres,
// y at the lantern; warm white LED, a little brighter on the promenade (`bright` per spot)
export function buildLampHeads(spots, uNight) {
	const pp = [], pc = [], ps = []
	for (const [x, y, z, bright = 0] of spots) {
		const j = 0.8 + 0.4 * bright
		pp.push(x, y, z); pc.push(LED.r * j, LED.g * j, LED.b * j); ps.push(5 + 6 * bright)
	}
	const g = new THREE.BufferGeometry()
	g.setAttribute('position', new THREE.Float32BufferAttribute(pp, 3))
	g.setAttribute('color', new THREE.Float32BufferAttribute(pc, 3))
	g.setAttribute('size', new THREE.Float32BufferAttribute(ps, 1))
	const mat = lampHeadMaterial(uNight), points = new THREE.Points(g, mat)
	points.renderOrder = 2
	points.frustumCulled = false
	return {
		points,
		update(night, viewportHeight) { mat.uniforms.uScale.value = viewportHeight / 2; points.visible = night > 0.01 },
	}
}

export function buildStreetLights(doc, proj, uNight, elev = null) {
	const group = new THREE.Group()
	const lp = [], lc = [], pp = [], pc = [], ps = []
	let seed = 1
	const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
	for (const r of doc.roads) {
		const P = r.p.map(([lon, lat]) => proj(lon, lat))
		const E = elev?.of(r) // bridges and ramps: lamps ride the deck
		let u0 = 0
		const base = r.k <= 1 ? SODIUM : LED
		const g = RANK_GLOW[r.k]
		const spacing = LAMP_SPACING[r.k]
		let carry = rnd() * spacing
		for (let i = 1; i < P.length; i++) {
			const [x1, z1] = P[i - 1], [x2, z2] = P[i]
			lp.push(x1, 0.6, z1, x2, 0.6, z2)
			lc.push(base.r * g, base.g * g, base.b * g, base.r * g, base.g * g, base.b * g)
			const L = Math.hypot(x2 - x1, z2 - z1)
			let d = carry
			while (d < L) {
				const t = d / L
				pp.push(x1 + (x2 - x1) * t, 7 + (E ? E.h(u0 + d) : 0), z1 + (z2 - z1) * t)
				const j = 0.85 + rnd() * 0.3
				pc.push(base.r * j, base.g * j, base.b * j)
				ps.push(r.k <= 1 ? 14 : r.k === 2 ? 11 : 8)
				d += spacing
			}
			carry = d - L
			u0 += L
		}
	}
	// glowing road surface
	const lg = new THREE.BufferGeometry()
	lg.setAttribute('position', new THREE.Float32BufferAttribute(lp, 3))
	lg.setAttribute('color', new THREE.Float32BufferAttribute(lc, 3))
	const roadMat = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0 })
	const roadLines = new THREE.LineSegments(lg, roadMat)
	roadLines.renderOrder = 1
	group.add(roadLines)

	// lamp heads
	const pg = new THREE.BufferGeometry()
	pg.setAttribute('position', new THREE.Float32BufferAttribute(pp, 3))
	pg.setAttribute('color', new THREE.Float32BufferAttribute(pc, 3))
	pg.setAttribute('size', new THREE.Float32BufferAttribute(ps, 1))
	const lampMat = lampHeadMaterial(uNight)
	const lamps = new THREE.Points(pg, lampMat)
	lamps.renderOrder = 2
	lamps.frustumCulled = false
	group.add(lamps)

	return {
		group,
		count: pp.length / 3,
		update(night, viewportHeight) {
			roadMat.opacity = 0.03 + 0.42 * night
			lampMat.uniforms.uScale.value = viewportHeight / 2
			lamps.visible = night > 0.01
		}
	}
}

// ---------- Flame Towers ----------
const NOISE = `
	float fhash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
	float vnoise(vec2 p) {
		vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
		return mix(mix(fhash(i), fhash(i + vec2(1, 0)), f.x), mix(fhash(i + vec2(0, 1)), fhash(i + vec2(1, 1)), f.x), f.y);
	}
	float fbm(vec2 p) { float v = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { v += a * vnoise(p); p *= 2.03; a *= 0.5; } return v; }
`

// The Flame Towers' LED show, as an emissive term over vT (0..1 up the tower), vU (0..1 round it) and
// vP (metres round, metres up, perimeter, height); used on the lofted towers and on a downloaded model
const FLAME_SHOW = `				{
					// The LED show cycles (60 s here) like the real one: fire, the national flag waving across
					// the towers, then water filling them up, and back to fire.
					float ph = mod(uTime, 60.0);
					float wFlag = smoothstep(37.0, 39.0, ph) * (1.0 - smoothstep(50.0, 52.0, ph));
					float wWater = smoothstep(50.0, 52.0, ph) * (1.0 - smoothstep(58.0, 60.0, ph));
					float wFire = 1.0 - wFlag - wWater;
					// rising fire: domain-warped fbm scrolling upward, thinning toward the tip
					vec2 q = vec2(vU * 14.0, vT * 4.0 - uTime * 1.1);
					float w = fbm(q * 0.8 + vec2(0.0, -uTime * 0.35));
					float n = fbm(q + vec2(w * 1.6, 0.0));
					float flame = smoothstep(0.32, 0.78, n * 1.15 + 0.32 - vT * 0.62);
					vec3 fc = mix(vec3(0.85, 0.05, 0.0), vec3(1.0, 0.45, 0.04), smoothstep(0.2, 0.8, flame));
					fc = mix(fc, vec3(1.0, 0.8, 0.35), smoothstep(0.88, 1.0, flame));
					vec3 fire = fc * flame + vec3(0.9, 0.2, 0.02) * 0.06 * (1.0 - vT);
					// flag: blue, red and green bands rippling across, the crescent and star on the red band
					// facing two ways round each tower
					float wave = 2.2 * sin(vP.x * 0.12 - uTime * 2.4) + 1.2 * sin(vP.x * 0.05 - uTime * 1.3);
					float fy = vP.y + wave, H = vP.w;
					float b0 = H * 0.08, b1 = H * 0.32, b2 = H * 0.56;
					vec3 flagC = fy < b0 ? vec3(0.0) : fy < b1 ? vec3(0.05, 0.45, 0.04) : fy < b2 ? vec3(0.85, 0.02, 0.04) : fy < H * 0.8 ? vec3(0.0, 0.32, 0.85) : vec3(0.0);
					float perim = vP.z;
					vec2 e = vec2(mod(vP.x, perim * 0.5) - perim * 0.25, fy - (b1 + b2) * 0.5);
					float cres = step(length(e), H * 0.07) * step(H * 0.058, length(e - vec2(H * 0.02, 0.0)));
					vec2 sp = e - vec2(H * 0.07, 0.0);
					float ang = atan(sp.y, sp.x), rr = length(sp);
					float star = step(rr, H * 0.03 * mix(0.5, 1.0, pow(abs(cos(ang * 4.0)), 4.0)));
					flagC = mix(flagC, vec3(1.0), clamp(cres + star, 0.0, 1.0) * step(b1, fy) * step(fy, b2));
					// water filling the towers, with a rippling surface and caustics under it
					float lvl = clamp((ph - 51.0) / 7.0, 0.0, 1.0) * 1.1 - 0.05;
					float surf = lvl + 0.015 * sin(vU * 60.0 - uTime * 3.0);
					float under = step(vT, surf);
					float caus = fbm(vec2(vU * 30.0, vT * 12.0 - uTime * 0.6));
					vec3 water = under * mix(vec3(0.0, 0.18, 0.55), vec3(0.2, 0.65, 1.0), smoothstep(0.4, 0.8, caus))
						+ vec3(0.8, 0.95, 1.0) * smoothstep(0.012, 0.0, abs(vT - surf));
					// LED pixel grid, faded so it does not shimmer at distance
					float led = step(0.18, fract(vU * 260.0)) * step(0.18, fract(vT * 70.0));
					vec3 show = fire * wFire + flagC * 0.75 * wFlag + water * wWater;
					totalEmissiveRadiance += show * mix(1.0, led, 0.3) * uNight * 1.6;
				}
`

// Loft the real OSM footprint up to a flame tip: each level is the footprint scaled toward an anchor
// pulled slightly toward the trio's centre, so the inner faces stay upright and the outer faces curve in.
function flameAnchor(P, C, groupCentre) {
	let near = P[0], nd = Infinity
	for (const p of P) { const d = Math.hypot(p[0] - groupCentre[0], p[1] - groupCentre[1]); if (d < nd) { nd = d; near = p } }
	return [near[0] + (C[0] - near[0]) * 0.3, near[1] + (C[1] - near[1]) * 0.3]
}

// width of a Flame Tower at height t (0..1) relative to its footprint: full width with a slight
// swell up to half height, then a pointed arch to the tip (from photos of the towers)
export function flameProfile(t) {
	const T0 = 0.52
	if (t <= T0) return 1 + 0.045 * Math.sin((t / T0) * Math.PI * 0.5)
	const u = (t - T0) / (1 - T0)
	return Math.max(1.045 * Math.pow(1 - u * u, 0.7), 0.003)
}

// smooth the footprint polygon into n points (closed centripetal Catmull-Rom)
function smoothRing(P, n) {
	const c = new THREE.CatmullRomCurve3(P.map(([x, z]) => new THREE.Vector3(x, 0, z)), true, 'centripetal')
	return c.getSpacedPoints(n).slice(0, n).map(v => [v.x, v.z])
}

// tip of each Flame Tower in world space (for its aviation light), same geometry as buildFlameTowers
export function flameTips(towers, proj) {
	const Ps = towers.map(b => b.r.slice(0, -1).map(([lon, lat]) => proj(lon, lat)))
	const cents = Ps.map(P => P.reduce((a, p) => [a[0] + p[0] / P.length, a[1] + p[1] / P.length], [0, 0]))
	const G = cents.reduce((a, c) => [a[0] + c[0] / cents.length, a[1] + c[1] / cents.length], [0, 0])
	return towers.map((b, i) => { const A = flameAnchor(Ps[i], cents[i], G); return new THREE.Vector3(A[0], b.h * 1.05 + 1, A[1]) })
}

function flameGeometry(ring, H, groupCentre, proj, skirt = 0) {
	let P = ring.slice(0, -1).map(([lon, lat]) => proj(lon, lat))
	const C = P.reduce((a, p) => [a[0] + p[0] / P.length, a[1] + p[1] / P.length], [0, 0])
	// The flame's tip sits above the side facing the other two towers: that face rises almost sheer
	// and the outer face sweeps in to meet it. Anchor = footprint vertex nearest the group centre,
	// pulled a little back toward the tower's own centre so the tip isn't a knife edge.
	const A = flameAnchor(P, C, groupCentre)
	P = smoothRing(P, 96)
	// perimeter parameter for the facade pattern
	const per = [0]
	for (let j = 1; j <= P.length; j++) { const a = P[j - 1], b = P[j % P.length]; per.push(per[j - 1] + Math.hypot(b[0] - a[0], b[1] - a[1])) }
	const perim = per[P.length]
	const LV = 90, n = P.length + 1
	const pos = [], aT = [], aU = [], aP = [], idx = []
	for (let i = 0; i <= LV; i++) {
		const t = i / LV
		const s = flameProfile(t)
		for (let j = 0; j < n; j++) {
			const p = P[j % P.length]
			pos.push(A[0] + (p[0] - A[0]) * s, i ? t * H : -skirt, A[1] + (p[1] - A[1]) * s)
			aT.push(t); aU.push(per[j] / perim); aP.push(per[j], t * H, perim, H)
		}
		if (i) for (let j = 0; j < n - 1; j++) {
			const a = (i - 1) * n + j, b = a + 1, c = i * n + j, d = c + 1
			idx.push(a, c, b, b, c, d)
		}
	}
	const g = new THREE.BufferGeometry()
	g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
	g.setAttribute('aT', new THREE.Float32BufferAttribute(aT, 1))
	g.setAttribute('aU', new THREE.Float32BufferAttribute(aU, 1))
	g.setAttribute('aP', new THREE.Float32BufferAttribute(aP, 4)) // metres round the perimeter, metres up, perimeter, height
	g.setIndex(idx)
	g.computeVertexNormals()
	// orient faces outward whatever the footprint winding
	const area = P.reduce((s, p, k) => { const q = P[(k + 1) % P.length]; return s + p[0] * q[1] - q[0] * p[1] }, 0)
	if (area < 0) { const ix = g.index.array; for (let k = 0; k < ix.length; k += 3) { const tmp = ix[k + 1]; ix[k + 1] = ix[k + 2]; ix[k + 2] = tmp } g.computeVertexNormals() }
	return g
}

export function isFlameTower(b) {
	if (b.h < 150) return false
	const [lon, lat] = b.r[0]
	return Math.abs(lon - 49.8264) < 0.002 && Math.abs(lat - 40.3600) < 0.0015
}

// a downloaded model of the three towers: each vertex gets the tower it belongs to (nearest OSM footprint),
// its height up that tower (from the model's own base and tip) and its place round it, so the LED show runs
// over the model's surfaces. Returns the tip of each tower in world space (for its aviation light), in the
// order of `towers`.
export function flameShowOnModel(model, towers, proj, uNight, uTime) {
	model.updateMatrixWorld(true)
	const T = towers.map(b => {
		const P = b.r.slice(0, -1).map(([lon, lat]) => proj(lon, lat))
		const c = P.reduce((a, p) => [a[0] + p[0] / P.length, a[1] + p[1] / P.length], [0, 0])
		let per = 0; for (let i = 0; i < P.length; i++) { const a = P[i], q = P[(i + 1) % P.length]; per += Math.hypot(q[0] - a[0], q[1] - a[1]) }
		return { c, per: per * 1.05, lo: Infinity, hi: -Infinity, tip: new THREE.Vector3() }
	})
	const v = new THREE.Vector3(), meshes = []
	const near = (x, z) => { let b = 0, bd = Infinity; T.forEach((t, j) => { const d = (x - t.c[0]) ** 2 + (z - t.c[1]) ** 2; if (d < bd) { bd = d; b = j } }); return b }
	model.traverse(o => { if (o.isMesh && o.geometry.attributes.position) meshes.push(o) })
	// pass 1: each tower's base and tip
	for (const o of meshes) {
		const P = o.geometry.attributes.position
		for (let i = 0; i < P.count; i++) {
			v.fromBufferAttribute(P, i).applyMatrix4(o.matrixWorld)
			const t = T[near(v.x, v.z)]
			if (v.y < t.lo) t.lo = v.y
			if (v.y > t.hi) { t.hi = v.y; t.tip.copy(v) }
		}
	}
	// pass 2: the show's coordinates
	for (const o of meshes) {
		const P = o.geometry.attributes.position, n = P.count
		const aT = new Float32Array(n), aU = new Float32Array(n), aP = new Float32Array(n * 4)
		for (let i = 0; i < n; i++) {
			v.fromBufferAttribute(P, i).applyMatrix4(o.matrixWorld)
			const t = T[near(v.x, v.z)], H = Math.max(t.hi - t.lo, 1), y = v.y - t.lo
			const u = Math.atan2(v.z - t.c[1], v.x - t.c[0]) / (2 * Math.PI) + 0.5
			aT[i] = y / H; aU[i] = u
			aP.set([u * t.per, y, t.per, H], i * 4)
		}
		o.geometry.setAttribute('aT', new THREE.BufferAttribute(aT, 1))
		o.geometry.setAttribute('aU', new THREE.BufferAttribute(aU, 1))
		o.geometry.setAttribute('aP', new THREE.BufferAttribute(aP, 4))
	}
	// its own surfaces are a flat swatch: the lofted towers' glass and LED show instead
	const glass = flameGlass(uNight, uTime)
	glass.side = THREE.DoubleSide // SketchUp faces come either way round
	for (const o of meshes) { o.material = glass; o.castShadow = o.receiveShadow = true }
	return T.map(t => t.tip.clone().setY(t.hi + 1))
}

// the towers' material: reflective blue curtain wall (floor lines, mullions, the dark plant band) by day and
// the LED show at night, over the aT / aU / aP the geometry carries
export function flameGlass(uNight, uTime) {
	const mat = new THREE.MeshStandardMaterial({ color: 0x4a6684, metalness: 0.75, roughness: 0.1, envMapIntensity: 1.0 })
	mat.onBeforeCompile = sh => {
		sh.uniforms.uNight = uNight
		sh.uniforms.uTime = uTime
		sh.vertexShader = sh.vertexShader
			.replace('#include <common>', '#include <common>\nattribute float aT; attribute float aU; attribute vec4 aP; varying float vT; varying float vU; varying vec4 vP;')
			.replace('#include <begin_vertex>', '#include <begin_vertex>\nvT = aT; vU = aU; vP = aP;')
		sh.fragmentShader = sh.fragmentShader
			.replace('#include <common>', '#include <common>\nuniform float uNight; uniform float uTime; varying float vT; varying float vU; varying vec4 vP;\n' + NOISE)
			.replace('#include <color_fragment>', `#include <color_fragment>
				{
					// reflective curtain wall by day: faint floor lines, fine mullions, and the dark
					// plant-room band near the top that is visible on all three towers
					float fl = fract(vT * 44.0);
					float band = smoothstep(0.86, 0.9, fl) * (1.0 - smoothstep(0.96, 1.0, fl));
					float mull = step(0.94, fract(vU * 140.0));
					diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.32, 0.38, 0.44), band * 0.25);
					diffuseColor.rgb *= 1.0 + 0.18 * mull;
					float crown = smoothstep(0.815, 0.82, vT) * (1.0 - smoothstep(0.835, 0.84, vT));
					diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.04, 0.05, 0.06), crown);
				}`)
			.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n' + FLAME_SHOW)
	}
	return mat
}

// skirt: the towers' walls reach this far below their base (down the podium's lower terraces)
export function buildFlameTowers(towers, proj, uNight, uTime, { skirt = 0 } = {}) {
	const cents = towers.map(b => {
		const P = b.r.slice(0, -1).map(([lon, lat]) => proj(lon, lat))
		return P.reduce((a, p) => [a[0] + p[0] / P.length, a[1] + p[1] / P.length], [0, 0])
	})
	const G = cents.reduce((a, c) => [a[0] + c[0] / cents.length, a[1] + c[1] / cents.length], [0, 0])
	const mat = flameGlass(uNight, uTime)
	const group = new THREE.Group()
	towers.forEach(b => {
		const m = new THREE.Mesh(flameGeometry(b.r, b.h * 1.05, G, proj, skirt), mat)
		m.castShadow = true; m.receiveShadow = true
		group.add(m)
	})
	return { group, material: mat }
}
