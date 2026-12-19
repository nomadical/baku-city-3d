// Landmarks: hand-made models placed on real OSM positions/footprints (data/landmarks.json):
// TV Tower, National Flag Square flagpole + flag, Baku Eye, Crystal Hall LED facade,
// Heydar Aliyev Center shell, and blinking aviation lights on tall buildings.
import { isFlameTower, flameTips, flameShowOnModel } from './nightLayers.mjs?v=12'
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { terrainMode } from './terrain.mjs?v=7'
import { bahramovStadium, ganjlikMall } from './stadiumMall.mjs?v=6'
import { flamePodium, podiumTop } from './flamePodium.mjs?v=1'
import { denizMall } from './denizMall.mjs?v=2'
import { conventionCenter } from './conventionCenter.mjs?v=3'
import { heydarMosque } from './heydarMosque.mjs?v=2'
import { tazaPir, jumaMosque, bibiHeybat } from './mosques.mjs?v=1'
import { gymnasticsArena } from './arenas.mjs?v=1'
import { loadGLB, solidify, cityLike, placeModel, mergeByMaterial, atlasModel, atlasPending, joinAtlases, singlePass } from './glb.mjs?v=18'
import { flagSquare, FLAG_BASE } from './flagSquare.mjs?v=4'
import { hilton, parkBulvar } from './boulevard.mjs?v=4'

const DEG = Math.PI / 180

function pointInRing([x, y], ring) {
	let inside = false
	for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
		const [xi, yi] = ring[i], [xj, yj] = ring[j]
		if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
	}
	return inside
}
const ringCentroid = r => {
	const n = r.length - 1
	return r.slice(0, n).reduce((a, p) => [a[0] + p[0] / n, a[1] + p[1] / n], [0, 0])
}

// buildings whose generic extrusion is replaced by a landmark model
export function makeLandmarkFilter(doc) {
	const rings = [doc.crystalHall, doc.heydarAliyevCenter, doc.crescent, doc.maidenTower, doc.socarTower, doc.bahramovStadium, doc.ganjlikMall, doc.denizMall, doc.conventionCenter, doc.hilton, doc.parkBulvar, doc.tazaPir, doc.jumaMosque, doc.bibiHeybat, doc.gymnasticsArena, doc.oldStation, ...(doc.warehouse || []).flatMap(w => (w.rings || [w.ring]).map(ring => ({ ring }))), doc.heydarMosque && doc.heydarMosque, doc.heydarMosque && { ring: doc.heydarMosque.dome }, doc.flagSquare, doc.flamePodium, doc.flamePodium && { ring: doc.flamePodium.north }, ...(doc.portBaku || [])].filter(Boolean).map(x => x.ring)
	// the residence comb is matched by its exact outline: the mall interlocking with it has its centroid inside
	const res = doc.portBakuResidence && doc.portBakuResidence.ring
	const isRes = b => res && b.r.length === res.length && b.r[0][0] === res[0][0] && b.r[0][1] === res[0][1]
	// the flag square's platform takes every building it overlaps (its pavilions and stair towers)
	// (and those right round it: the outline grown by 12 %, as scripts/drop_temporary.mjs does for GBA)
	const fr = doc.flagSquare && doc.flagSquare.ring, fc = fr && ringCentroid(fr)
	const flag = fr && fr.map(([x, y]) => [fc[0] + (x - fc[0]) * 1.12, fc[1] + (y - fc[1]) * 1.12])
	// the blocks a copy of a 3D Warehouse block model stands on (data/block_reuse.json), by their first vertex
	const copies = new Set((doc.blockReuse || []).map(c => c.key))
	return b => isRes(b) || copies.has(`${b.r[0][0]},${b.r[0][1]}`) || rings.some(r => pointInRing(ringCentroid(b.r), r)) || !!flag && b.r.some(p => pointInRing(p, flag))
}

// ---------- Port Baku Residences: three slabs stepping up in terraces ----------
// Returns stacked parts [{ P, mh, h }] (projected open rings) for the city's building writer: first the
// whole comb as a podium, then per prong one band per terrace, each a little shorter towards the
// avenue, up to the full height at the back. Bands are drawn by BuildingWriter.terraceBand (a glazed
// core behind a stone balcony slab on every floor), so all heights sit on the facade's 3.6 m floor grid.
const FLOOR = 3.6
export function terracedResidence(spec, proj) {
	const V = spec.ring.slice(0, -1).map(([lon, lat]) => proj(lon, lat))
	const sub = (a, b) => [a[0] - b[0], a[1] - b[1]], dot = (a, b) => a[0] * b[0] + a[1] * b[1]
	const unit = a => { const l = Math.hypot(a[0], a[1]); return [a[0] / l, a[1] / l] }
	const cross = (a, b) => a[0] * b[1] - a[1] * b[0]
	const B0 = V[spec.back[0]], Bd = sub(V[spec.back[1]], B0)
	const toBack = (p, d) => cross(sub(B0, p), Bd) / cross(d, Bd) // distance along unit d from p to the rear edge
	const grid = y => Math.round(y / FLOOR) * FLOOR
	const podium = grid(spec.podium)
	const parts = [{ P: V, mh: 0, h: podium }]
	spec.prongs.forEach(([ia, ib, ja, jb], i) => {
		const a = V[ia], b = V[ib], da = unit(sub(V[ja], a)), db = unit(sub(V[jb], b))
		const u = unit([da[0] + db[0], da[1] + db[1]]), ca = dot(da, u), cb = dot(db, u)
		const L = Math.min(toBack(a, da) * ca, toBack(b, db) * cb) // along the prong's axis
		const at = d => [[a[0] + da[0] * d / ca, a[1] + da[1] * d / ca], [b[0] + db[0] * d / cb, b[1] + db[1] * d / cb]]
		const [a1, b1] = [[a[0] + da[0] * toBack(a, da), a[1] + da[1] * toBack(a, da)], [b[0] + db[0] * toBack(b, db), b[1] + db[1] * toBack(b, db)]]
		const H = grid(spec.heights[i]), h0 = podium + 4 * FLOOR, step = 3 * FLOOR
		const n = Math.ceil((H - h0) / step), zone = L * 0.55
		let base = podium
		for (let k = 0; k <= n; k++) {
			const d = zone * k / n, h = k === n ? H : h0 + k * step
			const [pa, pb] = at(d)
			parts.push({ P: [pa, pb, b1, a1], mh: base, h })
			base = h
		}
	})
	return parts
}

