// Bayil (Sabayil) Castle: the 13th-century Shirvanshah fortress that an earthquake put under the bay in 1306.
// With the Caspian falling, its island now stands dry: a long sand spit with scrub, on a pale shoal, and on it
// the stubs of the fortress's walls and round towers, a rectangle about 180 x 38 m along the spit.
// Island, shoal and the line of the walls traced on Esri aerial imagery (reference only); the OSM ruins node
// (Bayıl Qəsri, n9925349670) fixes the centre. Wall and tower heights are rubble, not a reconstruction.
import * as THREE from 'three'
import * as BufferGeometryUtils from 'three/addons/utils/BufferGeometryUtils.js'
import { NOISE } from './surfaceDetail.mjs?v=20'

const SHOAL = [[49.838769, 40.355375], [49.839199, 40.35562], [49.839628, 40.355456], [49.83995, 40.355048], [49.840271, 40.354312], [49.840432, 40.354148], [49.840808, 40.353821], [49.841452, 40.353412], [49.842095, 40.352758], [49.842739, 40.352104], [49.843168, 40.351368], [49.843061, 40.35096], [49.842525, 40.350796], [49.842095, 40.35096], [49.841774, 40.351368], [49.841237, 40.351695], [49.840701, 40.352104], [49.840271, 40.352431], [49.83995, 40.35284], [49.839628, 40.353331], [49.839306, 40.353985], [49.838984, 40.354639], [49.838769, 40.355048]]
const SAND = [[49.839413, 40.354884], [49.83995, 40.354312], [49.840325, 40.354066], [49.840593, 40.353576], [49.840701, 40.353085], [49.841022, 40.352595], [49.841774, 40.352104], [49.842525, 40.351614], [49.842846, 40.351287], [49.84231, 40.351368], [49.841452, 40.351859], [49.840701, 40.352268], [49.840164, 40.352758], [49.839842, 40.353331], [49.839574, 40.353985], [49.83936, 40.354557]]
const CENTRE = [49.8408294, 40.353302], AXIS = [[49.840325, 40.354066], [49.842525, 40.351614]] // along the spit
const SAND_Y = 0.55

function rand(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296) }

// flat polygon from y0 up to y1 (solid sides, so the low edge does not float over the sea)
function slab(ring, proj, y0, y1) {
	const shape = new THREE.Shape(ring.map(([lon, lat]) => { const [x, z] = proj(lon, lat); return new THREE.Vector2(x, -z) }))
	return new THREE.ExtrudeGeometry(shape, { depth: y1 - y0, bevelEnabled: false }).rotateX(-Math.PI / 2).translate(0, y0, 0)
}

function noisy(mat, body) {
	mat.onBeforeCompile = sh => {
		sh.vertexShader = sh.vertexShader
			.replace('#include <common>', '#include <common>\nvarying vec3 bW;')
			.replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nbW = (modelMatrix * vec4(transformed, 1.0)).xyz;')
		sh.fragmentShader = sh.fragmentShader
			.replace('#include <common>', `#include <common>\nvarying vec3 bW;\n${NOISE}`)
			.replace('#include <color_fragment>', `#include <color_fragment>\n${body}`)
	}
	return mat
}

// OSM's islet ring for the castle (drawn as dark land with the other islands) gives way to this sand
export const onBayilIsland = ring => ring.some(([lon, lat]) => Math.abs(lon - CENTRE[0]) < 0.003 && Math.abs(lat - CENTRE[1]) < 0.003)

