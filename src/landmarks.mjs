// Landmarks: hand-made models placed on real OSM positions/footprints (data/landmarks.json):
// TV Tower, National Flag Square flagpole + flag, Baku Eye, Crystal Hall LED facade,
// Heydar Aliyev Center shell, and blinking aviation lights on tall buildings.
import { isFlameTower, flameTips } from './nightLayers.mjs?v=5'
import * as THREE from 'three'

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
	const rings = [doc.crystalHall, doc.heydarAliyevCenter, doc.crescent, doc.maidenTower].filter(Boolean).map(x => x.ring)
	return b => rings.some(r => pointInRing(ringCentroid(b.r), r))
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
	const uGrade = { value: new THREE.Vector3(0.47, 0.37, 0.26) }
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
					diffuseColor.rgb *= stone / max(uLight, vec3(0.001));
					// calibrated against the simulator's render: this scene's cool sky and ambient light
					// lift and grey warm stone, so the albedo is taken down and warmed to land on the same tone
					diffuseColor.rgb *= uGrade;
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
	const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 1.8, spec.h, 16), new THREE.MeshStandardMaterial({ color: 0xe8e8e8, metalness: 0.6, roughness: 0.3 }))
	pole.position.set(x, spec.h / 2, z)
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
	flag.position.set(x, spec.h - Hf / 2 - 1, z)
	flag.rotation.y = -60 * DEG // default: streams south-east, as in the Khazri (north wind)
	flag.castShadow = true
	group.add(flag)
	// wind FROM `from` degrees: the flag streams toward from+180; local +x must point that way
	const setWind = (from, speed) => { flag.rotation.y = (90 - (from + 180)) * DEG; uWind.value = speed }
	return { group, setWind, top: new THREE.Vector3(x, spec.h + 1, z), update: () => { mat.emissiveIntensity = 0.45 * uNight.value } }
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