// ---------- Maiden Tower: geometry from the Maiden Tower simulator ----------
// Drum, buttress, raised entrance and window slits as built by Ramin Nəsrəddinzadə's
// maiden-tower-simulator (Apache-2.0 / data CC BY 4.0), packed by scripts/build_maiden_tower.ts.
// Loaded asynchronously; the mesh joins the group when it arrives.
function maidenTower(spec, proj, uNight, url) {
	const holder = new THREE.Group()
	const [x, z] = proj(spec.at[0], spec.at[1])
	holder.position.set(x, 0, z)
	// Stone: a port of the simulator's own masonry material (src/shaders/masonryMaterial.ts) with its
	// measured colours and the values its app runs the exterior at: 0.35 m courses on ~2 cm gypsum beds,
	// colour drift, diamond tooling fading in with height. Local coordinates stand in for its world
	// ones (the tower sits at its origin there); its y = 0 is the first floor, 2 m above the street.
	const mat = new THREE.MeshStandardMaterial({ color: 0xaa906d, roughness: 0.92, metalness: 0 })
	// graded to the photos: a warm grey limestone, not the orange tan the simulator's grade gave here
	const uGrade = { value: new THREE.Vector3(0.41, 0.42, 0.44) }
	mat.onBeforeCompile = sh => {
		sh.uniforms.uNight = uNight
		sh.uniforms.uGrade = uGrade
		sh.vertexShader = sh.vertexShader
			.replace('#include <common>', '#include <common>\nvarying vec3 vLP; varying vec3 vLN;')
			.replace('#include <begin_vertex>', '#include <begin_vertex>\nvLP = position + vec3(0.0, -2.0, 0.0); vLN = normal;')
		sh.fragmentShader = sh.fragmentShader
			.replace('#include <common>', `#include <common>
				uniform float uNight; uniform vec3 uGrade; varying vec3 vLP; varying vec3 vLN;
				float mHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
				float mNoise(vec2 p) { vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
					return mix(mix(mHash(i), mHash(i + vec2(1.0, 0.0)), u.x), mix(mHash(i + vec2(0.0, 1.0)), mHash(i + vec2(1.0, 1.0)), u.x), u.y); }`)
			.replace('#include <color_fragment>', `#include <color_fragment>
				{
					const vec3 uLight = vec3(0.4020, 0.2789, 0.1529);  // #aa906d, linear
					const vec3 uMortar = vec3(0.2270, 0.1384, 0.0612); // #836846, linear
					float period = 0.35;
					float t = fract(vLP.y / period);
					float joint = clamp(0.022 / period, 0.004, 0.5);
					float band = smoothstep(0.0, joint, t);
					float faceness = 1.0 - smoothstep(0.55, 0.92, abs(normalize(vLN).y));
					band = mix(1.0, band, faceness);
					float around = atan(vLP.z, vLP.x) * 3.0;
					float up = vLP.y;
					float d1 = abs(fract((around + up) * 2.2) - 0.5) * 2.0;
					float d2 = abs(fract((around - up) * 2.2) - 0.5) * 2.0;
					float diamond = min(d1, d2);
					float heightT = clamp(vLP.y / 29.5, 0.0, 1.0);
					float diamondAmount = 0.6 * heightT * heightT * faceness;
					float drift = mNoise(vec2(around * 2.0, up * 1.7)) - 0.5;
					vec3 stone = mix(uMortar, uLight, band);
					stone *= 1.0 + drift * 0.12;
					stone *= 1.0 - diamondAmount * 0.28 * (1.0 - diamond);
					// weathering, as the photos show it: broad lighter and darker patches, grime streaks
					// running down from the courses, a darker foot where the street splashes it
					float blot = mNoise(vec2(around * 0.55, up * 0.22)) - 0.5;
					float streak = mNoise(vec2(around * 9.0, up * 0.07));
					stone *= 1.0 + blot * 0.42 + (mNoise(vec2(around * 2.4, up * 0.9)) - 0.5) * 0.18;
					stone *= 1.0 - 0.26 * smoothstep(0.5, 0.85, streak) * faceness;
					stone *= mix(0.78, 1.0, smoothstep(0.0, 3.5, up));
					// each course juts over the one below: the underside of every rib lies in its own shadow,
					// which reads in flat overcast light too (the bulge in the normal only shows in sun);
					// strong on the upper drum, faint on the rubble base, faded where a course is under ~2 px
					float ribAmt = mix(0.3, 1.0, smoothstep(6.0, 11.0, vLP.y)) * faceness * (1.0 - smoothstep(0.25, 0.6, fwidth(vLP.y / period)));
					stone *= mix(1.0, mix(0.62, 1.0, smoothstep(0.0, 0.6, t)), ribAmt);
					// the cut openings (slit windows, the entrance) look into a hollow shell: its inner face and
					// the reveals go dark, so the slits read as slits; not on the roof, whose parapet faces in
					float rr = length(vLP.xz);
					float radial = dot(vLN.xz, vLP.xz / max(rr, 0.001));
					float below = 1.0 - step(25.5, vLP.y);
					float inward = smoothstep(-0.2, -0.6, radial) * below;
					float reveal = (1.0 - smoothstep(0.3, 0.55, abs(radial))) * (1.0 - smoothstep(7.4, 7.9, rr)) * (1.0 - step(0.7, abs(vLN.y))) * below;
					stone *= min(mix(1.0, 0.08, inward), mix(1.0, 0.4, reveal));
					diffuseColor.rgb *= stone / max(uLight, vec3(0.001));
					// calibrated against the simulator's render: this scene's cool sky and ambient light
					// lift and grey warm stone, so the albedo is taken down and warmed to land on the same tone
					diffuseColor.rgb *= uGrade;
				}`)
			.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
				{
					float cy = vLP.y / 0.35;
					float s = fract(cy) * 2.0 - 1.0;
					float face = 1.0 - smoothstep(0.55, 0.92, abs(normalize(vLN).y));
					float amp = mix(0.3, 1.0, smoothstep(6.0, 11.0, vLP.y)) * face * (1.0 - smoothstep(0.25, 0.6, fwidth(cy)));
					vec3 upV = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
					normal = normalize(normal + upV * s * amp);
				}`)
			.replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
				roughnessFactor = clamp(roughnessFactor + (1.0 - smoothstep(0.0, 0.28, fract(vLP.y / 0.35))) * 0.06, 0.0, 1.0);`)
			.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
				// floodlit from the ground at night: warm, fading upward
				totalEmissiveRadiance += vec3(1.0, 0.72, 0.42) * diffuseColor.rgb * (0.55 - 0.3 * clamp(vLP.y / 30.0, 0.0, 1.0)) * uNight;`)
	}
	fetch(url).then(r => r.arrayBuffer()).then(buf => {
		// 'MTW2': uint32 json length, json {parts}, then per part int16 positions (mm) and int8 normals
		const dv = new DataView(buf)
		if (String.fromCharCode(dv.getUint8(0), dv.getUint8(1), dv.getUint8(2), dv.getUint8(3)) !== 'MTW2') throw new Error('maiden_tower.bin: bad header')
		const jl = dv.getUint32(4, true)
		const { parts } = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, jl)))
		let off = 8 + jl
		const mats = new Map()
		const matFor = p => {
			if (p.kind === 'stone') return mat
			const key = [p.kind, p.color, p.metalness, p.roughness, p.opacity].join()
			if (!mats.has(key)) mats.set(key, new THREE.MeshStandardMaterial({
				color: p.color, metalness: p.metalness, roughness: p.roughness,
				...(p.kind === 'glass' ? { transparent: true, opacity: p.opacity, depthWrite: false, side: THREE.DoubleSide } : {})
			}))
			return mats.get(key)
		}
		for (const p of parts) {
			const n = p.n
			const P = new Int16Array(buf, off, n * 3); off += Math.ceil(n * 6 / 4) * 4
			const N = new Int8Array(buf, off, n * 3); off += Math.ceil(n * 3 / 4) * 4
			const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3)
			for (let i = 0; i < n * 3; i++) { pos[i] = P[i] / 1000; nor[i] = N[i] / 127 }
			const g = new THREE.BufferGeometry()
			g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
			g.setAttribute('normal', new THREE.BufferAttribute(nor, 3))
			const m = new THREE.Mesh(g, matFor(p))
			m.name = p.name
			m.castShadow = p.kind !== 'glass'; m.receiveShadow = true
			holder.add(m)
		}
		terrainMode(holder, 'off') // the holder is lifted onto the ground as a whole (index.html)
	}).catch(e => console.warn('Maiden Tower model not loaded:', e.message))
	holder.userData.uGrade = uGrade
	return holder
}

// ---------- TV Tower ----------
function tvTower(at, H, proj, uNight, uTime) {
	// radius profile (metres): flared base, tapering shaft, restaurant pod at ~175 m, antenna mast
	const prof = [[0, 16], [12, 12], [40, 8.5], [150, 6.5], [165, 7], [170, 17], [186, 18], [190, 12], [196, 5.5], [205, 4.2], [212, 2.2], [H, 0.5]]
	const pts = prof.map(([y, r]) => new THREE.Vector2(r, y))
	const g = new THREE.LatheGeometry(pts, 32)
	const mat = new THREE.MeshStandardMaterial({ color: 0xd9d6cf, roughness: 0.7, metalness: 0.05 })
	mat.onBeforeCompile = sh => {
		sh.uniforms.uNight = uNight
		sh.uniforms.uTime = uTime
		sh.vertexShader = sh.vertexShader
			.replace('#include <common>', '#include <common>\nvarying float vY;')
			.replace('#include <begin_vertex>', '#include <begin_vertex>\nvY = position.y;')
		sh.fragmentShader = sh.fragmentShader
			.replace('#include <common>', '#include <common>\nuniform float uNight; uniform float uTime; varying float vY;')
			.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
				{
					// LED rings up the shaft, colour slowly cycling; the pod glows warm
					float ring = step(0.82, fract(vY / 9.0)) * step(vY, 165.0);
					vec3 c = 0.5 + 0.5 * cos(6.2832 * (uTime * 0.03 + vY * 0.004 + vec3(0.0, 0.33, 0.67)));
					float pod = step(170.0, vY) * step(vY, 186.0);
					totalEmissiveRadiance += (c * ring * 1.6 + vec3(1.0, 0.75, 0.45) * pod * 0.9) * uNight;
				}`)
	}
	const m = new THREE.Mesh(g, mat)
	m.castShadow = true
	const [x, z] = proj(at[0], at[1])
	m.position.set(x, 0, z)
	return { mesh: m, top: new THREE.Vector3(x, H, z), extra: [new THREE.Vector3(x, 188, z)] }
}

// ---------- Parachute Tower (1936) on the boulevard: a 75 m steel lattice in the form of an oil derrick, the
// legs tapering from a ~10 m square base, braced in X panels; the LED display box (time, temperature) near
// the top, a small platform and a spire. Forms from photos; height from OSM.
function parachuteTower(spec, proj, uNight, uTime) {
	const H = spec.h || 75, TOP = H - 13, B = 5, T = 1.3, parts = []
	const half = y => B + (T - B) * Math.min(1, y / TOP)
	const strut = (a, b, r) => {
		const d = new THREE.Vector3().subVectors(b, a), g = new THREE.CylinderGeometry(r, r, d.length(), 5, 1)
		g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize()))
		g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2)
		parts.push(g)
	}
	const C = [[1, 1], [-1, 1], [-1, -1], [1, -1]], P = (i, y) => new THREE.Vector3(C[i % 4][0] * half(y), y, C[i % 4][1] * half(y))
	const levels = []; for (let y = 0; y < TOP - 0.1; y += 5.2) levels.push(y); levels.push(TOP)
	for (let k = 0; k < levels.length - 1; k++) {
		const y0 = levels[k], y1 = levels[k + 1]
		for (let i = 0; i < 4; i++) {
			strut(P(i, y0), P(i, y1), 0.32)            // leg
			strut(P(i, y1), P(i + 1, y1), 0.12)        // horizontal
			strut(P(i, y0), P(i + 1, y1), 0.08)        // X bracing on each face
			strut(P(i + 1, y0), P(i, y1), 0.08)
		}
	}
	// platform, spire
	const plat = new THREE.BoxGeometry(T * 2 + 2.4, 0.4, T * 2 + 2.4); plat.translate(0, TOP, 0); parts.push(plat)
	const spire = new THREE.CylinderGeometry(0.12, 0.45, H - TOP, 6); spire.translate(0, TOP + (H - TOP) / 2, 0); parts.push(spire)
	const g = mergeGeometries(parts.map(p => p.index ? p.toNonIndexed() : p))
	const steel = new THREE.MeshStandardMaterial({ color: 0x3a3f45, roughness: 0.55, metalness: 0.6 })
	const group = new THREE.Group()
	const m = new THREE.Mesh(g, steel); m.castShadow = true; group.add(m)
	// the display box: dark casing, amber LED faces lit at night and dimly by day
	const yb = TOP - 11, hb = half(yb) + 0.9
	const box = new THREE.BoxGeometry(hb * 2, 5, hb * 2); box.translate(0, yb, 0)
	const led = new THREE.MeshStandardMaterial({ color: 0x1b1d20, roughness: 0.4, metalness: 0.3, emissive: 0xffa030, emissiveIntensity: 0.25 })
	led.onBeforeCompile = sh => {
		sh.uniforms.uNight = uNight
		sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uNight;')
			.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= (1.0 - abs(vNormal.y)) * (0.15 + 3.0 * uNight);')
	}
	const bm = new THREE.Mesh(box, led); group.add(bm)
	const [x, z] = proj(spec.at[0], spec.at[1])
	group.position.set(x, 0, z)
	return { group, top: new THREE.Vector3(x, H, z) }
}

