// Surface detail without texture files: shader patches (world-space procedural noise) for the
// ground, parks, roads and sea, daytime facades for the merged building mesh, and rooftop clutter.
import * as THREE from 'three'

export const NOISE = `
	float sdHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
	float sdNoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
		return mix(mix(sdHash(i), sdHash(i + vec2(1, 0)), f.x), mix(sdHash(i + vec2(0, 1)), sdHash(i + vec2(1, 1)), f.x), f.y); }
	float sdFbm(vec2 p) { float v = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { v += a * sdNoise(p); p *= 2.03; a *= 0.5; } return v; }
`

// add a world-position varying to a standard material and run `body` (GLSL) after the colour is known
function patchColour(mat, body, extraUniforms = {}) {
	const prev = mat.onBeforeCompile
	mat.onBeforeCompile = (sh, r) => {
		prev?.call(mat, sh, r)
		Object.assign(sh.uniforms, extraUniforms)
		const decl = Object.keys(extraUniforms).map(k => `uniform float ${k};`).join('\n')
		sh.vertexShader = sh.vertexShader
			.replace('#include <common>', '#include <common>\nvarying vec3 sdW;')
			.replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nsdW = (modelMatrix * vec4(transformed, 1.0)).xyz;')
		sh.fragmentShader = sh.fragmentShader
			.replace('#include <common>', `#include <common>\nvarying vec3 sdW;\n${decl}\n${NOISE}`)
			.replace('#include <color_fragment>', `#include <color_fragment>\n{ float sdFar = clamp(length(vViewPosition) / 2500.0, 0.0, 1.0);\n${body}\n}`)
	}
	let h = 0
	for (let i = 0; i < body.length; i++) h = (h * 31 + body.charCodeAt(i)) | 0
	mat.customProgramCacheKey = () => 'sd-' + h
	mat.needsUpdate = true
}

// dusty Absheron ground: big sand/dirt patches plus fine grit that fades out with distance
export function detailGround(mat) {
	patchColour(mat, `
		float big = sdFbm(sdW.xz / 420.0);
		float fine = sdNoise(sdW.xz / 6.0);
		diffuseColor.rgb *= mix(0.78, 1.18, big) * mix(mix(0.9, 1.08, fine), 1.0, sdFar);`)
}

// parks: mottled grass, lighter worn patches
export function detailGrass(mat) {
	patchColour(mat, `
		float m = sdFbm(sdW.xz / 28.0);
		float worn = smoothstep(0.62, 0.8, sdFbm(sdW.xz / 90.0 + 7.3));
		diffuseColor.rgb *= mix(mix(0.72, 1.15, m), 1.0, sdFar * 0.6);
		diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.42, 0.38, 0.3) * length(diffuseColor.rgb), worn * 0.45 * (1.0 - sdFar));`)
}

// asphalt: grain and patched repairs
export function detailRoads(mat) {
	patchColour(mat, `
		float grain = sdNoise(sdW.xz / 1.5);
		float patchy = smoothstep(0.55, 0.7, sdNoise(sdW.xz / 18.0 + 3.1));
		diffuseColor.rgb *= mix(mix(0.88, 1.1, grain) * mix(1.0, 0.82, patchy), 1.0, sdFar);`)
}