// ---------- Crystal Hall: extruded footprint with a faceted LED facade ----------
function crystalHall(spec, proj, uNight, uTime) {
	const shape = new THREE.Shape()
	spec.ring.forEach(([lon, lat], i) => { const [x, z] = proj(lon, lat); i ? shape.lineTo(x, -z) : shape.moveTo(x, -z) })
	const g = new THREE.ExtrudeGeometry(shape, { depth: spec.h, bevelEnabled: false })
	g.rotateX(-Math.PI / 2)
	const mat = new THREE.MeshStandardMaterial({ color: 0xb8c4cf, metalness: 0.55, roughness: 0.25, flatShading: true })
	mat.onBeforeCompile = sh => {
		sh.uniforms.uNight = uNight
		sh.uniforms.uTime = uTime
		sh.vertexShader = sh.vertexShader
			.replace('#include <common>', '#include <common>\nvarying vec3 vWPos;')
			.replace('#include <begin_vertex>', '#include <begin_vertex>\nvWPos = (modelMatrix * vec4(transformed,1.0)).xyz;')
		sh.fragmentShader = sh.fragmentShader
			.replace('#include <common>', '#include <common>\nuniform float uNight; uniform float uTime; varying vec3 vWPos;')
			.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
				{
					// diamond facets, each its own colour, a wave of hue sweeping round the hall
					vec2 p = vec2(vWPos.x + vWPos.z, vWPos.y * 1.6) / 6.0;
					vec2 d = vec2(p.x + p.y, p.x - p.y);
					vec2 cell = floor(d);
					vec2 f = fract(d);
					float edge = smoothstep(0.0, 0.08, min(min(f.x, f.y), min(1.0 - f.x, 1.0 - f.y)));
					float h = fract(sin(dot(cell, vec2(12.9898, 78.233))) * 43758.5453);
					vec3 c = 0.5 + 0.5 * cos(6.2832 * (uTime * 0.06 + h * 0.25 + (vWPos.x - vWPos.z) * 0.004 + vec3(0.0, 0.33, 0.67)));
					totalEmissiveRadiance += c * edge * (0.7 + 0.6 * h) * uNight * 1.4;
				}`)
	}
	const m = new THREE.Mesh(g, mat)
	m.castShadow = true; m.receiveShadow = true
	return m
}

// ---------- Heydar Aliyev Center: one flowing shell over the footprint ----------
function hacShell(spec, proj, uNight) {
	// Heydar Aliyev Center (Zaha Hadid). OSM has only the outline, so the roof is modelled from photos:
	// the shell peaks near the west end (spec.h, 74 m), dips, rises to a lower second wave, and sweeps
	// down into the plaza at the east end. Along the south front it lifts off the ground over a tall
	// glazed facade; elsewhere it meets the ground. Shape is an approximation, not survey data.
	const P = spec.ring.slice(0, -1).map(([lon, lat]) => proj(lon, lat))
	let a = P[0], b = P[0], best = 0
	for (const p of P) for (const q of P) { const d = Math.hypot(p[0] - q[0], p[1] - q[1]); if (d > best) { best = d; a = p; b = q } }
	if (b[0] < a[0]) [a, b] = [b, a] // a = west end, b = east end
	const ax = [(b[0] - a[0]) / best, (b[1] - a[1]) / best]
	const nrm = [-ax[1], ax[0]] // points south-ish (+z) when ax points east
	const C = P.reduce((s, p) => [s[0] + p[0] / P.length, s[1] + p[1] / P.length], [0, 0])
	const closest = (x, z) => { // nearest point on the outline and its distance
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
	const g2 = (u, c, w) => Math.exp(-(((u - c) / w) ** 2))
	const crest = u => spec.h * Math.max(g2(u, 0.3, 0.2), 0.66 * g2(u, 0.7, 0.15), 0.5 * g2(u, 0.5, 0.22), 0.12 * (1 - u))
	const smooth = (e0, e1, x) => { const t = Math.min(Math.max((x - e0) / (e1 - e0), 0), 1); return t * t * (3 - 2 * t) }
	// height the shell's edge stands at: lifted over the glazed south front under the two waves
	const lift = (x, z) => {
		const u = Math.min(Math.max(((x - a[0]) * ax[0] + (z - a[1]) * ax[1]) / best, 0), 1)
		const side = ((x - C[0]) * nrm[0] + (z - C[1]) * nrm[1]) // >0 south of the axis
		const south = smooth(-5, 25, side)
		return crest(u) * (0.5 * south + 0.1 * (1 - south)) * smooth(0.06, 0.2, u) * (1 - smooth(0.8, 0.95, u))
	}
	const heightAt = (x, z, d) => {
		const u = Math.min(Math.max(((x - a[0]) * ax[0] + (z - a[1]) * ax[1]) / best, 0), 1)
		const e = lift(x, z)
		return e + (crest(u) - e) * (1 - Math.exp(-d / 20))
	}
	let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity
	for (const [x, z] of P) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z) }
	// grid height field; vertices outside the outline are pulled onto it, so the edge follows OSM exactly
	const step = 2.5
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
	for (let i = 0; i < P.length; i++) {
		const p0 = P[i], p1 = P[(i + 1) % P.length]
		const L = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]), n = Math.max(1, Math.ceil(L / 3))
		for (let s = 0; s < n; s++) {
			const A = [p0[0] + (p1[0] - p0[0]) * s / n, p0[1] + (p1[1] - p0[1]) * s / n]
			const B = [p0[0] + (p1[0] - p0[0]) * (s + 1) / n, p0[1] + (p1[1] - p0[1]) * (s + 1) / n]
			const hA = lift(A[0], A[1]), hB = lift(B[0], B[1])
			if (hA < 1.5 && hB < 1.5) continue
			const inA = [A[0] + (C[0] - A[0]) * 0.03, A[1] + (C[1] - A[1]) * 0.03], inB = [B[0] + (C[0] - B[0]) * 0.03, B[1] + (C[1] - B[1]) * 0.03]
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
				float frame = max(step(0.92, fract(vG.x / 3.0)), step(0.94, fract(vG.y / 4.5)));
				diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.55, 0.6, 0.65), frame * 0.35);`)
			.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
				// lit foyer behind the glass at night
				totalEmissiveRadiance += vec3(1.0, 0.86, 0.62) * 0.55 * uNight * (1.0 - 0.5 * step(0.92, fract(vG.x / 3.0)));`)
	}
	const glass = new THREE.Mesh(gg, glassMat)
	const grp = new THREE.Group()
	grp.add(shell, glass)
	return grp
}

// ---------- Crescent Hotel: an upright ring with an arch opening, standing on its OSM slab ----------
function crescentTower(spec, proj, uNight) {
	const P = spec.ring.slice(0, -1).map(([lon, lat]) => proj(lon, lat))
	// slab axes from the footprint: long side = crescent width, short side = its depth
	const e1 = [P[1][0] - P[0][0], P[1][1] - P[0][1]], e2 = [P[2][0] - P[1][0], P[2][1] - P[1][1]]
	const [long, short] = Math.hypot(...e1) >= Math.hypot(...e2) ? [e1, e2] : [e2, e1]
	const L = Math.hypot(...long), D = Math.hypot(...short)
	// A closed ring on a podium: a thin band arcs over the top and down the left; the right side is a
	// straight vertical slab; the arch-shaped opening starts above the podium (after the architect's renders).
	const R = spec.h / 2, sx = L / 2 / R // stretch sideways to the slab's length
	// opening, fitted to the renders (units of R, circle centre at (0, 1)): an elliptical arch whose
	// left side curves down to the podium roof, cut on the right by the slab's straight face
	const cx = 0, cy = 0.75, rx = 0.6, ry = 0.63, holeBottom = 0.36, slabX = 0.41
	const N = 96
	const shape = new THREE.Shape()
	for (let i = 0; i <= N; i++) { const a = (i / N) * 2 * Math.PI; const x = R * Math.sin(a) * sx, y = R - R * Math.cos(a); i ? shape.lineTo(x, y) : shape.moveTo(x, y) }
	// angle t from straight up, clockwise: x = cx + rx sin t, y = cy + ry cos t
	const t0 = -Math.acos((holeBottom - cy) / ry), t1 = Math.asin((slabX - cx) / rx)
	const hole = new THREE.Path()
	for (let i = 0; i <= N; i++) {
		const t = t0 + ((t1 - t0) * i) / N
		// mirrored so the slab sits on the east side, as seen from the city (north) in the renders
		const x = -R * (cx + rx * Math.sin(t)) * sx, y = R * (cy + ry * Math.cos(t))
		i ? hole.lineTo(x, y) : hole.moveTo(x, y)
	}
	hole.lineTo(-R * slabX * sx, R * holeBottom)
	hole.closePath()
	shape.holes.push(hole)
	const g = new THREE.ExtrudeGeometry(shape, { depth: D, bevelEnabled: false, curveSegments: 1 })
	g.translate(0, 0, -D / 2)
	const mat = new THREE.MeshStandardMaterial({ color: 0xb4c6d4, metalness: 0.35, roughness: 0.22, envMapIntensity: 1.0 })
	mat.onBeforeCompile = sh => {
		sh.uniforms.uNight = uNight
		sh.vertexShader = sh.vertexShader
			.replace('#include <common>', '#include <common>\nvarying vec3 vL; varying vec3 vLN;')
			.replace('#include <begin_vertex>', '#include <begin_vertex>\nvL = position; vLN = objectNormal;')
		sh.fragmentShader = sh.fragmentShader
			.replace('#include <common>', '#include <common>\nuniform float uNight; varying vec3 vL; varying vec3 vLN;')
			.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
				{
					// floors and window bays on the glass faces; the curved edges stay dark
					float face = step(0.7, abs(vLN.z));
					float row = step(0.3, fract(vL.y / 3.6)) * step(fract(vL.y / 3.6), 0.85);
					float col = step(0.2, fract(vL.x / 3.0));
					vec2 cell = floor(vec2(vL.x / 3.0, vL.y / 3.6));
					float rr = fract(sin(dot(cell, vec2(12.9898, 78.233))) * 43758.5453);
					totalEmissiveRadiance += face * row * col * step(0.45, rr) * vec3(1.0, 0.8, 0.55) * uNight * (0.6 + rr);
				}`)
	}
	const m = new THREE.Mesh(g, mat)
	m.castShadow = true; m.receiveShadow = true
	const C = P.reduce((a, p) => [a[0] + p[0] / P.length, a[1] + p[1] / P.length], [0, 0])
	m.position.set(C[0], 0, C[1])
	m.rotation.y = Math.atan2(-long[1], long[0]) // local x along the slab
	const tips = [new THREE.Vector3(0, spec.h + 1, 0).add(m.position)]
	// low curved podium wrapping the base, as in the renders
	const pod = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 18, 48), new THREE.MeshStandardMaterial({ color: 0xe9ecef, roughness: 0.5 }))
	pod.scale.set(L * 0.6, 1, D * 2.2)
	pod.position.y = 9
	pod.castShadow = true; pod.receiveShadow = true
	m.add(pod)
	return { mesh: m, tips }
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