// ---------- flag of Azerbaijan on canvas ----------
function flagTexture() {
	const c = document.createElement('canvas')
	c.width = 512; c.height = 256
	const k = c.getContext('2d')
	;['#00b5e2', '#ef3340', '#509e2f'].forEach((col, i) => { k.fillStyle = col; k.fillRect(0, i * 256 / 3, 512, 256 / 3 + 1) })
	// crescent: white disc with a red disc cut in, then an 8-point star
	k.fillStyle = '#fff'; k.beginPath(); k.arc(238, 128, 30, 0, 2 * Math.PI); k.fill()
	k.fillStyle = '#ef3340'; k.beginPath(); k.arc(246, 128, 24.5, 0, 2 * Math.PI); k.fill()
	k.fillStyle = '#fff'; k.beginPath()
	for (let i = 0; i < 16; i++) {
		const r = i % 2 ? 6.5 : 15, a = (i * Math.PI) / 8
		k.lineTo(286 + r * Math.cos(a), 128 + r * Math.sin(a))
	}
	k.fill()
	const t = new THREE.CanvasTexture(c)
	t.colorSpace = THREE.SRGBColorSpace
	t.anisotropy = 4
	return t
}

function flagpole(spec, proj, uNight, uTime) {
	const group = new THREE.Group()
	const [x, z] = proj(spec.at[0], spec.at[1])
	const B = spec.base || 0 // standing on the square's plaza
	const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 1.8, spec.h, 16), new THREE.MeshStandardMaterial({ color: 0xe8e8e8, metalness: 0.6, roughness: 0.3 }))
	pole.position.set(x, B + spec.h / 2, z)
	pole.castShadow = true
	group.add(pole)

	const W = spec.flagW, Hf = spec.flagH
	const g = new THREE.PlaneGeometry(W, Hf, 48, 16)
	g.translate(W / 2, 0, 0) // hoist edge at the pole
	const tex = flagTexture()
	const mat = new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: 0, side: THREE.DoubleSide, roughness: 0.8 })
	const uWind = { value: 6 } // m/s; set from real weather
	mat.onBeforeCompile = sh => {
		sh.uniforms.uTime = uTime
		sh.uniforms.uWind = uWind
		sh.vertexShader = sh.vertexShader
			.replace('#include <common>', '#include <common>\nuniform float uTime; uniform float uWind;')
			.replace('#include <begin_vertex>', `#include <begin_vertex>
				{
					float u = position.x / ${W.toFixed(1)};
					// stronger wind: faster ripples, flatter flag; calm: slow folds and a droop
					float k = clamp(uWind / 10.0, 0.05, 1.5);
					float w = sin(position.x * 0.12 - uTime * (1.2 + 2.4 * k)) + 0.45 * sin(position.x * 0.27 + position.y * 0.08 - uTime * (1.8 + 3.4 * k));
					transformed.z += w * u * mix(7.0, 3.5, clamp(k, 0.0, 1.0));
					transformed.y -= u * u * mix(16.0, 2.0, clamp(k, 0.0, 1.0));
				}`)
	}
	const flag = new THREE.Mesh(g, mat)
	flag.position.set(x, B + spec.h - Hf / 2 - 1, z)
	flag.rotation.y = -60 * DEG // default: streams south-east, as in the Khazri (north wind)
	flag.castShadow = true
	group.add(flag)
	// wind FROM `from` degrees: the flag streams toward from+180; local +x must point that way
	const setWind = (from, speed) => { flag.rotation.y = (90 - (from + 180)) * DEG; uWind.value = speed }
	return { group, setWind, top: new THREE.Vector3(x, B + spec.h + 1, z), update: () => { mat.emissiveIntensity = 0.45 * uNight.value } }
}

// ---------- Baku Eye ----------
function bakuEye(spec, proj, uNight, uTime) {
	const group = new THREE.Group()
	const [x, z] = proj(spec.at[0], spec.at[1])
	const R = spec.d / 2, hub = R + 6
	group.position.set(x, 0, z)
	group.rotation.y = 30 * DEG // wheel plane parallel to the Boulevard shoreline
	const steel = new THREE.MeshStandardMaterial({ color: 0xdfe3e8, metalness: 0.5, roughness: 0.35 })

	// A-frame legs on both sides of the hub
	for (const side of [-1, 1]) for (const lean of [-1, 1]) {
		const L = Math.hypot(hub, 16)
		const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.8, L, 8), steel)
		leg.position.set(lean * 8, hub / 2, side * 4)
		leg.rotation.z = lean * Math.atan2(16, hub)
		group.add(leg)
	}
	const wheel = new THREE.Group()
	wheel.position.y = hub
	group.add(wheel)
	wheel.add(new THREE.Mesh(new THREE.TorusGeometry(R, 0.6, 8, 96), steel))
	wheel.add(new THREE.Mesh(new THREE.TorusGeometry(R - 3, 0.35, 6, 96), steel))
	const spokes = []
	for (let i = 0; i < 24; i++) {
		const a = (i / 24) * 2 * Math.PI
		spokes.push(0, 0, 0, Math.cos(a) * R, Math.sin(a) * R, 0)
	}
	const sg = new THREE.BufferGeometry()
	sg.setAttribute('position', new THREE.Float32BufferAttribute(spokes, 3))
	wheel.add(new THREE.LineSegments(sg, new THREE.LineBasicMaterial({ color: 0xc8ccd2 })))
	// gondolas
	const gond = new THREE.InstancedMesh(new THREE.BoxGeometry(2.6, 2.6, 2.6), new THREE.MeshStandardMaterial({ color: 0xf2f2f2, roughness: 0.4 }), 24)
	group.add(gond)
	// rim LEDs at night: additive points with a travelling colour chase
	const led = []
	for (let i = 0; i < 96; i++) { const a = (i / 96) * 2 * Math.PI; led.push(Math.cos(a) * R, Math.sin(a) * R, 0) }
	const lg = new THREE.BufferGeometry()
	lg.setAttribute('position', new THREE.Float32BufferAttribute(led, 3))
	const lc = new Float32Array(96 * 3)
	lg.setAttribute('color', new THREE.BufferAttribute(lc, 3))
	const ledMat = new THREE.PointsMaterial({ size: 2.2, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })
	wheel.add(new THREE.Points(lg, ledMat))

	const dummy = new THREE.Object3D(), col = new THREE.Color()
	function update() {
		const t = uTime.value
		const rot = (t / 900) * 2 * Math.PI // one turn in ~15 min
		wheel.rotation.z = rot
		for (let i = 0; i < 24; i++) {
			const a = (i / 24) * 2 * Math.PI + rot
			dummy.position.set(Math.cos(a) * R, hub + Math.sin(a) * R - 2, 0) // hang below the rim, stay upright
			dummy.updateMatrix()
			gond.setMatrixAt(i, dummy.matrix)
		}
		gond.instanceMatrix.needsUpdate = true
		const n = uNight.value
		ledMat.opacity = n
		ledMat.visible = n > 0.01
		if (ledMat.visible) {
			for (let i = 0; i < 96; i++) {
				col.setHSL((i / 96 + t * 0.05) % 1, 0.9, 0.6).multiplyScalar(1.8)
				lc[i * 3] = col.r; lc[i * 3 + 1] = col.g; lc[i * 3 + 2] = col.b
			}
			lg.attributes.color.needsUpdate = true
		}
	}
	return { group, update }
}