// sea: summed travelling waves perturb the normal so the sun glints; amplitude follows the wind
export function detailSea(mat, uTime, uWave) {
	const prev = mat.onBeforeCompile
	mat.onBeforeCompile = (sh, r) => {
		prev?.call(mat, sh, r)
		sh.uniforms.uTime = uTime
		sh.uniforms.uWave = uWave
		sh.vertexShader = sh.vertexShader
			.replace('#include <common>', '#include <common>\nvarying vec3 sdW;')
			.replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nsdW = (modelMatrix * vec4(transformed, 1.0)).xyz;')
		sh.fragmentShader = sh.fragmentShader
			.replace('#include <common>', '#include <common>\nvarying vec3 sdW;\nuniform float uTime, uWave;\n' + NOISE)
			.replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
				{
					// gradient of a few directional waves + noise chop, fading with distance
					vec2 p = sdW.xz; vec2 g = vec2(0.0);
					vec2 d1 = normalize(vec2(0.8, 0.6)), d2 = normalize(vec2(-0.3, 1.0)), d3 = normalize(vec2(1.0, -0.4));
					g += d1 * cos(dot(p, d1) * 0.09 - uTime * 0.9) * 0.09;
					g += d2 * cos(dot(p, d2) * 0.16 - uTime * 1.3) * 0.06;
					g += d3 * cos(dot(p, d3) * 0.27 - uTime * 1.7) * 0.04;
					vec2 q = p / 14.0 + uTime * 0.05;
					g += (vec2(sdNoise(q + vec2(0.1, 0.0)), sdNoise(q + vec2(0.0, 0.1))) - sdNoise(q)) * 2.0;
					float fade = 1.0 - clamp(length(vViewPosition) / 6000.0, 0.0, 0.85);
					vec3 nW = normalize(vec3(-g.x * uWave * fade, 1.0, -g.y * uWave * fade));
					normal = normalize((viewMatrix * vec4(nW, 0.0)).xyz);
				}`)
	}
	mat.customProgramCacheKey = () => 'sd-sea'
	mat.needsUpdate = true
}

// GLSL for the merged building mesh: daytime facades. Expects vWPos, vWNrm, aB = (class, height, seed),
// and the same window grid the night shader lights (fh 3.6 m, ww 4.2 m), so lit windows sit in the glass.
export const FACADE_DAY = `
	{
		float k = vB.x, bh = vB.y, seed = vB.z;
		float wallF = (1.0 - step(0.6, abs(vWNrm.y))) * step(-0.5, k); // k -1: inner parapet faces
		float fh = 3.6, ww = 4.2;
		float fy = fract(vWPos.y / fh);
		float row = step(0.30, fy) * step(fy, 0.82);
		// horizontal coordinate along the wall (matches the night shader's columns and cells)
		vec2 tg = normalize(vec2(-vWNrm.z, vWNrm.x) + 1e-5);
		float u = dot(vWPos.xz, tg);
		float cx = fract(u / ww);
		float colm = step(0.25, cx) * step(cx, 0.80);
		float frame = colm * (1.0 - step(0.3, cx) * step(cx, 0.75) * step(0.35, fy) * step(fy, 0.77)); // lighter frame ring
		// same rule as the wall colours: tall residential-untyped (k 0) or commercial (k 2) = glass tower
		float tower = step(45.0, bh) * max(1.0 - step(0.5, k), 1.0 - step(0.5, abs(k - 2.0)));
		float house = 1.0 - step(8.0, bh);
		vec3 glass = vec3(0.10, 0.13, 0.17);
		// slab edge every floor, a touch lighter than the wall
		float slab = step(0.93, fy) * wallF * (1.0 - tower);
		diffuseColor.rgb *= 1.0 + slab * 0.18;
		// stone plinth at the foot and a cornice under the parapet (shadow line below a lighter band)
		float plain = wallF * (1.0 - tower) * step(6.0, bh);
		float para = bh >= 40.0 ? 1.2 : 0.8;
		diffuseColor.rgb *= 1.0 - 0.28 * plain * step(vWPos.y, 0.8);
		diffuseColor.rgb *= 1.0 + 0.16 * plain * step(bh - 0.4, vWPos.y);
		diffuseColor.rgb *= 1.0 - 0.22 * plain * step(bh - para - 0.3, vWPos.y) * step(vWPos.y, bh - para);
		// roofs: corrugated ribs down the slope of tin roofs, membrane patches on flat ones
		if (vWNrm.y > 0.6) {
			float pitched = 1.0 - step(0.985, vWNrm.y);
			vec2 sd = normalize(vWNrm.xz + 1e-5);
			float across = dot(vWPos.xz, vec2(-sd.y, sd.x));
			diffuseColor.rgb *= 1.0 - 0.2 * pitched * smoothstep(0.3, 0.5, abs(fract(across / 0.5) - 0.5));
			float stain = sdFbm(vWPos.xz / 7.0 + seed * 31.0);
			diffuseColor.rgb *= mix(1.0, 0.82 + 0.32 * stain, 1.0 - pitched);
			roughnessFactor = mix(roughnessFactor, 0.55, pitched);
			metalnessFactor = mix(metalnessFactor, 0.35, pitched);
		}
		if (tower > 0.5) {
			// curtain wall: glass everywhere, thin mullions and spandrels
			float mull = step(0.94, fract(u / 1.6));
			float span = step(0.88, fy);
			float g = wallF * (1.0 - max(mull, span));
			diffuseColor.rgb = mix(diffuseColor.rgb, glass + vec3(0.04, 0.07, 0.1) * seed, g * 0.75);
			roughnessFactor = mix(roughnessFactor, 0.12, g);
			metalnessFactor = mix(metalnessFactor, 0.55, g);
		} else {
			// punched windows; houses get fewer, industry almost none
			vec2 cell = floor(vec2(u, vWPos.y) / vec2(ww, fh));
			float rr = fract(sin(dot(cell, vec2(41.3, 17.9))) * 9731.17);
			float keep = house > 0.5 ? step(0.45, rr) : (k > 2.5 && k < 3.5 ? step(0.9, rr) : 1.0);
			float win = row * colm * wallF * keep;
			// shopfront band at street level on taller blocks
			float shop = step(vWPos.y, 4.2) * step(0.6, vWPos.y) * step(12.0, bh) * wallF * colm;
			float g = max(win, shop);
			diffuseColor.rgb = mix(diffuseColor.rgb, glass + vec3(0.05) * rr, g * 0.9);
			diffuseColor.rgb *= 1.0 + 0.25 * frame * row * wallF * keep; // window frames catch the light
			roughnessFactor = mix(roughnessFactor, 0.2, g);
			// faint balcony/AC clutter: darker specks under some windows
			diffuseColor.rgb *= 1.0 - 0.25 * step(0.82, rr) * step(0.18, fy) * step(fy, 0.3) * colm * wallF * (1.0 - house);
		}
	}
`

// rooftop clutter: AC units, stair/lift housings, and the water tanks on Baku roofs
export function buildRoofClutter(buildings, proj, skip = () => false) {
	let seed = 7
	const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
	const inside = ([x, z], P) => {
		let s = false
		for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
			const [xi, zi] = P[i], [xj, zj] = P[j]
			if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) s = !s
		}
		return s
	}
	const boxes = [], tanks = []
	for (const b of buildings) {
		if (b.h < 9 || b.mh || skip(b)) continue
		const P = b.r.slice(0, -1).map(([lon, lat]) => proj(lon, lat))
		let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity
		for (const [x, z] of P) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z) }
		const area = (maxX - minX) * (maxZ - minZ)
		if (area < 120) continue
		const n = Math.min(1 + Math.floor(area / 500), 6)
		for (let i = 0; i < n; i++) {
			const p = [minX + rnd() * (maxX - minX), minZ + rnd() * (maxZ - minZ)]
			if (!inside(p, P)) continue
			const r = rnd()
			if (r < 0.35 && b.h < 60) tanks.push({ x: p[0], z: p[1], y: b.h, s: 1 + rnd() * 0.8 })
			else if (r < 0.55 && i === 0) boxes.push({ x: p[0], z: p[1], y: b.h, w: 4 + rnd() * 3, d: 4 + rnd() * 3, h: 2.8 + rnd() * 0.8, c: 0.55 }) // stair housing
			else boxes.push({ x: p[0], z: p[1], y: b.h, w: 1.2 + rnd() * 1.6, d: 1 + rnd() * 1.2, h: 0.9 + rnd() * 0.8, c: 0.72 + rnd() * 0.2 }) // AC unit
		}
	}
	const group = new THREE.Group()
	const dummy = new THREE.Object3D(), col = new THREE.Color()
	const boxMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), new THREE.MeshStandardMaterial({ roughness: 0.8 }), boxes.length)
	boxes.forEach((b, i) => {
		dummy.position.set(b.x, b.y, b.z); dummy.scale.set(b.w, b.h, b.d); dummy.rotation.y = 0; dummy.updateMatrix()
		boxMesh.setMatrixAt(i, dummy.matrix); boxMesh.setColorAt(i, col.setScalar(b.c * 0.24))
	})
	const tankMesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.8, 0.8, 1.6, 10).translate(0, 0.8, 0), new THREE.MeshStandardMaterial({ roughness: 0.5 }), tanks.length)
	tanks.forEach((t, i) => {
		dummy.position.set(t.x, t.y, t.z); dummy.scale.setScalar(t.s); dummy.updateMatrix()
		tankMesh.setMatrixAt(i, dummy.matrix)
		tankMesh.setColorAt(i, rnd() < 0.6 ? col.setRGB(0.26, 0.27, 0.28) : col.setRGB(0.1, 0.16, 0.28)) // steel or blue plastic
	})
	for (const m of [boxMesh, tankMesh]) { m.castShadow = true; m.receiveShadow = true; group.add(m) }
	return { group, count: boxes.length + tanks.length }
}