export function buildLandmarks(doc, buildings, proj, uNight, uTime) {
	const group = new THREE.Group()
	const tv = tvTower(doc.tvTower.at, doc.tvTower.h, proj, uNight, uTime)
	group.add(tv.mesh)
	const fp = flagpole(doc.flagpole, proj, uNight, uTime)
	group.add(fp.group)
	const eye = bakuEye(doc.bakuEye, proj, uNight, uTime)
	group.add(eye.group)
	group.add(crystalHall(doc.crystalHall, proj, uNight, uTime))
	group.add(hacShell(doc.heydarAliyevCenter, proj, uNight))
	// tolerate a stale cached landmarks.json without this entry
	const cres = doc.crescent ? crescentTower(doc.crescent, proj, uNight) : { tips: [] }
	if (cres.mesh) group.add(cres.mesh)
	if (doc.maidenTower) group.add(maidenTower(doc.maidenTower, proj, uNight, new URL('../data/models/maiden_tower.bin?v=2', import.meta.url)))

	// obstruction lights: TV tower (tip + pod), flagpole, every roof above 75 m
	const tops = [tv.top, ...tv.extra, fp.top, ...cres.tips, ...flameTips(buildings.filter(isFlameTower), proj)]
	const isModel = makeLandmarkFilter(doc)
	for (const b of buildings) {
		if (b.h < 75 || isModel(b) || isFlameTower(b)) continue
		const [lon, lat] = ringCentroid(b.r)
		const [x, z] = proj(lon, lat)
		tops.push(new THREE.Vector3(x, b.h + 1.5, z))
	}
	const av = aviationLights(tops, uNight)
	group.add(av.obj)

	return { group, setWind: fp.setWind, update() { fp.update(); eye.update(); av.update(uTime.value) } }
}