// ---------- Crystal Hall: a ring of folded triangular pyramids round a flat roof ----------
// After the 2018 photo on its Wikipedia page (Baku8423): the skin is a zigzag of tall triangles.
// Up-pointing ones stand on the ground, folded along a ridge that leans out to a tip above the roof
// edge; inverted ones between them meet the ground at a point and fold inward at the top. Every panel
// is a grid of smaller triangles (steel mullions); at night each panel glows its own colour.
function crystalHall(spec, proj, uNight, uTime) {
	const R = spec.ring.slice(0, -1).map(([lon, lat]) => proj(lon, lat))
	// orientation: outward normal of edge (a -> b) is (dz, -dx) for a counter-clockwise ring in x/z
	let area = 0
	R.forEach((p, i) => { const q = R[(i + 1) % R.length]; area += p[0] * q[1] - q[0] * p[1] })
	const sgn = area > 0 ? -1 : 1
	// resample the outline into equal segments ~17 m long (the width of one standing pyramid)
	const cum = [0]
	R.forEach((p, i) => { const q = R[(i + 1) % R.length]; cum.push(cum[i] + Math.hypot(q[0] - p[0], q[1] - p[1])) })
	const L = cum[R.length], n = Math.max(8, Math.round(L / 17))
	const at = s => {
		s = ((s % L) + L) % L
		let k = 0
		while (cum[k + 1] < s) k++
		const p = R[k], q = R[(k + 1) % R.length], f = (s - cum[k]) / (cum[k + 1] - cum[k] || 1)
		const dx = q[0] - p[0], dz = q[1] - p[1], l = Math.hypot(dx, dz) || 1
		return { x: p[0] + dx * f, z: p[1] + dz * f, nx: sgn * dz / l, nz: -sgn * dx / l }
	}
	const H = spec.h, TIP = H + 1.5, out = (s, d, y) => { const a = at(s); return [a.x + a.nx * d, y, a.z + a.nz * d] }
	const seg = L / n
	const pos = [], bar = [], hue = []
	const tri = (a, b, c, h) => { pos.push(...a, ...b, ...c); bar.push(1, 0, 0, 0, 1, 0, 0, 0, 1); hue.push(h, h, h) }
	const roofPts = []
	for (let i = 0; i < n; i++) {
		const s0 = i * seg, s1 = s0 + seg, sm = s0 + seg / 2
		const G0 = out(s0, 0, 0), G1 = out(s1, 0, 0)
		const M = out(sm, 6.5, 0) // foot of the standing pyramid's ridge, pushed well out
		const T = out(sm, 2.5, TIP) // its tip, just out over the roof edge
		const N1 = out(s1, -4.5, H - 1) // top of the fold of the inverted triangle at s1, set back
		const Tn = out(s1 + seg / 2, 2.5, TIP)
		const h1 = (i * 0.618) % 1, h2 = (i * 0.618 + 0.31) % 1
		// standing pyramid, two faces either side of its ridge
		tri(G0, M, T, h1); tri(M, G1, T, h1)
		// inverted triangle between this tip and the next, folded inward along G1 - N1
		tri(T, G1, N1, h2); tri(N1, G1, Tn, h2)
		roofPts.push([T[0], T[2]], [N1[0], N1[2]])
	}
	const g = new THREE.BufferGeometry()
	g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
	g.setAttribute('aB', new THREE.Float32BufferAttribute(bar, 3))
	g.setAttribute('aHue', new THREE.Float32BufferAttribute(hue, 1))
	g.computeVertexNormals()
	const mat = new THREE.MeshStandardMaterial({ color: 0x8a8274, metalness: 0.35, roughness: 0.45, side: THREE.DoubleSide })
	mat.onBeforeCompile = sh => {
		sh.uniforms.uNight = uNight
		sh.uniforms.uTime = uTime
		sh.vertexShader = sh.vertexShader
			.replace('#include <common>', '#include <common>\nattribute vec3 aB; attribute float aHue; varying vec3 vB; varying float vHue; varying vec3 vWPos;')
			.replace('#include <begin_vertex>', '#include <begin_vertex>\nvB = aB; vHue = aHue; vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;')
		sh.fragmentShader = sh.fragmentShader
			.replace('#include <common>', '#include <common>\nuniform float uNight; uniform float uTime; varying vec3 vB; varying float vHue; varying vec3 vWPos;')
			.replace('#include <color_fragment>', `#include <color_fragment>
				// mullions: a triangular grid inside each panel, lines parallel to its three edges
				vec3 fb = fract(vB * 5.0);
				float edgeIn = min(min(vB.x, vB.y), vB.z);
				float line = 1.0 - smoothstep(0.0, 0.06, min(min(min(fb.x, fb.y), fb.z), 1.0 - max(max(fb.x, fb.y), fb.z)));
				float frame = 1.0 - smoothstep(0.0, 0.015, edgeIn);
				diffuseColor.rgb *= 1.0 - 0.35 * max(line, frame);`)
			.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
				{
					// LED skin: each panel its own colour, a slow wave of hue sweeping round the hall
					vec3 c = 0.5 + 0.5 * cos(6.2832 * (uTime * 0.05 + vHue * 0.35 + (vWPos.x - vWPos.z) * 0.003 + vec3(0.0, 0.33, 0.67)));
					float edgeIn = min(min(vB.x, vB.y), vB.z);
					float frame = smoothstep(0.0, 0.03, edgeIn);
					totalEmissiveRadiance += c * (0.35 + 0.65 * frame) * uNight * 1.2;
				}`)
	}
	const skin = new THREE.Mesh(g, mat)
	skin.castShadow = true; skin.receiveShadow = true
	// the roof: a pale membrane spanning the folds just under the tips
	const shape = new THREE.Shape(roofPts.map(([x, z]) => new THREE.Vector2(x, -z)))
	const rg = new THREE.ShapeGeometry(shape)
	rg.rotateX(-Math.PI / 2)
	rg.translate(0, H - 1, 0)
	const roof = new THREE.Mesh(rg, new THREE.MeshStandardMaterial({ color: 0xd9d4c8, roughness: 0.8, side: THREE.DoubleSide }))
	roof.receiveShadow = true
	const group = new THREE.Group()
	group.add(skin, roof)
	return group
}

// ---------- Heydar Aliyev Center: one flowing shell over the footprint ----------
// downloaded models of buildings floodlit at night: their own colour glows with the night, brightest low down
const FLOODLIT = new Set(['heydar_aliyev_center'])
function floodlit(model, uNight) {
	model.updateMatrixWorld(true)
	const top = new THREE.Box3().setFromObject(model).max.y || 1, seen = new Set()
	model.traverse(o => {
		if (!o.isMesh) return
		for (const m of [].concat(o.material)) {
			if (seen.has(m)) continue // materials are shared between meshes: patch each once
			seen.add(m)
			const prev = m.onBeforeCompile
			m.onBeforeCompile = (sh, r) => {
				prev?.call(m, sh, r)
				sh.uniforms.uNight = uNight
				sh.uniforms.uTop = { value: top }
				sh.vertexShader = sh.vertexShader
					.replace('#include <common>', '#include <common>\nvarying float vFloodY;')
					.replace('#include <begin_vertex>', '#include <begin_vertex>\nvFloodY = (modelMatrix * vec4(position, 1.0)).y;')
				sh.fragmentShader = sh.fragmentShader
					.replace('#include <common>', '#include <common>\nuniform float uNight; uniform float uTop; varying float vFloodY;')
					.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
					totalEmissiveRadiance += diffuseColor.rgb * uNight * mix(0.22, 0.07, clamp(vFloodY / uTop, 0.0, 1.0));`)
			}
			m.customProgramCacheKey = () => 'floodlit'
			m.needsUpdate = true
		}
	})
}

