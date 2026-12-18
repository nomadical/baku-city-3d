// Streets from OSM: asphalt carriageways with lane markings, kerbed sidewalks, zebra crossings at the
// mapped crossing nodes, service lanes, footpaths and paved pedestrian squares. Markings are drawn in the
// shader from per-vertex street coordinates (distance along, offset across), so no textures are needed.
// Each street vertex also carries its clearance from the nearest junction (markings stop inside junctions)
// and its signed distance to the nearest crossing; extra vertices sit wherever those functions kink, so
// linear interpolation between vertices is exact.
import * as THREE from 'three'
import { NOISE } from './surfaceDetail.mjs?v=16'
import { streetArrays } from './streetsCore.mjs?v=1'
export { key, lanesOf, travelHwOf, sideOf, hwOf, kerbLaneOf, streetArrays } from './streetsCore.mjs?v=1'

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
	if (kind > 3.5) {
		// the Old City's lanes (kind 4): worn Absheron limestone setts, about 0.35 x 0.25 m in staggered rows,
		// each its own shade, dark sand in the joints, smoothed and darkened down the middle where people walk
		vec2 q = sdW.xz / vec2(0.36, 0.26);
		q.x += 0.5 * floor(q.y);
		vec2 f = abs(fract(q) - 0.5);
		float joint = smoothstep(0.40, 0.5, max(f.x * 1.1, f.y));
		float sett = sdNoise(floor(q) * 0.61);
		float nearS = 1.0 - smoothstep(40.0, 260.0, dist);
		diffuseColor.rgb *= vec3(1.6, 1.36, 1.0);
		diffuseColor.rgb *= mix(1.0, (0.86 + 0.24 * sett) * (1.0 - 0.3 * joint), nearS);
		diffuseColor.rgb *= mix(0.8, 1.06, sdFbm(sdW.xz / 25.0)); // patches, old repairs
	} else {
	vec2 t = kind > 1.5 ? sdW.xz / 0.9 : vec2(u / 0.6, a / 0.6); // squares: larger slabs on a world grid
	vec2 f = abs(fract(t) - 0.5);
	float joint = smoothstep(0.43, 0.5, max(f.x, f.y));
	float slab = sdNoise(floor(t) * 0.37);
	diffuseColor.rgb *= mix(1.0, (0.92 + 0.14 * slab) * (1.0 - 0.18 * joint), near);
	diffuseColor.rgb *= mix(0.86, 1.06, sdFbm(sdW.xz / 40.0)); // grime
	// granite kerb along the carriageway edge
	if (kind < 0.5 && a < 0.3) diffuseColor.rgb = vec3(0.56, 0.55, 0.52) * (0.9 + 0.1 * sdNoise(sdW.xz));
	// warm sandstone slabs (the Bayil promenade: pinkish beige on the imagery)
	if (kind > 2.5) diffuseColor.rgb *= vec3(1.75, 1.32, 1.05);
	}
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

// Dual carriageways: OSM often maps the two one-way halves closer together than their lanes need. The
// left (median) edge of each half is pulled in to leave MEDIAN m between them, shared in proportion to
// their widths. Returns (road, x, z, dx, dz) -> furthest left edge (m) at that point, heading (dx, dz).
// elev: optional buildElevation() result; far: the version for distant tiles (streetsCore.streetArrays)
export function buildStreets(doc, proj, elev = null, { far = false, mats = null } = {}) {
	return streetMeshes(streetArrays(doc, proj, elev, { far }), { mats })
}

// the asphalt (markings drawn in its shader) and paving materials
export function streetMaterials() {
	const asphaltMat = new THREE.MeshStandardMaterial({ color: 0x2c2e32, roughness: 0.93, envMapIntensity: 0.3 })
	patch(asphaltMat, [['aRd', 'vec4'], ['aRx', 'vec4']], ASPHALT_GLSL, 'streets-asphalt')
	const paveMat = new THREE.MeshStandardMaterial({ color: 0x8f8a80, roughness: 0.9, envMapIntensity: 0.3 })
	patch(paveMat, [['aPv', 'vec3']], PAVE_GLSL, 'streets-pave')
	return { asphaltMat, paveMat }
}

// meshes from streetArrays' output (built here or in streetWorker.mjs); mats: share the near version's
// materials ({ asphaltMat, paveMat })
export function streetMeshes(arrays, { mats = null } = {}) {
	const { asphaltMat, paveMat } = mats || streetMaterials()
	const group = new THREE.Group()
	for (const [rib, mat] of [[arrays.asphalt, asphaltMat], [arrays.pave, paveMat]]) {
		const mesh = new THREE.Mesh(geometryOf(rib), mat)
		mesh.receiveShadow = true
		group.add(mesh)
	}
	return { group, asphaltMat, paveMat }
}

function geometryOf({ pos, idx, attrs }) {
	const g = new THREE.BufferGeometry(), nrm = new Float32Array(pos.length)
	for (let i = 1; i < nrm.length; i += 3) nrm[i] = 1
	g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
	g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3))
	for (const [name, [a, size]] of Object.entries(attrs)) g.setAttribute(name, new THREE.BufferAttribute(a, size))
	g.setIndex(new THREE.BufferAttribute(idx, 1))
	return g
}
