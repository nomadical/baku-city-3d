// Surface detail without texture files: shader patches (world-space procedural noise) for the
// ground, parks, roads and sea, daytime facades for the merged building mesh.
import * as THREE from 'three'
import { orientedBox } from './footprint.mjs?v=1'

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
		// no windows or floor slabs on structures that are not buildings to live or work in (class 5: sheds,
		// garages, open roofs, carports, kiosks, containers) nor on the plinth under a building lifted clear
		// of a slope (below its floor, y < 0; stand.mjs), which is plain stone
		float plinth = step(vWPos.y, -0.05) * wallF;
		float blank = max(step(4.5, k) * step(k, 5.5), plinth);
		// houses under 8 m: their own storeys (bh split into 2.8 m-ish floors) and narrower bays, and no
		// windows in the gables above the eaves; the night shader in index.html uses the same grid
		float house = 1.0 - step(8.0, bh);
		float fh = house > 0.5 ? bh / max(1.0, floor(bh / 2.8)) : 3.6, ww = house > 0.5 ? 3.4 : 4.2;
		float fy = fract(vWPos.y / fh);
		float row = step(0.30, fy) * step(fy, 0.82) * (1.0 - house * step(bh - 0.05, vWPos.y));
		// horizontal coordinate along the wall (matches the night shader's columns and cells)
		vec2 tg = normalize(vec2(-vWNrm.z, vWNrm.x) + 1e-5);
		float u = dot(vWPos.xz, tg);
		float cx = fract(u / ww);
		float colm = step(0.25, cx) * step(cx, 0.80);
		float frame = colm * (1.0 - step(0.3, cx) * step(cx, 0.75) * step(0.35, fy) * step(fy, 0.77)); // lighter frame ring
		// same rule as the wall colours: tall residential-untyped (k 0) or commercial (k 2) = glass tower
		// class 6: flagged glass in the data, whatever the height
		float tower = max(step(45.0, bh) * max(1.0 - step(0.5, k), 1.0 - step(0.5, abs(k - 2.0))), step(5.5, k) * step(k, 6.5));
		vec3 glass = vec3(0.10, 0.13, 0.17);
		// slab edge every floor, a touch lighter than the wall
		float slab = step(0.93, fy) * wallF * (1.0 - tower) * (1.0 - blank) * (1.0 - step(7.5, k)); // the stone houses (8, 9) have their own
		diffuseColor.rgb *= 1.0 + slab * 0.18;
		// stone plinth at the foot and a cornice under the parapet (shadow line below a lighter band)
		float plain = wallF * (1.0 - tower) * step(6.0, bh);
		float para = bh >= 40.0 ? 1.2 : 0.8;
		diffuseColor.rgb *= 1.0 - 0.28 * plain * step(vWPos.y, 0.8);
		diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.55, 0.5, 0.43) * (0.92 + 0.08 * step(0.06, fract(vWPos.y / 0.6))), plinth * 0.85);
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
		if (k < -1.5) {
			// class -2: glass balustrade, grey-green and reflective
			roughnessFactor = 0.1; metalnessFactor = 0.6;
		} else if (k > 9.5) {
			// classes 10-12: Soviet microdistrict blocks (buildingGeo.sovietType): khrushchevkas (10), nine-storey
			// slabs (11), towers (12). Storeys h / levels, 3.6 m bays = one panel each, dark mastic joints between
			// panels (or sawn limestone blocks on most five-storeys); one window per bay. Each wall says which
			// side it is (class + 0.25: entrance side, stairwell every sixth bay with landing windows half a storey
			// up and a door under a canopy; + 0.5: a blind gable end). Lit on the same grid at night (index.html).
			float kt = floor(k + 0.01), fk = k - kt;
			float blind = step(0.4, fk), entr = step(0.15, fk) * (1.0 - blind);
			float near = 1.0 - smoothstep(90.0, 420.0, length(vViewPosition));
			float close = 1.0 - smoothstep(35.0, 150.0, length(vViewPosition)); // the stone blocks' own joints
			float FH = bh / max(1.0, floor(bh / 3.2 + 0.5)), WW = 3.6;
			float fl = floor(vWPos.y / FH), yl = fract(vWPos.y / FH) * FH;
			float bay = floor(u / WW), xl = (fract(u / WW) - 0.5) * WW;
			float ground = 1.0 - step(FH, vWPos.y);
			float roofless = step(vWPos.y, bh - para - 0.3) * wallF;
			float grain = sdNoise(vec2(u, vWPos.y) * 1.5 + seed * 13.0);
			float stone = step(kt, 10.5) * step(seed, 0.55);
			float rp = fract(sin(dot(vec2(bay, fl), vec2(19.3, 7.1)) + seed * 31.0) * 4375.85); // per panel
			float rr = fract(sin(dot(vec2(bay, fl), vec2(41.3, 17.9))) * 9731.17);              // per window, as at night
			float rc = fract(sin(dot(vec2(bay, seed * 97.0), vec2(12.7, 61.1))) * 4375.85);      // per column
			// --- wall: panels a touch different each, mastic joints; or limestone blocks 0.4 x 0.2 m
			diffuseColor.rgb *= mix(1.0, 0.93 + 0.1 * grain, wallF * near);
			diffuseColor.rgb *= mix(1.0, 0.95 + 0.1 * rp, wallF * (1.0 - stone));
			float jy = 1.0 - step(0.05, yl) * step(yl, FH - 0.05);
			float jx = step(WW * 0.5 - 0.04, abs(xl));
			diffuseColor.rgb *= 1.0 - 0.3 * max(jx, jy) * wallF * near * (1.0 - stone);
			float sc = abs(fract(vWPos.y / 0.2) - 0.5), sj = abs(fract(u / 0.4 + 0.5 * floor(vWPos.y / 0.2)) - 0.5);
			float sb = fract(sin(dot(floor(vec2(u / 0.4 + 0.5 * floor(vWPos.y / 0.2), vWPos.y / 0.2)), vec2(3.1, 11.7))) * 917.3);
			diffuseColor.rgb *= mix(1.0, (0.92 + 0.12 * sb) * (1.0 - 0.14 * max(smoothstep(0.4, 0.5, sc), smoothstep(0.44, 0.5, sj))), wallF * stone * close);
			diffuseColor.rgb *= mix(1.0, 0.88 + 0.16 * sdFbm(vec2(u / 9.0, vWPos.y / 14.0) + seed * 7.0), wallF); // weathering
			diffuseColor.rgb *= 1.0 - 0.18 * wallF * (1.0 - smoothstep(0.4, 2.2, vWPos.y)); // splash grime
			// basement plinth: darker concrete, a vent in each bay
			float base = step(vWPos.y, 0.75) * wallF;
			diffuseColor.rgb *= 1.0 - 0.22 * base;
			diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.06), base * step(abs(xl), 0.25) * step(0.3, vWPos.y) * step(vWPos.y, 0.55) * (1.0 - blind));
			// --- openings
			float stair = entr * (1.0 - step(0.1, abs(mod(bay, 6.0) - 2.0)));
			float shopG = (1.0 - entr) * (1.0 - blind) * ground * step(10.5, kt) * step(fract(seed * 7.13), 0.4);
			float win = (1.0 - blind) * (1.0 - stair) * (1.0 - shopG) * step(abs(xl), 0.75) * step(0.85, yl) * step(yl, FH - 0.8) * roofless;
			float ys = fract((vWPos.y - FH * 0.5) / FH) * FH;
			float swin = stair * step(abs(xl), 0.55) * step(0.9, ys) * step(ys, 2.0) * step(FH * 1.2, vWPos.y) * roofless;
			float door = stair * ground * step(abs(xl), 0.65) * step(0.1, yl) * step(yl, 2.2) * wallF;
			float canopy = stair * ground * step(abs(xl), 1.2) * step(2.3, yl) * step(yl, 2.5) * wallF;
			float canShade = stair * ground * step(abs(xl), 1.2) * (1.0 - step(abs(xl), 0.65)) * step(1.9, yl) * step(yl, 2.3) * wallF;
			float shop = shopG * step(abs(xl), 1.55) * step(0.5, yl) * step(yl, 2.75) * wallF;
			diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.72, 0.7, 0.66), canopy * 0.85);
			diffuseColor.rgb *= 1.0 - 0.35 * canShade;
			vec2 w = vec2((xl + 0.75) / 1.5, (yl - 0.85) / (FH - 1.65));
			vec3 g = glass + vec3(0.05) * rr + vec3(0.06, 0.08, 0.1) * smoothstep(0.3, 1.0, w.y) * near;
			g = mix(g, vec3(0.42, 0.36, 0.3), step(0.72, rr) * step(w.y, 0.75) * 0.6); // curtains
			// frames: replaced white PVC on most, the old painted timber on some; two leaves and a top light
			float fw = 0.05;
			float frame = max(max(step(w.x, fw), step(1.0 - fw, w.x)), max(step(w.y, fw), step(1.0 - fw, w.y)));
			float mull = step(abs(w.x - 0.5), 0.025) + step(abs(w.y - 0.72), 0.02) * step(0.4, rc);
			vec3 frameC = rc > 0.35 ? vec3(0.86, 0.86, 0.83) : vec3(0.3, 0.22, 0.15);
			vec3 pane = mix(g, frameC, clamp(frame + mull, 0.0, 1.0) * near);
			diffuseColor.rgb = mix(diffuseColor.rgb, pane, win);
			// sill below each window, its shadow under it
			float sill = (1.0 - blind) * (1.0 - stair) * (1.0 - shopG * ground) * step(abs(xl), 0.85) * step(0.75, yl) * step(yl, 0.85) * roofless;
			diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.74, 0.72, 0.68), sill * 0.7);
			// landing windows: small, ribbed glass, the light green-grey of stairwell paint behind
			diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.2, 0.25, 0.24), frameC, step(0.47, abs(xl) / 1.1) * near), swin);
			// entrance: a steel door (painted dark green, brown or grey)
			vec3 doorC = rc < 0.33 ? vec3(0.12, 0.2, 0.15) : rc < 0.66 ? vec3(0.22, 0.15, 0.1) : vec3(0.2, 0.2, 0.21);
			diffuseColor.rgb = mix(diffuseColor.rgb, doorC * (1.0 - 0.3 * step(abs(xl), 0.02)), door);
			// shops let into the ground floor of the street side: glass, metal mullions, a sign band over it
			float smull = step(abs(fract(u / 1.2) - 0.5), 0.03) * shop;
			diffuseColor.rgb = mix(diffuseColor.rgb, glass + vec3(0.05, 0.045, 0.04) * rr, shop * 0.92);
			diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.22), smull * near);
			vec3 signC = 0.5 + 0.5 * cos(6.2832 * (vec3(0.0, 0.33, 0.67) + floor(u / (WW * 3.0)) * 0.37 + seed));
			diffuseColor.rgb = mix(diffuseColor.rgb, mix(signC, vec3(0.32, 0.3, 0.28), 0.55) * 0.8, shopG * step(abs(xl), 1.8) * step(2.8, yl) * step(yl, 3.1) * wallF * step(0.5, rc));
			roughnessFactor = mix(roughnessFactor, 0.15, (win * (1.0 - frame) + shop + swin * 0.5));
			metalnessFactor = mix(metalnessFactor, 0.3, win * (1.0 - frame) + shop);
			// AC units beside many windows, on every side but the blind ends
			float ac = (1.0 - blind) * (1.0 - stair) * step(0.78, rr) * step(0.95, xl) * step(xl, 1.55) * step(1.0, yl) * step(yl, 1.55) * roofless * (1.0 - ground);
			diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.83, 0.83, 0.8), ac);
			#ifdef BALC_PAINT
			float balc = step(0.45, rc) * (1.0 - entr) * (1.0 - blind) * step(FH, vWPos.y) * roofless;
			float bx = step(abs(xl), 1.6);
			float rail = bx * step(0.02, yl) * step(yl, 1.0) * balc;
			diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.2, 0.2, 0.21), rail * mix(0.55, 0.85, step(0.6, fract(u / 0.14)) * near));
			diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.6, 0.56), bx * step(yl, 0.06) * balc); // slab edge
			#endif
		} else if (k > 8.5) {
			// class 9: the Old City's houses (scripts/drop_temporary.mjs): weathered limestone in uneven courses,
			// low storeys, small windows scattered irregularly (not every bay has one), plain doors on the ground
			// floor, and on some upper floors a shushabend, the timber-framed glazed balcony of old Baku
			float near = 1.0 - smoothstep(80.0, 380.0, length(vViewPosition));
			float FH = clamp(bh / max(1.0, floor(bh / 3.3 + 0.5)), 2.8, 4.0), WW = 3.0;
			float fl = floor(vWPos.y / FH), yl = fract(vWPos.y / FH) * FH;
			float bay = floor(u / WW), xl = (fract(u / WW) - 0.5) * WW;
			float rd = fract(sin(dot(vec2(bay, fl), vec2(41.3, 17.9))) * 9731.17); // the night shader's per-cell value
			float rk = fract(sin(dot(vec2(bay, fl), vec2(7.7, 3.1)) + seed * 17.0) * 4375.85);
			float grain = sdNoise(vec2(u, vWPos.y) * 0.9 + seed * 13.0);
			float roofless = step(vWPos.y, bh - 0.5);
			float ground = 1.0 - step(FH, vWPos.y);
			// courses 0.32-0.4 m, joints staggered, patches of newer and older stone
			float cy = abs(fract(vWPos.y / 0.36) - 0.5), jx = abs(fract(u / 0.7 + 0.37 * floor(vWPos.y / 0.36)) - 0.5);
			float mortar = max(smoothstep(0.42, 0.5, cy), smoothstep(0.45, 0.5, jx));
			float blotch = sdFbm(vec2(u, vWPos.y) / 3.5 + seed * 7.0);
			diffuseColor.rgb *= mix(1.0, (0.88 + 0.2 * grain) * (0.9 + 0.2 * blotch) * (1.0 - 0.1 * mortar), wallF * near);
			diffuseColor.rgb *= mix(1.0, 0.94 + 0.1 * blotch, wallF * (1.0 - near));
			// a small window in most bays (rd >= 0.35); the ground floor has doors in some and small windows in others
			float win = step(0.35, rd) * (1.0 - ground) * step(abs(xl), 0.45) * step(0.95, yl) * step(yl, FH - 0.55);
			float door = ground * step(rk, 0.28) * step(abs(xl), 0.55) * step(yl, 2.25) * step(0.08, yl);
			float gwin = ground * (1.0 - step(rk, 0.28)) * step(0.55, rd) * step(abs(xl), 0.38) * step(1.1, yl) * step(yl, 2.1);
			// shushabend on an upper floor: a timber frame across most of the bay, small glazed panes
			float shu = (1.0 - ground) * step(rk, 0.16) * step(abs(xl), 1.3) * step(0.55, yl) * step(yl, FH - 0.3);
			float open = max(max(win, gwin), door) * (1.0 - shu) * wallF * roofless;
			shu *= wallF * roofless;
			// lintel: a lighter stone block over each opening
			float lint = (1.0 - ground) * step(0.35, rd) * step(abs(xl), 0.6) * step(FH - 0.55, yl) * step(yl, FH - 0.35)
				+ ground * step(rk, 0.28) * step(abs(xl), 0.7) * step(2.25, yl) * step(yl, 2.5);
			diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.80, 0.70, 0.52), clamp(lint, 0.0, 1.0) * wallF * roofless * (1.0 - shu) * 0.55);
			vec3 g = glass + vec3(0.05) * rd + vec3(0.04, 0.05, 0.06) * smoothstep(0.95, FH - 0.55, yl) * near;
			vec3 wood = vec3(0.30, 0.19, 0.11) * (0.85 + 0.3 * rk);
			vec3 o = mix(g, wood, door); // doors are timber
			float frm = step(0.38, abs(xl)) * win + step(abs(xl), 0.03) * win; // window frame and centre mullion
			o = mix(o, vec3(0.26, 0.18, 0.12), clamp(frm, 0.0, 1.0) * near);
			diffuseColor.rgb = mix(diffuseColor.rgb, o, open);
			// shushabend: timber grid over glass, panes 0.3 m, a solid timber band at the bottom
			float pane = step(0.06, fract(xl / 0.32 + 0.5)) * step(0.08, fract(yl / 0.42)) * step(1.15, yl);
			vec3 sc = mix(vec3(0.36, 0.23, 0.13), g, pane * near);
			diffuseColor.rgb = mix(diffuseColor.rgb, sc, shu);
			roughnessFactor = mix(roughnessFactor, 0.15, (open * (1.0 - door) + shu * pane) * 0.9);
			diffuseColor.rgb *= 1.0 - 0.2 * wallF * (1.0 - smoothstep(0.2, 1.6, vWPos.y)); // grime at the foot
		} else if (k > 7.5) {
			// class 8: the oil-boom centre's stone houses (1870s-1910s, scripts/drop_temporary.mjs): honey limestone
			// ashlar, tall storeys, a rusticated ground floor with arched openings, round-headed windows in light
			// stone surrounds with a keystone and sill, a string course at every floor, pediments on the first floor
			float near = 1.0 - smoothstep(90.0, 420.0, length(vViewPosition));
			float FH = clamp(bh / max(1.0, floor(bh / 4.6 + 0.5)), 3.8, 5.4), WW = 3.4;
			float fl = floor(vWPos.y / FH), fyh = fract(vWPos.y / FH), yl = fyh * FH; // floor index, height in it
			float bx = fract(u / WW), xl = (bx - 0.5) * WW; // across the bay, metres from its centre
			float grain = sdNoise(vec2(u, vWPos.y) * 1.3 + seed * 11.0);
			float roofless = step(vWPos.y, bh - para - 0.6); // the cornice band keeps its own look
			// ashlar: 0.45 m courses, staggered 0.9 m joints; deep rustication on the ground floor
			float ground = 1.0 - step(FH, vWPos.y);
			float cy = abs(fract(vWPos.y / 0.45) - 0.5), jx = abs(fract(u / 0.9 + 0.5 * floor(vWPos.y / 0.45)) - 0.5);
			float course = smoothstep(0.40, 0.5, cy), joint = smoothstep(0.46, 0.5, jx);
			diffuseColor.rgb *= mix(1.0, 0.93 + 0.12 * grain, wallF * near);
			diffuseColor.rgb *= 1.0 - wallF * near * (ground > 0.5 ? 0.32 * smoothstep(0.32, 0.5, cy) + 0.12 * joint : 0.08 * max(course, joint));
			// string course at each floor line: a light band with its shadow under it
			float band = step(yl, 0.28) * step(0.5, fl) * wallF * roofless;
			diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.80, 0.70, 0.52), band * 0.55);
			diffuseColor.rgb *= 1.0 - 0.25 * step(0.28, yl) * step(yl, 0.4) * step(0.5, fl) * wallF * roofless;
			// the opening: ground floor wide and arched (doors, shops), upper floors round-headed windows
			float hw = ground > 0.5 ? 1.05 : 0.62, y0 = ground > 0.5 ? 0.15 : 0.95, y1 = ground > 0.5 ? FH - 0.75 : FH - 1.0;
			float spring = y1 - hw; // where the arch starts
			float inRect = step(abs(xl), hw) * step(y0, yl) * step(yl, spring);
			float inArch = step(length(vec2(xl, yl - spring)), hw) * step(spring, yl);
			float open = max(inRect, inArch) * wallF * roofless;
			// the light stone surround, 0.18 m wide, a keystone on top, a sill under the window
			float sr = 0.18;
			float aroundRect = step(abs(xl), hw + sr) * step(y0 - sr * (1.0 - ground), yl) * step(yl, spring);
			float aroundArch = step(length(vec2(xl, yl - spring)), hw + sr) * step(spring, yl);
			float surround = max(aroundRect, aroundArch) * (1.0 - open) * wallF * roofless;
			float key = step(abs(xl), 0.16) * step(y1 - 0.05, yl) * step(yl, y1 + sr + 0.12) * wallF * roofless;
			float sill = (1.0 - ground) * step(abs(xl), hw + 0.3) * step(y0 - 0.2, yl) * step(yl, y0) * wallF * roofless;
			vec3 lightStone = vec3(0.86, 0.77, 0.58);
			diffuseColor.rgb = mix(diffuseColor.rgb, lightStone * (0.95 + 0.08 * grain), max(max(surround, key), sill) * 0.75);
			diffuseColor.rgb *= 1.0 - 0.3 * (1.0 - ground) * step(abs(xl), hw + 0.3) * step(y0 - 0.32, yl) * step(yl, y0 - 0.2) * wallF * roofless;
			// a triangular pediment over the first-floor windows on some houses
			float ped = step(0.5, fl) * step(fl, 1.5) * step(0.45, seed) * wallF * roofless;
			float py = yl - (y1 + sr + 0.15);
			float tri = step(0.0, py) * step(py, 0.55 * (1.0 - abs(xl) / (hw + 0.45)));
			diffuseColor.rgb = mix(diffuseColor.rgb, lightStone, ped * tri * 0.75);
			// glass: dark, the sky towards the top; dark timber frames, a transom at the spring of the arch
			float rr = fract(sin(dot(vec2(floor(u / WW), fl), vec2(41.3, 17.9))) * 9731.17);
			vec3 g = glass + vec3(0.04) * rr + vec3(0.05, 0.07, 0.09) * smoothstep(y0, y1, yl) * near;
			g = mix(g, vec3(0.40, 0.34, 0.28), step(0.75, rr) * step(yl, spring) * 0.55);
			float fr = max(step(hw - 0.07, abs(xl)) * inRect, step(abs(xl), 0.035) + step(abs(yl - spring), 0.04));
			g = mix(g, vec3(0.24, 0.17, 0.12), clamp(fr, 0.0, 1.0) * near);
			diffuseColor.rgb = mix(diffuseColor.rgb, g, open);
			roughnessFactor = mix(roughnessFactor, 0.15, open);
			metalnessFactor = mix(metalnessFactor, 0.25, open);
			diffuseColor.rgb *= 1.0 - 0.18 * wallF * (1.0 - smoothstep(0.3, 1.8, vWPos.y)); // grime at the foot
		} else if (k > 6.5) {
			// class 7: glazed core behind balcony slabs (Port Baku Residences): floor-to-ceiling glass
			// with dark frames, stone piers between the flats
			float pier = step(fract(u / (ww * 2.0)), 0.3) * wallF;
			float mull = step(0.95, fract(u / 1.4)) * (1.0 - pier);
			float g = wallF * (1.0 - pier) * (1.0 - mull) * step(0.06, fy);
			vec3 gc = glass + vec3(0.04, 0.06, 0.08) * smoothstep(0.4, 1.0, fy);
			diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.16, 0.16, 0.17), mull * wallF);
			diffuseColor.rgb = mix(diffuseColor.rgb, gc, g);
			roughnessFactor = mix(roughnessFactor, 0.12, g);
			metalnessFactor = mix(metalnessFactor, 0.5, g);
		} else if (tower > 0.5) {
			// curtain wall: glass everywhere, thin mullions and spandrels
			float mull = step(0.94, fract(u / 1.6));
			float span = step(0.88, fy);
			float g = wallF * (1.0 - max(mull, span));
			diffuseColor.rgb = mix(diffuseColor.rgb, glass + vec3(0.04, 0.07, 0.1) * seed, g * 0.75);
			roughnessFactor = mix(roughnessFactor, 0.12, g);
			metalnessFactor = mix(metalnessFactor, 0.55, g);
		} else {
			float near = 1.0 - smoothstep(90.0, 420.0, length(vViewPosition)); // fine detail fades with distance
			vec2 cell = floor(vec2(u, vWPos.y) / vec2(ww, fh));
			float rr = fract(sin(dot(cell, vec2(41.3, 17.9))) * 9731.17);
			float rc = fract(sin(dot(vec2(cell.x, seed * 97.0), vec2(12.7, 61.1))) * 4375.85); // per column
			// --- wall: plaster grain, limestone coursing on older low/mid-rise, rain streaks, grime at the foot
			float stoneB = step(seed, 0.4) * step(bh, 32.0) * (1.0 - house);
			float grain = sdNoise(vec2(u, vWPos.y) * 1.7 + seed * 17.0);
			diffuseColor.rgb *= mix(1.0, 0.94 + 0.1 * grain, wallF * near);
			float course = smoothstep(0.42, 0.5, abs(fract(vWPos.y / 0.62) - 0.5));
			float joint = smoothstep(0.45, 0.5, abs(fract(u / 1.24 + 0.5 * floor(vWPos.y / 0.62)) - 0.5));
			diffuseColor.rgb *= 1.0 - 0.1 * max(course, joint) * stoneB * wallF * near;
			diffuseColor.rgb *= mix(1.0, 0.88 + 0.16 * sdFbm(vec2(u / 9.0, vWPos.y / 14.0) + seed * 7.0), wallF); // weathering
			diffuseColor.rgb *= 1.0 - 0.18 * wallF * (1.0 - smoothstep(0.4, 2.2, vWPos.y)); // splash grime
			// --- punched windows; houses get fewer, industry almost none
			float keep = (house > 0.5 ? step(0.45, rr) : (k > 2.5 && k < 3.5 ? step(0.9, rr) : 1.0)) * (1.0 - blank);
			float shopZone = step(12.0, bh) * step(vWPos.y, 4.2);
			float win = row * colm * wallF * keep * (1.0 - shopZone);
			// position inside the opening, 0..1 both ways
			vec2 w = vec2((cx - 0.25) / 0.55, (fy - 0.30) / 0.52);
			// streaks of grime below each sill
			float under = colm * step(fy, 0.30) * smoothstep(0.0, 0.3, fy) * wallF * keep * (1.0 - shopZone);
			diffuseColor.rgb *= 1.0 - 0.12 * under * smoothstep(0.3, 0.7, sdNoise(vec2(u * 3.0, vWPos.y * 0.6)));
			// stone sill below the opening, its shadow under it
			float sillX = step(0.22, cx) * step(cx, 0.83);
			float sill = sillX * step(0.265, fy) * step(fy, 0.30) * wallF * keep * (1.0 - shopZone);
			diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.78, 0.75, 0.68), sill * 0.8);
			diffuseColor.rgb *= 1.0 - 0.25 * sillX * step(0.245, fy) * step(fy, 0.265) * wallF * keep * (1.0 - shopZone);
			// glass: dark, the sky reflected towards the top, varied per window; some have curtains
			vec3 g = glass + vec3(0.05) * rr + vec3(0.06, 0.08, 0.1) * smoothstep(0.3, 1.0, w.y) * near;
			g = mix(g, vec3(0.42, 0.36, 0.3), step(0.72, rr) * step(w.y, 0.75) * 0.6); // curtains
			// frame: white PVC on most, dark timber on some; mullion and transom; fake reveal depth
			float fw = 0.05;
			float frame = max(max(step(w.x, fw), step(1.0 - fw, w.x)), max(step(w.y, fw), step(1.0 - fw, w.y)));
			float mull = step(abs(w.x - 0.5), 0.025) + step(abs(w.y - 0.7), 0.02) * step(0.3, rc);
			vec3 frameC = rc > 0.25 ? vec3(0.86, 0.86, 0.83) : vec3(0.28, 0.2, 0.14);
			vec3 pane = mix(g, frameC, clamp(frame + mull, 0.0, 1.0) * near);
			float reveal = (step(1.0 - fw - 0.08, w.y) + step(w.x, fw + 0.05)) * (1.0 - frame);
			pane *= 1.0 - 0.35 * clamp(reveal, 0.0, 1.0) * near;
			diffuseColor.rgb = mix(diffuseColor.rgb, pane, win);
			roughnessFactor = mix(roughnessFactor, 0.15, win * (1.0 - frame));
			metalnessFactor = mix(metalnessFactor, 0.3, win * (1.0 - frame));
			#ifdef BALC_PAINT
			// balconies on mid-rise housing: a slab and railing under the window in some columns
			float balc = step(0.55, rc) * step(10.0, bh) * step(bh, 50.0) * step(k, 1.5) * step(fh, vWPos.y) * (1.0 - house);
			float bx = step(0.12, cx) * step(cx, 0.93);
			float rail = bx * step(0.02, fy) * step(fy, 0.3) * wallF * balc;
			float bars = step(0.6, fract(u / 0.14));
			diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.2, 0.2, 0.21), rail * mix(0.55, 0.85, bars * near));
			diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.6, 0.56), bx * step(fy, 0.02) * wallF * balc); // slab edge
			#endif
			// AC units: boxes beside some windows
			float ac = step(0.86, rr) * step(0.82, cx) * step(cx, 0.95) * step(0.32, fy) * step(fy, 0.48) * wallF * (1.0 - house);
			diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.83, 0.83, 0.8), ac);
			// shopfronts at street level on taller blocks: big glass, metal frames, a sign band, doors
			float shop = shopZone * step(0.6, vWPos.y) * wallF;
			float sx = fract(u / ww);
			float sGlass = shop * step(0.08, sx) * step(sx, 0.92) * step(vWPos.y, 3.4);
			float sign_ = shop * step(3.45, vWPos.y);
			vec3 signC = 0.5 + 0.5 * cos(6.2832 * (vec3(0.0, 0.33, 0.67) + floor(u / (ww * 3.0)) * 0.37 + seed));
			float smull = step(abs(fract(u / 1.4) - 0.5), 0.03) * sGlass;
			diffuseColor.rgb = mix(diffuseColor.rgb, glass + vec3(0.05, 0.045, 0.04) * rr, sGlass * 0.92);
			diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.22), smull * near);
			diffuseColor.rgb = mix(diffuseColor.rgb, mix(signC, vec3(0.32, 0.3, 0.28), 0.55) * 0.8, sign_ * step(0.5, rc)); // muted signage
			roughnessFactor = mix(roughnessFactor, 0.12, sGlass);
		}
	}
`