// downloaded models of ordinary blocks (entries with `win`, the storey height in metres): at night a share
// of window cells on their walls light up warm, like the city's own blocks around them
function litWindows(model, uNight, fh) {
	model.updateMatrixWorld(true)
	const base = new THREE.Box3().setFromObject(model).min.y, seen = new Set()
	model.traverse(o => {
		if (!o.isMesh) return
		for (const m of [].concat(o.material)) {
			if (seen.has(m)) continue
			seen.add(m)
			const prev = m.onBeforeCompile
			m.onBeforeCompile = (sh, r) => {
				prev?.call(m, sh, r)
				sh.uniforms.uNight = uNight
				sh.uniforms.uBase = { value: base }
				sh.uniforms.uFh = { value: fh }
				sh.vertexShader = sh.vertexShader
					.replace('#include <common>', '#include <common>\nvarying vec3 vWinP; varying vec3 vWinN;')
					.replace('#include <begin_vertex>', '#include <begin_vertex>\nvWinP = (modelMatrix * vec4(position, 1.0)).xyz; vWinN = normalize(mat3(modelMatrix) * objectNormal);')
				sh.fragmentShader = sh.fragmentShader
					.replace('#include <common>', `#include <common>
					uniform float uNight; uniform float uBase; uniform float uFh; varying vec3 vWinP; varying vec3 vWinN;
					float winHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }`)
					.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
					{
						vec3 n = normalize(vWinN);
						float wall = 1.0 - smoothstep(0.25, 0.45, abs(n.y));
						vec2 t = normalize(vec2(-n.z, n.x) + 1e-5);
						float u = dot(vWinP.xz, t) / 3.2, v = (vWinP.y - uBase) / uFh;
						vec2 c = floor(vec2(u, v)), f = fract(vec2(u, v));
						float pane = step(0.22, f.x) * step(f.x, 0.78) * step(0.3, f.y) * step(f.y, 0.82) * step(1.0, c.y);
						float lit = step(0.58, winHash(c + floor(n.xz * 4.0) * 17.0));
						vec3 warm = mix(vec3(1.0, 0.78, 0.48), vec3(0.85, 0.9, 1.0), step(0.85, winHash(c.yx + 3.1)));
						totalEmissiveRadiance += warm * pane * lit * wall * uNight * 0.75;
					}`)
			}
			m.customProgramCacheKey = () => 'litwin'
			m.needsUpdate = true
		}
	})
}

function hacShell(spec, proj, uNight) {
	// Heydar Aliyev Center (Zaha Hadid). OSM has only the outline; the roof is modelled from photos and
	// aerial imagery: the sharp peak (spec.h, 74 m) stands at the north corner, a ridge runs from it to
	// the crest of the big glazed arch in the south notch, a lower hump covers the west lobe and a long
	// low wing runs east. The shell lifts off the ground over glazing in the notch, under the east wing
	// and on the west lobe's front; on the north sides it rolls down into the landscape. Approximation.
	const P0 = spec.ring.slice(0, -1).map(([lon, lat]) => proj(lon, lat)) // ground-floor outline (glazing)
	const C = P0.reduce((s, p) => [s[0] + p[0] / P0.length, s[1] + p[1] / P0.length], [0, 0])
	const pick = f => P0.reduce((m, p) => (f(p) > f(m) ? p : m), P0[0])
	const Nc = pick(p => -p[1]), Ec = pick(p => p[0]), Wc = pick(p => -p[0]) // corners of the outline
	// the notch in the south front: the vertex there that reaches furthest north, and the two
	// southernmost vertices either side of it, which mark its mouth
	let ia = -1
	P0.forEach((p, i) => { if (p[0] > Wc[0] + 70 && p[0] < Ec[0] - 80 && p[1] > C[1] - 10 && (ia < 0 || p[1] < P0[ia][1])) ia = i })
	const at = i => P0[(i + P0.length) % P0.length]
	let iL = ia, iR = ia
	for (let k = 1; k <= 10; k++) { if (at(ia - k)[1] > at(iL)[1]) iL = ia - k; if (at(ia + k)[1] > at(iR)[1]) iR = ia + k }
	// the shell overhangs the notch: its outline skips the notch and spans the mouth
	const P = ia < 0 ? P0 : P0.filter((_, i) => { const k = ((i - iL) % P0.length + P0.length) % P0.length; return k === 0 || k >= iR - iL })
	const A = ia < 0 ? C : P0[ia], ML = at(iL), MR = at(iR)
	const closest = (x, z) => { // nearest point on the shell outline and its distance
		let m = Infinity, cx = x, cz = z
		for (let i = 0; i < P.length; i++) {
			const [x1, z1] = P[i], [x2, z2] = P[(i + 1) % P.length]
			const dx = x2 - x1, dz = z2 - z1, L2 = dx * dx + dz * dz || 1
			const t = Math.max(0, Math.min(1, ((x - x1) * dx + (z - z1) * dz) / L2))
			const px = x1 + dx * t, pz = z1 + dz * t, d = Math.hypot(x - px, z - pz)
			if (d < m) { m = d; cx = px; cz = pz }
		}
		return [cx, cz, m]
	}
	const toward = (p, q, d) => { const L = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1; return [p[0] + (q[0] - p[0]) * d / L, p[1] + (q[1] - p[1]) * d / L] }
	const dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1])
	const segT = (p, a, b) => { const dx = b[0] - a[0], dz = b[1] - a[1]; return Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / (dx * dx + dz * dz))) }
	const Hp = toward(Nc, A, 16) // horn
	const ax = (() => { const L = dist(Wc, Ec); return [(Ec[0] - Wc[0]) / L, (Ec[1] - Wc[1]) / L] })() // seam direction
	const Cp = toward(A, Nc, 26) // crest over the arch
	const Wh = toward(Wc, Ec, 55), Eh = toward(Ec, Wc, 60)
	const g2 = (d, w) => Math.exp(-((d / w) ** 2))
	const smax = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.max(a, b) + h * h * k * 0.25 }
	const smooth = (e0, e1, x) => { const t = Math.min(Math.max((x - e0) / (e1 - e0), 0), 1); return t * t * (3 - 2 * t) }
	const roof = (x, z) => {
		const p = [x, z]
		const horn = spec.h * Math.exp(-((dist(p, Hp) / 30) ** 1.15))
		const t = segT(p, Hp, Cp), q = [Hp[0] + (Cp[0] - Hp[0]) * t, Hp[1] + (Cp[1] - Hp[1]) * t]
		const ridge = 0.66 * spec.h * g2(dist(p, q), 26) * (t > 0 ? 1 : 0)
		const west = 26 * g2(dist(p, Wh), 42)
		const east = 19 * g2(dist(p, Eh), 75)
		return [horn, ridge, west, east, 12].reduce((m, v) => smax(m, v, 10))
	}
	// is an outline point on the south front (below the line from the west to the east corner, plus 12 m)?
	const southness = (x, z) => {
		const t = segT([x, z], Wc, Ec), y = Wc[1] + (Ec[1] - Wc[1]) * t
		return smooth(-14, -4, z - y)
	}
	// height of the shell's edge: 0 where it meets the ground, raised over the glazed fronts
	const lift = (x, z) => {
		const p = [x, z], s = southness(x, z)
		// the arch: the shell edge rises over the notch mouth and comes down to the ground either side
		const x0 = ML[0] - 28, x1 = MR[0] + 10, u = Math.min(Math.max((x - x0) / (x1 - x0), 0), 1)
		const arch = 0.62 * spec.h * Math.pow(Math.sin(Math.PI * u), 0.85) * (1 - 0.25 * u)
		const wing = 10 * smooth(MR[0] + 5, MR[0] + 30, x) * (1 - smooth(Ec[0] - 40, Ec[0] - 8, x))
		return s * Math.max(arch, wing)
	}
	const heightAt = (x, z, d) => {
		const e = lift(x, z), H = Math.max(roof(x, z), e + 2)
		const w = 9 + 13 * smooth(20, 70, dist([x, z], Hp)) // steep at the horn, rolling elsewhere
		const r = Math.min(d / w, 1)
		return e + (H - e) * Math.sqrt(1 - (1 - r) * (1 - r))
	}
	let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity
	for (const [x, z] of P) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z) }
	// grid height field; vertices outside the outline are pulled onto it, so the edge follows OSM exactly
	const step = 2
	const nx = Math.ceil((maxX - minX) / step) + 2, nz = Math.ceil((maxZ - minZ) / step) + 2
	const pos = new Float32Array(nx * nz * 3), ins = new Uint8Array(nx * nz), near = new Uint8Array(nx * nz)
	for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
		let x = minX - step / 2 + i * step, z = minZ - step / 2 + j * step
		const k = j * nx + i
		const inside = pointInRing([x, z], P)
		ins[k] = inside ? 1 : 0
		const [cx, cz, d] = closest(x, z)
		if (!inside) { x = cx; z = cz }
		pos[k * 3] = x; pos[k * 3 + 1] = inside ? heightAt(x, z, d) : lift(x, z); pos[k * 3 + 2] = z
	}
	const tris = []
	for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) {
		const k = j * nx + i, q = [k, k + 1, k + nx, k + nx + 1]
		if (!q.some(v => ins[v])) continue
		tris.push(k, k + nx, k + 1, k + 1, k + nx, k + nx + 1)
	}
	const g = new THREE.BufferGeometry()
	g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
	g.setIndex(tris)
	g.computeVertexNormals()
	const mat = new THREE.MeshStandardMaterial({ color: 0xf2f2ef, roughness: 0.22, metalness: 0.0, envMapIntensity: 0.9, side: THREE.DoubleSide })
	mat.onBeforeCompile = sh => {
		sh.uniforms.uNight = uNight
		sh.vertexShader = sh.vertexShader
			.replace('#include <common>', '#include <common>\nvarying vec3 vW;')
			.replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = position;')
		sh.fragmentShader = sh.fragmentShader
			.replace('#include <common>', '#include <common>\nuniform float uNight; varying vec3 vW;')
			.replace('#include <color_fragment>', `#include <color_fragment>
				// GFRC panel seams running along the building, a finer cross joint
				float along = dot(vW.xz, vec2(${ax[0].toFixed(4)}, ${ax[1].toFixed(4)}));
				float seam = max(step(0.93, fract(vW.y / 2.2 + along * 0.004)), step(0.97, fract(along / 6.0)));
				diffuseColor.rgb *= 1.0 - 0.12 * seam;`)
			.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
				// floodlit white at night, brighter up the waves
				totalEmissiveRadiance += vec3(0.75, 0.8, 0.9) * (0.22 + 0.35 * smoothstep(0.0, ${spec.h.toFixed(1)}, vW.y)) * uNight;`)
	}
	const shell = new THREE.Mesh(g, mat)
	shell.castShadow = true; shell.receiveShadow = true

	// glazed facade under the lifted edge: a wall along the outline from the ground to the shell edge,
	// set 3 m inside so the shell overhangs it
	const gp = [], gv = []
	const wind = Math.sign(P0.reduce((s, p, k) => { const q = P0[(k + 1) % P0.length]; return s + p[0] * q[1] - q[0] * p[1] }, 0)) || 1
	// glass top: just under the shell above that point (the notch walls sit under the overhang)
	const shellAt = (x, z) => pointInRing([x, z], P) ? heightAt(x, z, closest(x, z)[2]) - 0.6 : lift(x, z)
	for (let i = 0; i < P0.length; i++) {
		const p0 = P0[i], p1 = P0[(i + 1) % P0.length]
		const L = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]), n = Math.max(1, Math.ceil(L / 3))
		const inN = [-(p1[1] - p0[1]) / L * wind, (p1[0] - p0[0]) / L * wind] // inward normal of this edge
		for (let s = 0; s < n; s++) {
			const A = [p0[0] + (p1[0] - p0[0]) * s / n, p0[1] + (p1[1] - p0[1]) * s / n]
			const B = [p0[0] + (p1[0] - p0[0]) * (s + 1) / n, p0[1] + (p1[1] - p0[1]) * (s + 1) / n]
			const hA = shellAt(A[0], A[1]), hB = shellAt(B[0], B[1])
			if (hA < 1.5 && hB < 1.5) continue
			const inA = [A[0] + inN[0] * 3, A[1] + inN[1] * 3], inB = [B[0] + inN[0] * 3, B[1] + inN[1] * 3]
			gp.push(inA[0], 0, inA[1], inB[0], 0, inB[1], inA[0], hA, inA[1], inB[0], 0, inB[1], inB[0], hB, inB[1], inA[0], hA, inA[1])
			const ua = (s / n) * L, ub = ((s + 1) / n) * L
			gv.push(ua, 0, ub, 0, ua, hA, ub, 0, ub, hB, ua, hA)
		}
	}
	const gg = new THREE.BufferGeometry()
	gg.setAttribute('position', new THREE.Float32BufferAttribute(gp, 3))
	gg.setAttribute('uv', new THREE.Float32BufferAttribute(gv, 2))
	gg.computeVertexNormals()
	const glassMat = new THREE.MeshStandardMaterial({ color: 0x1c2733, roughness: 0.08, metalness: 0.6, envMapIntensity: 1.2, side: THREE.DoubleSide })
	glassMat.onBeforeCompile = sh => {
		sh.uniforms.uNight = uNight
		sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vG;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvG = uv;')
		sh.fragmentShader = sh.fragmentShader
			.replace('#include <common>', '#include <common>\nuniform float uNight; varying vec2 vG;')
			.replace('#include <color_fragment>', `#include <color_fragment>
				float frame = max(step(0.9, fract(vG.x / 2.0)), step(0.97, fract(vG.y / 6.0)));
				diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.6, 0.64, 0.68), frame * 0.45);`)
			.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
				// lit foyer behind the glass at night
				totalEmissiveRadiance += vec3(1.0, 0.86, 0.62) * 0.55 * uNight * (1.0 - 0.5 * step(0.92, fract(vG.x / 3.0)));`)
	}
	const glass = new THREE.Mesh(gg, glassMat)
	const grp = new THREE.Group()
	grp.add(shell, glass)
	return grp
}

// ---------- Crescent Hotel: a glass crescent standing on a banded podium ----------
function crescentTower(spec, proj, uNight) {
	const P = spec.ring.slice(0, -1).map(([lon, lat]) => proj(lon, lat))
	// slab axes from the footprint: long side = crescent width, short side = its depth
	const e1 = [P[1][0] - P[0][0], P[1][1] - P[0][1]], e2 = [P[2][0] - P[1][0], P[2][1] - P[1][1]]
	let [long, short] = Math.hypot(...e1) >= Math.hypot(...e2) ? [e1, e2] : [e2, e1]
	if (long[0] < 0) long = [-long[0], -long[1]] // local +x points east
	const L = Math.hypot(...long), D = Math.hypot(...short)
	// Front-on photos (Wikimedia: "Panorama of Baku 2022", "Crescent hotel night"): the outline is
	// nearly a circle, cut off where it meets the podium, so the legs narrow back in toward the bottom;
	// the opening is centred, with straight sides and a round top reaching ~63% of the height.
	// Proportions measured from the panorama, in units of the height above the podium (HR).
	const H = spec.h, POD = 20, HR = H - POD
	const cy = POD + 0.437 * HR, rx = Math.min(0.586 * HR, L / 2), ry = 0.563 * HR
	const ow = 0.218 * HR, oTop = POD + 0.63 * HR, oSide = oTop - ow
	const a0 = Math.asin((POD - cy) / ry) // ellipse angle where the outline meets the podium
	const N = 160
	const shape = new THREE.Shape()
	const xb = rx * Math.cos(a0)
	shape.moveTo(-xb, 0)
	for (let i = 0; i <= N; i++) { const a = Math.PI - a0 - (i / N) * (Math.PI - 2 * a0); shape.lineTo(rx * Math.cos(a), cy + ry * Math.sin(a)) }
	shape.lineTo(xb, 0)
	shape.lineTo(-xb, 0)
	const hole = new THREE.Path()
	hole.moveTo(-ow, POD - 4)
	hole.lineTo(-ow, oSide)
	for (let i = 1; i <= 48; i++) { const a = Math.PI - (i / 48) * Math.PI; hole.lineTo(ow * Math.cos(a), oSide + ow * Math.sin(a)) }
	hole.lineTo(ow, POD - 4)
	hole.closePath()
	shape.holes.push(hole)
	const g = new THREE.ExtrudeGeometry(shape, { depth: D, bevelEnabled: false, curveSegments: 1 })
	g.translate(0, 0, -D / 2)
	const mat = new THREE.MeshStandardMaterial({ color: 0x1f3a4e, metalness: 0.7, roughness: 0.1, envMapIntensity: 0.85 })
	mat.onBeforeCompile = sh => {
		sh.uniforms.uNight = uNight
		sh.vertexShader = sh.vertexShader
			.replace('#include <common>', '#include <common>\nvarying vec3 vL; varying vec3 vLN;')
			.replace('#include <begin_vertex>', '#include <begin_vertex>\nvL = position; vLN = objectNormal;')
		sh.fragmentShader = sh.fragmentShader
			.replace('#include <common>', '#include <common>\nuniform float uNight; varying vec3 vL; varying vec3 vLN;')
			.replace('#include <color_fragment>', `#include <color_fragment>
				{
					// glass faces: a fine grid of panels; the curved edges are darker glass
					float face = step(0.7, abs(vLN.z));
					float grid = max(step(0.9, fract(vL.x / 1.8)), step(0.88, fract(vL.y / 3.6)));
					diffuseColor.rgb = mix(diffuseColor.rgb * 0.75, diffuseColor.rgb * (1.0 + 0.35 * grid), face);
				}`)
			.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
				{
					float face = step(0.7, abs(vLN.z));
					float row = step(0.3, fract(vL.y / 3.6)) * step(fract(vL.y / 3.6), 0.85);
					float col = step(0.2, fract(vL.x / 3.0));
					vec2 cell = floor(vec2(vL.x / 3.0, vL.y / 3.6));
					float rr = fract(sin(dot(cell, vec2(12.9898, 78.233))) * 43758.5453);
					// mostly dark at night: a few lit rooms and a faint blue wash on the glass (night photo)
					totalEmissiveRadiance += (face * row * col * step(0.86, rr) * vec3(0.85, 0.9, 1.0) * (0.5 + rr) + face * vec3(0.008, 0.022, 0.055)) * uNight;
				}`)
	}
	const m = new THREE.Mesh(g, mat)
	m.castShadow = true; m.receiveShadow = true
	const C = P.reduce((a, p) => [a[0] + p[0] / P.length, a[1] + p[1] / P.length], [0, 0])
	m.position.set(C[0], 0, C[1])
	m.rotation.y = Math.atan2(-long[1], long[0]) // local x along the slab
	const tips = [new THREE.Vector3(0, H + 1, 0).applyMatrix4(new THREE.Matrix4().makeRotationY(m.rotation.y)).add(m.position)]
	// podium: a long stadium-shaped block, white floor slabs between dark glass (photos)
	const PL = L * 1.12, PW = D * 2.1, pr = PW / 2
	const ps = new THREE.Shape()
	ps.moveTo(-PL / 2 + pr, -pr)
	ps.lineTo(PL / 2 - pr, -pr)
	ps.absarc(PL / 2 - pr, 0, pr, -Math.PI / 2, Math.PI / 2, false)
	ps.lineTo(-PL / 2 + pr, pr)
	ps.absarc(-PL / 2 + pr, 0, pr, Math.PI / 2, Math.PI * 1.5, false)
	const pg = new THREE.ExtrudeGeometry(ps, { depth: POD, bevelEnabled: false, curveSegments: 24 })
	pg.rotateX(-Math.PI / 2)
	const pm = new THREE.MeshStandardMaterial({ color: 0x24303c, metalness: 0.5, roughness: 0.15, envMapIntensity: 1.0 })
	pm.onBeforeCompile = sh => {
		sh.uniforms.uNight = uNight
		sh.vertexShader = sh.vertexShader
			.replace('#include <common>', '#include <common>\nvarying float vY; varying float vNY;')
			.replace('#include <begin_vertex>', '#include <begin_vertex>\nvY = position.y; vNY = objectNormal.y;')
		sh.fragmentShader = sh.fragmentShader
			.replace('#include <common>', '#include <common>\nuniform float uNight; varying float vY; varying float vNY;')
			.replace('#include <color_fragment>', `#include <color_fragment>
				float slab = step(0.78, fract(vY / 4.8)) * step(abs(vNY), 0.5);
				float roof = step(0.5, vNY);
				diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.92, 0.93, 0.92), max(slab, roof * 0.85));`)
			.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
				totalEmissiveRadiance += (1.0 - step(0.78, fract(vY / 4.8))) * step(abs(vNY), 0.5) * vec3(1.0, 0.82, 0.58) * 0.5 * uNight;`)
	}
	const pod = new THREE.Mesh(pg, pm)
	pod.castShadow = true; pod.receiveShadow = true
	m.add(pod)
	return { mesh: m, tips }
}

// ---------- SOCAR Tower: a twisting glass flame, 209 m ----------
// After the 2016 photo on its Wikipedia page: straight sides at the foot, the plan narrowing to ~70%
// by three quarters of the height while it twists, the crown flaring a little and cut by a slanted top
// that rises to a point on one corner. Plan: a rounded square on the OSM footprint (41 x 43 m).
function socarTower(spec, proj, uNight) {
	const P = spec.ring.slice(0, -1).map(([lon, lat]) => proj(lon, lat))
	const C = P.reduce((a, p) => [a[0] + p[0] / P.length, a[1] + p[1] / P.length], [0, 0])
	const e1 = [P[1][0] - P[0][0], P[1][1] - P[0][1]], e2 = [P[2][0] - P[1][0], P[2][1] - P[1][1]]
	const A = Math.hypot(...e1) / 2, B = Math.hypot(...e2) / 2, rot0 = Math.atan2(e1[1], e1[0])
	const H = spec.h, CROWN = 30, M = 64, K = 70
	const smooth = t => t * t * (3 - 2 * t)
	const scale = t => t < 0.12 ? 1 : t < 0.78 ? 1 - 0.3 * smooth((t - 0.12) / 0.66) : 0.7 + 0.08 * smooth((t - 0.78) / 0.22)
	const twist = t => 0.95 * Math.pow(t, 1.3) // radians, ~55 degrees over the height
	const lean = t => 6 * Math.sin(Math.PI * t) // metres along the local x axis: the S-curve in profile
	// rounded square (superellipse, n = 5): corners stay crisp enough to read as edges
	const plan = []
	for (let i = 0; i < M; i++) {
		const a = (i / M) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a)
		plan.push([A * Math.sign(c) * Math.pow(Math.abs(c), 0.4), B * Math.sign(s) * Math.pow(Math.abs(s), 0.4)])
	}
	// arc length around the plan, for vertical mullions
	const per = [0]
	for (let i = 1; i <= M; i++) { const p = plan[i - 1], q = plan[i % M]; per.push(per[i - 1] + Math.hypot(q[0] - p[0], q[1] - p[1])) }
	// the slanted top: rises from H - CROWN on one side to H at the corner vertex `tipI`
	const tipI = Math.round(M / 8) // the +x+z corner
	const topAt = i => { const d = Math.min(Math.abs(i - tipI), M - Math.abs(i - tipI)) / (M / 2); return H - CROWN * Math.pow(d, 0.8) }
	const pos = [], uv = [], idx = []
	const ring = (t, i) => {
		const sc = scale(t), th = rot0 + twist(t), [px, pz] = plan[i]
		const x = px * sc + lean(t), z = pz * sc
		return [C[0] + x * Math.cos(th) - z * Math.sin(th), C[1] + x * Math.sin(th) + z * Math.cos(th)]
	}
	for (let k = 0; k <= K; k++) {
		const f = k / K
		for (let i = 0; i <= M; i++) {
			const ii = i % M, yTop = topAt(ii), y = f * yTop, t = y / H
			const [x, z] = ring(t, ii)
			pos.push(x, y, z); uv.push(per[i] * scale(t), y)
		}
	}
	for (let k = 0; k < K; k++) for (let i = 0; i < M; i++) {
		const a = k * (M + 1) + i, b = a + M + 1
		idx.push(a, b, a + 1, a + 1, b, b + 1)
	}
	// roof: fan from the top ring to a centre point at mid-crown height
	const top0 = K * (M + 1), cTop = pos.length / 3
	let sx = 0, sz = 0
	for (let i = 0; i < M; i++) { sx += pos[(top0 + i) * 3]; sz += pos[(top0 + i) * 3 + 2] }
	pos.push(sx / M, H - CROWN * 0.45, sz / M); uv.push(0, -1)
	for (let i = 0; i < M; i++) idx.push(top0 + i, top0 + i + 1, cTop)
	const g = new THREE.BufferGeometry()
	g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
	g.setAttribute('aG', new THREE.Float32BufferAttribute(uv, 2))
	g.setIndex(idx)
	g.computeVertexNormals()
	const mat = new THREE.MeshStandardMaterial({ color: 0x2c5f78, metalness: 0.8, roughness: 0.06, envMapIntensity: 0.9, side: THREE.DoubleSide })
	mat.onBeforeCompile = sh => {
		sh.uniforms.uNight = uNight
		sh.vertexShader = sh.vertexShader
			.replace('#include <common>', '#include <common>\nattribute vec2 aG; varying vec2 vG;')
			.replace('#include <begin_vertex>', '#include <begin_vertex>\nvG = aG;')
		sh.fragmentShader = sh.fragmentShader
			.replace('#include <common>', '#include <common>\nuniform float uNight; varying vec2 vG;')
			.replace('#include <color_fragment>', `#include <color_fragment>
				if (vG.y >= 0.0) {
					// curtain wall: light spandrel band at each floor, thin vertical mullions every 1.5 m
					float fy = fract(vG.y / 4.4), band = step(0.86, fy);
					float mul = step(0.9, fract(vG.x / 1.5));
					diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.55, 0.66, 0.72), band * 0.35 + mul * 0.12);
				} else diffuseColor.rgb = vec3(0.32, 0.36, 0.4);`)
			.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
				if (vG.y >= 0.0) {
					vec2 cell = floor(vec2(vG.x / 3.0, vG.y / 4.4));
					float rr = fract(sin(dot(cell, vec2(12.9898, 78.233))) * 43758.5453);
					float win = (1.0 - step(0.86, fract(vG.y / 4.4))) * step(0.12, fract(vG.x / 3.0));
					// offices late at night: a few lit bays, cool white; a soft blue wash on the glass
					totalEmissiveRadiance += (win * step(0.84, rr) * vec3(0.75, 0.84, 1.0) * (0.2 + 0.35 * rr) + vec3(0.01, 0.03, 0.06)) * uNight;
				}`)
	}
	const m = new THREE.Mesh(g, mat)
	m.castShadow = true; m.receiveShadow = true
	const tip = ring(1, tipI)
	return { mesh: m, tips: [new THREE.Vector3(tip[0], H + 1, tip[1])] }
}