export function buildBayilCastle(proj) {
	const group = new THREE.Group()
	group.name = 'bayil-castle'
	// the shoal: pale green water over sand, just under the surface
	const shoal = new THREE.Mesh(slab(SHOAL, proj, -0.12, -0.1), noisy(new THREE.MeshStandardMaterial({ color: 0x3f7466, roughness: 0.3, transparent: true, opacity: 0.55, depthWrite: false }), `
		float n = sdFbm(bW.xz * 0.04);
		diffuseColor.rgb *= 0.8 + 0.4 * n;`))
	shoal.renderOrder = 1
	// the dry spit: sand, wet and dark at its edges, with patches of scrub
	const sand = new THREE.Mesh(slab(SAND, proj, -0.4, SAND_Y), noisy(new THREE.MeshStandardMaterial({ color: 0xb9aa88, roughness: 0.95 }), `
		float scrub = smoothstep(0.55, 0.7, sdFbm(bW.xz * 0.09));
		diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.36, 0.34, 0.26), scrub * 0.8);
		diffuseColor.rgb *= 0.88 + 0.2 * sdNoise(bW.xz * 1.3);
		diffuseColor.rgb *= mix(0.62, 1.0, smoothstep(${(SAND_Y - 0.5).toFixed(2)}, ${(SAND_Y - 0.05).toFixed(2)}, bW.y));`))
	sand.receiveShadow = true
	group.add(shoal, sand)
	const sandMat = sand.material

	// the fortress: wall stubs round a rectangle along the spit, round towers at the corners and along the sides
	const [cx, cz] = proj(...CENTRE)
	const [ax, az] = proj(...AXIS[0]), [bx, bz] = proj(...AXIS[1])
	const L = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / L, uz = (bz - az) / L // along
	const vx = -uz, vz = ux // across
	const at = (u, v) => [cx + ux * u + vx * v, cz + uz * u + vz * v]
	const HL = 90, HW = 19, rnd = rand(1232)
	const walls = [], towers = []
	const base = SAND_Y - 0.9 // the footings run into the sand and the water
	const wall = (u0, v0, u1, v1) => {
		const len = Math.hypot(u1 - u0, v1 - v0), n = Math.max(1, Math.round(len / 2.4))
		for (let i = 0; i < n; i++) {
			if (rnd() < 0.18) continue // gaps where the wall is gone
			const f0 = i / n, f1 = (i + 1) / n
			const [x0, z0] = at(u0 + (u1 - u0) * f0, v0 + (v1 - v0) * f0), [x1, z1] = at(u0 + (u1 - u0) * f1, v0 + (v1 - v0) * f1)
			const h = 0.5 + 1.3 * rnd() * rnd() + 0.9 // above base: 0.5-2.7 m, mostly low
			const g = new THREE.BoxGeometry(Math.hypot(x1 - x0, z1 - z0) + 0.25, h, 1.8 + 0.4 * rnd())
			g.rotateY(-Math.atan2(z1 - z0, x1 - x0))
			g.translate((x0 + x1) / 2, base + h / 2, (z0 + z1) / 2)
			walls.push(g)
		}
	}
	wall(-HL, -HW, HL, -HW); wall(-HL, HW, HL, HW); wall(-HL, -HW, -HL, HW); wall(HL, -HW, HL, HW)
	const tower = (u, v, r) => {
		const h = 1.2 + 2.2 * rnd()
		const g = new THREE.CylinderGeometry(r * 0.92, r, h, 14)
		const [x, z] = at(u, v)
		g.translate(x, base + h / 2, z)
		towers.push(g)
	}
	for (const su of [-1, 1]) for (const sv of [-1, 1]) tower(su * HL, sv * HW, 3.4) // corners
	for (let u = -HL + 25.7; u < HL - 10; u += 25.7) { tower(u, -HW, 2.6); tower(u, HW, 2.6) } // along the long sides
	tower(0, -HW, 2.6); tower(0, HW, 2.6) // and the short ones
	// fallen blocks scattered about the walls
	const blocks = []
	for (let i = 0; i < 70; i++) {
		const side = Math.floor(rnd() * 4), t = rnd() * 2 - 1, off = (rnd() - 0.5) * 7
		const [u, v] = side < 2 ? [t * HL, (side ? HW : -HW) + off] : [(side === 2 ? -HL : HL) + off, t * HW]
		const s = 0.5 + rnd() * 0.8, g = new THREE.BoxGeometry(s * 1.3, s * 0.6, s)
		g.rotateY(rnd() * 3.14); g.rotateX((rnd() - 0.5) * 0.4)
		const [x, z] = at(u, v)
		g.translate(x, SAND_Y - 0.15 + s * 0.2, z)
		blocks.push(g)
	}
	const stone = noisy(new THREE.MeshStandardMaterial({ color: 0xa99d84, roughness: 0.95 }), `
		vec2 q = vec2(bW.x + bW.z, bW.y * 2.4);
		vec2 c = floor(vec2(q.x * 0.9 + floor(q.y) * 0.5, q.y));
		diffuseColor.rgb *= 0.78 + 0.3 * sdHash(c) - 0.12 * sdNoise(bW.xz * 0.7);
		diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.28, 0.3, 0.24), (1.0 - smoothstep(${(SAND_Y - 0.6).toFixed(2)}, ${(SAND_Y + 0.15).toFixed(2)}, bW.y)) * 0.7);`)
	// the fortress stands on its own raised bank of sand and rubble (the traced spit is too rough to hold it)
	{
		const m = 7, corners = [[-HL - m, -HW - m], [HL + m, -HW - m], [HL + m, HW + m], [-HL - m, HW + m]].map(([u, v]) => at(u, v))
		const shape = new THREE.Shape(corners.map(([x, z]) => new THREE.Vector2(x, -z)))
		const bank = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: SAND_Y + 0.38, bevelEnabled: false }).rotateX(-Math.PI / 2).translate(0, -0.4, 0), sandMat)
		bank.receiveShadow = true
		group.add(bank)
	}
	const ruins = new THREE.Mesh(BufferGeometryUtils.mergeGeometries([...walls, ...towers, ...blocks], false), stone)
	ruins.castShadow = true; ruins.receiveShadow = true
	group.add(ruins)
	return group
}
