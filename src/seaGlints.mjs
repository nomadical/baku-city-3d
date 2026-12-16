// Night reflections on the sea: bright lights mirrored in the water, each broken by the waves into a
// shimmering column toward the viewer. The sea's own rippled normal (surfaceDetail.detailSea) reflects the
// view ray; every light within reach adds a glint where that ray points at it, as wide as the light looks
// from the water plus a little blur. Lights: the Flame Towers (stacked points up each tower, in the colour
// of their fire), the seaside promenade lamps nearest the camera, and fixed ones passed in.
// Only the N lights nearest the camera are sent each frame (N = 48, phones 16).
import * as THREE from 'three'

export function seaGlints(mat, uNight, { n = 48 } = {}) {
	const uL = { value: Array.from({ length: n }, () => new THREE.Vector4(0, -1e5, 0, 1)) } // xyz, radius (m)
	const uC = { value: Array.from({ length: n }, () => new THREE.Vector3()) } // colour x strength
	const prev = mat.onBeforeCompile
	mat.onBeforeCompile = (sh, r) => {
		prev?.call(mat, sh, r)
		sh.uniforms.uGlintL = uL; sh.uniforms.uGlintC = uC; sh.uniforms.uGlintNight = uNight
		sh.fragmentShader = sh.fragmentShader
			.replace('#include <common>', `#include <common>\nuniform vec4 uGlintL[${n}]; uniform vec3 uGlintC[${n}]; uniform float uGlintNight;`)
			.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
				if (uGlintNight > 0.01) {
					vec3 nW = normalize(inverseTransformDirection(normal, viewMatrix));
					vec3 V = normalize(sdW - cameraPosition);
					vec3 R = reflect(V, nW), R0 = vec3(V.x, -V.y, V.z); // rippled and flat mirror
					// sideways the column follows the flat mirror, jittered a little by the waves so its edges shimmer
					float azR = atan(R0.z, R0.x) + 0.25 * (atan(R.z, R.x) - atan(R0.z, R0.x));
					vec3 acc = vec3(0.0);
					for (int i = 0; i < ${n}; i++) {
						vec3 d = uGlintL[i].xyz - sdW;
						float dist = length(d);
						vec3 dn = d / dist;
						float rho = uGlintL[i].w / dist;
						// off the light sideways (azimuth) and up and down (elevation): the waves tilt the mirror far
						// more along the view than across it, so the reflection is a narrow column toward the viewer
						float az = azR - atan(dn.z, dn.x);
						az = az - 6.2832 * floor(az / 6.2832 + 0.5);
						float el = R.y - dn.y;
						float sa = rho + 0.003, se = rho + 0.05;
						acc += uGlintC[i] * exp(-az * az / (sa * sa) - el * el / (se * se));
					}
					totalEmissiveRadiance += acc * uGlintNight;
				}`)
	}
	const prevKey = mat.customProgramCacheKey?.bind(mat)
	mat.customProgramCacheKey = () => (prevKey ? prevKey() : '') + '-glints' + n
	mat.needsUpdate = true

	let lights = []
	return {
		// [{ x, y, z, r, c: [r, g, b] }]
		set(list) { lights = list },
		// time: the Flame Towers' show clock (the uTime their LED shader runs on)
		update(cam, time = 0) {
			for (const l of lights) if (l.t !== undefined) flameShowColour(l.t, time, l.c)
			// the always-on ones (the Flame Towers) first, then the nearest
			const near = lights.map(l => [l, l.always ? -1 : (l.x - cam.x) ** 2 + (l.z - cam.z) ** 2]).sort((a, b) => a[1] - b[1])
			for (let i = 0; i < n; i++) {
				const l = near[i]?.[0]
				if (l) { uL.value[i].set(l.x, l.y, l.z, l.r); uC.value[i].set(...l.c) }
				else { uL.value[i].set(0, -1e5, 0, 1); uC.value[i].set(0, 0, 0) }
			}
		},
	}
}

// the Flame Towers: OSM centroid and height (data/buildings.json), points a fifth to nine tenths up
export function flameTowerLights(towers, proj, ground) {
	const out = []
	for (const b of towers) {
		const r = b.r.slice(0, -1), lon = r.reduce((a, p) => a + p[0], 0) / r.length, lat = r.reduce((a, p) => a + p[1], 0) / r.length
		const [x, z] = proj(lon, lat), g = ground(x, z)
		for (let k = 0; k < 5; k++) {
			const t = 0.2 + 0.175 * k
			out.push({ x, y: g + b.h * t, z, r: 16 * (1.1 - t * 0.6), t, c: [0.7, 0.3, 0.06], always: true })
		}
	}
	return out
}

// the colour of the towers' LED show at height t (0..1 up the tower), following FLAME_SHOW in nightLayers.mjs:
// a 60 s cycle of fire, the flag (green, red and blue bands bottom to top) and water filling them up
const smooth = (a, b, x) => { const u = Math.min(1, Math.max(0, (x - a) / (b - a))); return u * u * (3 - 2 * u) }
function flameShowColour(t, time, out) {
	const ph = ((time % 60) + 60) % 60
	const wFlag = smooth(37, 39, ph) * (1 - smooth(50, 52, ph))
	const wWater = smooth(50, 52, ph) * (1 - smooth(58, 60, ph))
	const wFire = 1 - wFlag - wWater
	const k = 1.15 - 0.7 * t // the fire thins toward the tips
	const fire = [1.0 * k, 0.42 * k, 0.05 * k]
	const flag = t < 0.08 ? [0, 0, 0] : t < 0.32 ? [0.05, 0.45, 0.04] : t < 0.56 ? [0.85, 0.02, 0.04] : t < 0.8 ? [0.0, 0.32, 0.85] : [0, 0, 0]
	const lvl = Math.min(1, Math.max(0, (ph - 51) / 7)) * 1.1 - 0.05
	const water = t < lvl ? [0.08, 0.38, 0.85] : [0, 0, 0]
	for (let i = 0; i < 3; i++) out[i] = 0.7 * (fire[i] * wFire + flag[i] * 0.75 * wFlag + water[i] * wWater)
}