// ---------- Port Baku Towers: mirror-glass wedges with one curved face ----------
// Chapman Taylor, 120 m (South) and 167 m (North). OSM maps both as a wedge: two straight sides
// meeting at an edge and a curved face. Photos: the sides bulge a little at mid-height (the floors
// grow then taper back), vertical mullions, flat top; at night a blue LED line runs up every edge
// and round the roof.
function wedgeTower(spec, proj, uNight) {
	const R = spec.ring.slice(0, -1).map(([lon, lat]) => proj(lon, lat))
	const n0 = R.length
	// sharp corners: where the outline turns more than 35 degrees
	const sharp = R.map((p, i) => {
		const a = R[(i - 1 + n0) % n0], b = R[(i + 1) % n0]
		const u = [p[0] - a[0], p[1] - a[1]], v = [b[0] - p[0], b[1] - p[1]]
		const c = (u[0] * v[0] + u[1] * v[1]) / (Math.hypot(...u) * Math.hypot(...v) || 1)
		return Math.acos(Math.max(-1, Math.min(1, c))) > 35 * Math.PI / 180
	})
	// resample every ~2 m; d = distance along the outline to the nearest sharp corner (for the LED lines)
	const pts = [], dCorner = [], isCorner = []
	for (let i = 0; i < n0; i++) {
		const p = R[i], q = R[(i + 1) % n0], l = Math.hypot(q[0] - p[0], q[1] - p[1]), k = Math.max(1, Math.round(l / 2))
		for (let j = 0; j < k; j++) { pts.push([p[0] + (q[0] - p[0]) * j / k, p[1] + (q[1] - p[1]) * j / k]); isCorner.push(j === 0 && sharp[i]) }
	}
	const n = pts.length, per = [0]
	for (let i = 1; i <= n; i++) { const p = pts[i - 1], q = pts[i % n]; per.push(per[i - 1] + Math.hypot(q[0] - p[0], q[1] - p[1])) }
	const corners = per.slice(0, n).filter((_, i) => isCorner[i]), Lp = per[n]
	for (let i = 0; i <= n; i++) dCorner.push(Math.min(...corners.map(c => Math.min(Math.abs(per[i] - c), Lp - Math.abs(per[i] - c)))))
	const C = R.reduce((a, p) => [a[0] + p[0] / n0, a[1] + p[1] / n0], [0, 0])
	const H = spec.h, K = 24
	const bulge = t => 1 + 0.035 * Math.sin(Math.PI * Math.min(1, t * 1.15))
	const pos = [], gA = [], idx = []
	// walls: a vertex column per outline point; corner columns are split so the edges stay sharp
	const cols = []
	for (let i = 0; i <= n; i++) cols.push(i % n)
	for (let k = 0; k <= K; k++) {
		const t = k / K, sc = bulge(t), y = t * H
		for (let i = 0; i <= n; i++) {
			const [x, z] = pts[i % n]
			pos.push(C[0] + (x - C[0]) * sc, y, C[1] + (z - C[1]) * sc); gA.push(per[i], y, dCorner[i])
		}
	}
	for (let k = 0; k < K; k++) for (let i = 0; i < n; i++) {
		const a = k * (n + 1) + i, b = a + n + 1
		idx.push(a, a + 1, b, a + 1, b + 1, b)
	}
	const wall = new THREE.BufferGeometry()
	wall.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
	wall.setAttribute('aG', new THREE.Float32BufferAttribute(gA, 3))
	wall.setIndex(idx)
	wall.computeVertexNormals()
	// flat roof with a parapet line
	const sc1 = bulge(1)
	const shape = new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(C[0] + (x - C[0]) * sc1, -(C[1] + (z - C[1]) * sc1))))
	const roofG = new THREE.ShapeGeometry(shape)
	roofG.rotateX(-Math.PI / 2); roofG.translate(0, H, 0)
	const mat = new THREE.MeshStandardMaterial({ color: 0x46657f, metalness: 0.9, roughness: 0.05, envMapIntensity: 1.0, side: THREE.DoubleSide })
	mat.onBeforeCompile = sh => {
		sh.uniforms.uNight = uNight
		sh.uniforms.uH = { value: H }
		sh.vertexShader = sh.vertexShader
			.replace('#include <common>', '#include <common>\nattribute vec3 aG; varying vec3 vG;')
			.replace('#include <begin_vertex>', '#include <begin_vertex>\nvG = aG;')
		sh.fragmentShader = sh.fragmentShader
			.replace('#include <common>', '#include <common>\nuniform float uNight; uniform float uH; varying vec3 vG;')
			.replace('#include <color_fragment>', `#include <color_fragment>
				// vertical mullions every 1.5 m, a faint line at each floor
				float mul = step(0.88, fract(vG.x / 1.5)), fl = step(0.93, fract(vG.y / 4.0));
				diffuseColor.rgb *= 1.0 - 0.3 * max(mul, fl);`)
			.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
				{
					// blue LED lines up the edges and along the roofline; sparse lit office floors
					float led = max(1.0 - smoothstep(0.25, 0.6, vG.z), step(uH - 0.8, vG.y));
					vec2 cell = floor(vec2(vG.x / 3.0, vG.y / 4.0));
					float rr = fract(sin(dot(cell, vec2(12.9898, 78.233))) * 43758.5453);
					float win = step(fract(vG.y / 4.0), 0.85) * step(0.15, fract(vG.x / 3.0)) * step(0.9, rr);
					totalEmissiveRadiance += (led * vec3(0.35, 0.65, 1.6) + win * vec3(0.8, 0.85, 0.95) * 0.35 + vec3(0.004, 0.008, 0.02)) * uNight;
				}`)
	}
	const g = new THREE.Group()
	const m = new THREE.Mesh(wall, mat)
	m.castShadow = true; m.receiveShadow = true
	const roof = new THREE.Mesh(roofG, new THREE.MeshStandardMaterial({ color: 0x4a4f55, roughness: 0.8 }))
	roof.receiveShadow = true
	g.add(m, roof)
	return { mesh: g, tips: [new THREE.Vector3(C[0], H + 1.5, C[1])] }
}

// ---------- aviation obstruction lights ----------
function aviationLights(points, uNight) {
	const g = new THREE.BufferGeometry().setFromPoints(points)
	const mat = new THREE.PointsMaterial({ color: new THREE.Color(3, 0.15, 0.1), size: 5, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })
	const obj = new THREE.Points(g, mat)
	return { obj, update: t => {
		const on = (t % 1.5) < 0.5 // synchronised 1.5 s blink
		mat.opacity = on ? 0.15 + 0.85 * uNight.value : 0
	} }
}

// baseAt(x, z): ground height under a point (a building's base where one stands), for the aviation lights
export function buildLandmarks(doc, buildings, proj, uNight, uTime, baseAt = () => 0, ground = null) {
	const group = new THREE.Group()
	const tv = tvTower(doc.tvTower.at, doc.tvTower.h, proj, uNight, uTime)
	group.add(tv.mesh)
	const fp = flagpole(doc.flagSquare ? { ...doc.flagpole, base: doc.flagSquare.plaza + FLAG_BASE } : doc.flagpole, proj, uNight, uTime)
	// the pole and its square as one model, so both stand on the same base
	if (doc.flagSquare) fp.group.add(flagSquare({ ...doc.flagSquare, at: doc.flagpole.at }, proj, uNight))
	group.add(fp.group)
	const eye = bakuEye(doc.bakuEye, proj, uNight, uTime)
	const para = doc.parachuteTower ? parachuteTower(doc.parachuteTower, proj, uNight, uTime) : null
	if (para) group.add(para.group)
	group.add(eye.group)
	group.add(crystalHall(doc.crystalHall, proj, uNight, uTime))
	// the Heydar Aliyev Center is a 3D Warehouse model (data/warehouse.json); hacShell stays for reference
	// tolerate a stale cached landmarks.json without this entry
	const cres = doc.crescent ? crescentTower(doc.crescent, proj, uNight) : { tips: [] }
	if (cres.mesh) group.add(cres.mesh)
	const socar = doc.socarTower ? socarTower(doc.socarTower, proj, uNight) : { tips: [] }
	if (socar.mesh) group.add(socar.mesh)
	const pbt = (doc.portBaku || []).map(t => wedgeTower(t, proj, uNight))
	for (const t of pbt) group.add(t.mesh)
	if (doc.bahramovStadium) group.add(bahramovStadium(doc.bahramovStadium, proj, uNight, ground))
	if (doc.ganjlikMall) group.add(ganjlikMall(doc.ganjlikMall, proj, uNight))
	if (doc.denizMall) group.add(denizMall(doc.denizMall, proj, uNight))
	if (doc.heydarMosque) group.add(heydarMosque(doc.heydarMosque, proj, uNight))
	if (doc.conventionCenter) group.add(conventionCenter(doc.conventionCenter, proj, uNight))
	if (doc.hilton) group.add(hilton(doc.hilton, proj, uNight))
	if (doc.parkBulvar) group.add(parkBulvar(doc.parkBulvar, proj, uNight))
	if (doc.tazaPir) group.add(tazaPir(doc.tazaPir, proj, uNight))
	if (doc.jumaMosque) group.add(jumaMosque(doc.jumaMosque, proj, uNight))
	if (doc.bibiHeybat) group.add(bibiHeybat(doc.bibiHeybat, proj, uNight))
	if (doc.gymnasticsArena) group.add(gymnasticsArena(doc.gymnasticsArena, proj, uNight))
	if (doc.oldStation) {
		// a holder with no geometry yet: the grounding pass lifts it, the model drops in when it has loaded
		const s = doc.oldStation, holder = new THREE.Group(), [x, z] = proj(...s.at)
		holder.position.set(x, 0, z)
		loadGLB(new URL('../data/models/old_station.glb?v=1', import.meta.url)).then(m => { if (m) { placeModel(holder, mergeByMaterial(solidify(m)), s); terrainMode(holder, 'off') } })
		group.add(holder)
	}
	// 3D Warehouse models: georeferenced (origin at their lon/lat, north -Z, metres), base already at y = 0
	// 3D Warehouse models stream in nearest the camera first, three at a time, so the page does not wait on
	// their ~20 MB (the generic buildings under them are already gone: a far one is briefly a gap)
	const whQueue = []
	for (const w of doc.warehouse || []) {
		const holder = new THREE.Group(), [x, z] = proj(...w.at)
		holder.position.set(x, 0, z)
		if (w.sy) holder.scale.y = w.sy // a model drawn too low (the Heydar Aliyev Center's is 62 m of the real 74)
		group.add(holder)
		whQueue.push({ w, holder, x, z })
	}
	// copies of the ordinary block models on their twins (scripts/reuse_blocks.mjs): one InstancedMesh per
	// part of the model, each copy level on the lowest ground under its outline. Outside `group`, which the
	// page grounds as a whole per child.
	const reuse = new THREE.Group(), byModel = {}
	for (const c of doc.blockReuse || []) (byModel[c.model] ||= []).push(c)
	const copyBlocks = (w, model) => {
		const C = byModel[w.name]; if (!C) return
		const [ax, az] = proj(...w.at), R = w.ring.map(p => { const [x, z] = proj(...p); return [x - ax, z - az] })
		const place = C.map(c => {
			const [x, z] = proj(...c.at), cs = Math.cos(c.rot), sn = Math.sin(c.rot)
			let y = Infinity
			for (const [u, v] of R) y = Math.min(y, (ground || baseAt)(x + u * cs + v * sn, z - u * sn + v * cs))
			return new THREE.Matrix4().makeRotationY(c.rot).setPosition(x, Number.isFinite(y) ? y : 0, z)
		})
		// each part's transform within the model (the model sits in its holder, already placed in the city)
		model.parent.updateMatrixWorld(true)
		const inv = model.parent.matrixWorld.clone().invert(), M = new THREE.Matrix4(), rel = new THREE.Matrix4()
		model.traverse(o => {
			if (!o.isMesh) return
			rel.multiplyMatrices(inv, o.matrixWorld)
			const im = new THREE.InstancedMesh(o.geometry, o.material, place.length)
			place.forEach((P, i) => im.setMatrixAt(i, M.multiplyMatrices(P, rel)))
			im.castShadow = im.receiveShadow = true
			im.computeBoundingSphere()
			reuse.add(im)
		})
		terrainMode(reuse, 'off')
	}
	// a model's glazing drawn as a matte photo of the glass (the İçərişəhər pyramid): make it glass, so it meets the
	// model's clear glass as glass and catches the sky
	const glassy = (m, names) => m.traverse(o => {
		if (!o.isMesh || !names.includes(o.material.name)) return
		Object.assign(o.material, { metalness: 0.45, roughness: 0.15, envMapIntensity: 0.55 })
	})
	// a loaded model is static from here on: drop the empty nodes its file brought along (thousands of them,
	// once its meshes are joined) and stop three.js recomputing its matrices every frame
	const settle = m => {
		const prune = o => {
			for (const c of [...o.children]) prune(c)
			if (o !== m && !o.children.length && !o.isMesh && !o.isLine && !o.isPoints && !o.isLight && !o.isCamera && !o.isBone) o.removeFromParent()
		}
		prune(m)
		singlePass(m)
		m.updateMatrixWorld(true)
		m.traverse(o => { o.matrixAutoUpdate = false })
		m.matrixWorldAutoUpdate = false
	}
	let whBusy = 0
	const NO_ATLAS = /[?&]noatlas\b/.test(location.search) // for comparing: the models merged by material only
	// once every model is in, their texture arrays are joined (glb.mjs joinAtlases); ?nojoin for comparing
	let join = /[?&]nojoin\b/.test(location.search) ? 'done' : 'waiting'
	const joinWhenIn = () => {
		if (join !== 'waiting' || whQueue.length || whBusy || atlasPending()) return
		join = 'joining'
		joinAtlases(group, { minPx: 5, others: [reuse] }).catch(e => console.warn('joinAtlases', e)).finally(() => { join = 'done' })
	}
	const whPump = cam => {
		while (whBusy < 3 && whQueue.length) {
			let best = 0, bd = Infinity
			for (let i = 0; i < whQueue.length; i++) { const q = whQueue[i], d = (q.x - cam.x) ** 2 + (q.z - cam.z) ** 2; if (d < bd) { bd = d; best = i } }
			const { w, holder } = whQueue.splice(best, 1)[0]
			whBusy++
			loadGLB(new URL(`../${w.file}?v=6`, import.meta.url)).then(m => { if (m) { holder.add(solidify(m)); if (w.style) cityLike(m, w.win ? null : uNight); if (w.name === 'flame_towers') flameModel(m); if (FLOODLIT.has(w.name)) floodlit(m, uNight); if (w.win) litWindows(m, uNight, w.win); if (w.glass) glassy(m, w.glass); mergeByMaterial(m); terrainMode(holder, 'off'); const done = () => { terrainMode(holder, 'off'); copyBlocks(w, m); settle(m) }; if (w.name === 'flame_towers' || NO_ATLAS) done(); else atlasModel(m).then(done, e => { console.warn('atlas', w.name, e); done() }) } }).finally(() => whBusy--)
		}
	}
	if (doc.flamePodium && ground) group.add(flamePodium(doc.flamePodium, proj, uNight, ground))
	if (doc.maidenTower) group.add(maidenTower(doc.maidenTower, proj, uNight, new URL('../data/models/maiden_tower.bin?v=2', import.meta.url)))

	// obstruction lights: TV tower (tip + pod), flagpole, every roof above 75 m
	const tops = [tv.top, ...tv.extra, fp.top, ...cres.tips, ...socar.tips, ...pbt.flatMap(t => t.tips)]
	const isModel = makeLandmarkFilter(doc)
	for (const b of buildings) {
		if (b.h < 75 || isModel(b) || isFlameTower(b)) continue
		const [lon, lat] = ringCentroid(b.r)
		const [x, z] = proj(lon, lat)
		tops.push(new THREE.Vector3(x, b.h + 1.5, z))
	}
	for (const t of tops) t.y += baseAt(t.x, t.z)
	// the Flame Towers stand on their podium's plaza (index.html)
	const flameBase = doc.flamePodium && ground ? podiumTop(doc.flamePodium, proj, ground) : null
	const flameB = buildings.filter(isFlameTower), flameAt = tops.length
	for (const t of flameTips(flameB, proj)) { t.y += flameBase ?? baseAt(t.x, t.z); tops.push(t) }
	const av = aviationLights(tops, uNight)
	group.add(av.obj)
	// the downloaded Flame Towers model (data/warehouse.json) replaces the lofted towers once it loads: the
	// LED show moves onto its surfaces and the towers' aviation lights onto its tips; the page then hides
	// its own towers (api.onFlameModel)
	const flameModel = m => {
		group.updateMatrixWorld(true)
		const tips = flameShowOnModel(m, flameB, proj, uNight, uTime), P = av.obj.geometry.attributes.position
		tips.forEach((t, i) => P.setXYZ(flameAt + i, t.x, t.y, t.z))
		P.needsUpdate = true
		av.obj.geometry.computeBoundingSphere()
		api.onFlameModel?.()
	}

	const api = { group, reuse, lights: av.obj, setWind: fp.setWind, onFlameModel: null, busy: () => whQueue.length + whBusy + atlasPending() + (join === 'done' ? 0 : 1), update(cam) { fp.update(); eye.update(); av.update(uTime.value); if (cam && whQueue.length) whPump(cam); joinWhenIn() } }
	return api
}
