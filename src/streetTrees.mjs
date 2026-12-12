// Tree rows along the avenues: OSM maps only a few thousand street trees, but Baku's main streets are
// lined with planes, mulberries and pines. Trees stand in the sidewalk ~1.3 m from the kerb, every
// 8–11 m, on trunk and primary roads citywide and on secondary/tertiary streets in the inner city.
// A spot is dropped near junctions, crossings, signals, driveways, other carriageways, buildings,
// bridges and the trees OSM already has.
import * as THREE from 'three'
import { hwOf, kerbLaneOf } from './streets.mjs?v=15'
import { junctionAsphalt } from './gores.mjs?v=4'
import { lodOf, updateLod } from './tiles.mjs?v=7'

const CELL = 24
const hash = (a, b) => { const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return v - Math.floor(v) }

class Grid {
	constructor() { this.m = new Map() }
	add(x0, z0, x1, z1, item) {
		for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++)
			for (let j = Math.floor(z0 / CELL); j <= Math.floor(z1 / CELL); j++) {
				const k = i + ',' + j; let a = this.m.get(k); if (!a) this.m.set(k, a = []); a.push(item)
			}
	}
	near(x, z, r, f) {
		const seen = new Set()
		for (let i = Math.floor((x - r) / CELL); i <= Math.floor((x + r) / CELL); i++)
			for (let j = Math.floor((z - r) / CELL); j <= Math.floor((z + r) / CELL); j++) {
				const a = this.m.get(i + ',' + j); if (!a) continue
				for (const it of a) { if (seen.has(it)) continue; seen.add(it); if (f(it)) return true }
			}
		return false
	}
}
const segDist = (x, z, a, b) => {
	const dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz
	const t = l2 ? Math.min(Math.max(((x - a[0]) * dx + (z - a[1]) * dz) / l2, 0), 1) : 0
	return Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t)
}
const inside = (x, z, P) => {
	let s = false
	for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
		const [xi, zi] = P[i], [xj, zj] = P[j]
		if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) s = !s
	}
	return s
}

// footprints: [{ P }] in projected metres; returns a test "is (x, z) inside or within `clear` of one"
function footprintTest(footprints, clear) {
	const grid = new Grid()
	for (const f of footprints) {
		let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity
		for (const [x, z] of f.P) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z) }
		grid.add(x0 - clear, z0 - clear, x1 + clear, z1 + clear, { P: f.P, x0, x1, z0, z1 })
	}
	return (x, z) => grid.near(x, z, 0, f => {
		if (x < f.x0 - clear || x > f.x1 + clear || z < f.z0 - clear || z > f.z1 + clear) return false
		if (inside(x, z, f.P)) return true
		for (let i = 0; i < f.P.length; i++) if (segDist(x, z, f.P[i], f.P[(i + 1) % f.P.length]) < clear) return true
		return false
	})
}

// returns [[x, z, scale]]; inner: max distance (m) from the centre for secondary/tertiary rows
export function streetTreeSpots(roadsDoc, footprints, osmTrees, proj, { centre, inner = 6000, minorRows = true, elev = null } = {}) {
	const roads = roadsDoc.roads.filter(r => r.p.length > 1)
	const P = roads.map(r => r.p.map(([lon, lat]) => proj(lon, lat)))
	// carriageways and service lanes, for clearance from cross streets and driveways
	const rgrid = new Grid()
	roads.forEach((r, ri) => {
		const hw = hwOf(r), Q = P[ri]
		for (let i = 1; i < Q.length; i++) {
			const a = Q[i - 1], b = Q[i]
			const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
			rgrid.add(Math.min(a[0], b[0]) - 20, Math.min(a[1], b[1]) - 20, Math.max(a[0], b[0]) + 20, Math.max(a[1], b[1]) + 20, { a, b, hw, ri, dx: (b[0] - a[0]) / l, dz: (b[1] - a[1]) / l })
		}
	})
	for (const m of roadsDoc.minor || []) {
		const Q = m.p.map(([lon, lat]) => proj(lon, lat))
		for (let i = 1; i < Q.length; i++) {
			const a = Q[i - 1], b = Q[i]
			rgrid.add(Math.min(a[0], b[0]) - 20, Math.min(a[1], b[1]) - 20, Math.max(a[0], b[0]) + 20, Math.max(a[1], b[1]) + 20, { a, b, hw: 2.2, ri: -1, dx: 0, dz: 0 })
		}
	}
	const stops = new Grid() // crossings and signals
	for (const c of [...(roadsDoc.crossings || []), ...(roadsDoc.signals || [])]) { const [x, z] = proj(c[0], c[1]); stops.add(x, z, x, z, [x, z]) }
	const trees = new Grid()
	for (const [x, z] of osmTrees) trees.add(x, z, x, z, [x, z])
	const blocked = footprintTest(footprints, 2.2)
	// the asphalt the street renderer adds at forks and junction corners
	const gores = new Grid()
	for (const G of junctionAsphalt(roads.filter(r => !elev?.of(r)), proj, hwOf, roadsDoc.minor || [], kerbLaneOf)) {
		let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity
		for (const [x, z] of G) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z) }
		gores.add(x0, z0, x1, z1, G)
	}

	const out = []
	roads.forEach((r, ri) => {
		if (r.m || r.n || r.b || r.k > 2) return
		const Q = P[ri], h0 = hash(r.p[0][0] * 1e4, r.p[0][1] * 1e4)
		if (r.k === 2) {
			if (!minorRows || h0 > 0.55) return
			if (Math.hypot(Q[0][0] - centre[0], Q[0][1] - centre[1]) > inner) return
		} else if (h0 > 0.85) return
		const hw = hwOf(r), off = hw + 1.3, E = elev?.of(r) // no trees on bridge ramps
		let u0 = 0
		const spacing = 8 + 3 * hash(h0, 2), base = 0.8 + 0.35 * hash(h0, 3)
		for (const side of [-1, 1]) {
			let d = hash(h0, side) * spacing
			for (let i = 1; i < Q.length; i++) {
				const a = Q[i - 1], b = Q[i], L = Math.hypot(b[0] - a[0], b[1] - a[1])
				if (L < 1e-6) continue
				const tx = (b[0] - a[0]) / L, tz = (b[1] - a[1]) / L
				for (; d < L; d += spacing) {
					const x = a[0] + tx * d - tz * off * side, z = a[1] + tz * d + tx * off * side
					if (hash(x, z) < 0.08) continue // the odd missing tree
					if (E && E.h(u0 + d) > 0.2) continue
					if (stops.near(x, z, off + 6, ([sx, sz]) => Math.hypot(x - sx, z - sz) < Math.hypot(off, 5.5))) continue
					// the same street (this way, its continuation, the other half of a dual carriageway) only
					// needs the kerb clear; cross streets keep the corner open, driveways a car's width
					if (rgrid.near(x, z, 20, s => segDist(x, z, s.a, s.b) < s.hw + (s.ri < 0 ? 1.2 : s.ri === ri || Math.abs(s.dx * tx + s.dz * tz) > 0.95 ? 1.0 : 6))) continue
					if (trees.near(x, z, 5, ([px, pz]) => Math.hypot(x - px, z - pz) < 5)) continue
					if (blocked(x, z)) continue
					if (gores.near(x, z, 1, G => inside(x, z, G))) continue
					trees.add(x, z, x, z, [x, z])
					out.push([x, z, base * (0.92 + 0.16 * hash(z, x))])
				}
				d -= L; u0 += L
			}
			u0 = 0
		}
	})
	return out
}

// instanced street trees sharing the park trees' geometry and material, in 500 m tiles: tiles beyond
// FAR are hidden (a tree there is under a pixel), those beyond LOD draw lodGeometry (a few pixels tall),
// only those within SHADOW cast shadows.
// hideInHouses(houses) drops the trees a late-loaded set of buildings (the GlobalBuildingAtlas houses,
// decodeGba's flat { n, start, xz }) turns out to stand on.
const TILE = 500, FAR = 2600, SHADOW = 900, LOD = 1200
export function buildStreetTrees(spots, geometry, material, lodGeometry = null) {
	const group = new THREE.Group(), tiles = new Map()
	spots.forEach((sp, i) => {
		const k = Math.floor(sp[0] / TILE) + ',' + Math.floor(sp[1] / TILE)
		let t = tiles.get(k); if (!t) tiles.set(k, t = []); t.push(i)
	})
	const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), v = new THREE.Vector3(), c = new THREE.Color(), up = new THREE.Vector3(0, 1, 0)
	const where = new Array(spots.length), list = []
	for (const [k, idx] of tiles) {
		const [tx, tz] = k.split(',').map(Number)
		const mesh = new THREE.InstancedMesh(geometry, material, idx.length)
		idx.forEach((i, j) => {
			const [x, z, sc] = spots[i], r = hash(x * 0.37, z * 0.71)
			q.setFromAxisAngle(up, r * Math.PI * 2)
			m.compose(v.set(x, 0, z), q, s.set(sc, sc * (0.95 + 0.15 * r), sc))
			mesh.setMatrixAt(j, m)
			mesh.setColorAt(j, c.setHSL(0.23 + 0.06 * r, 0.42 + 0.15 * hash(z, 1), 0.12 + 0.05 * hash(x, 2)))
			where[i] = [mesh, j]
		})
		mesh.castShadow = true; mesh.receiveShadow = true
		mesh.computeBoundingSphere()
		const lod = lodGeometry ? lodOf(mesh, lodGeometry) : null
		group.add(mesh); if (lod) group.add(lod)
		list.push({ near: mesh, lod, x: (tx + 0.5) * TILE, z: (tz + 0.5) * TILE })
	}
	return {
		mesh: group, count: spots.length,
		// true when the set of shadow casters changed (the cached shadow map is stale)
		update: cam => updateLod(list, cam, LOD, FAR, SHADOW),
		// the trees within 1.5 m of a house (footprintTest's rule), found the other way round: trees in a
		// grid, each house tests the few near it, straight from the flat arrays. Indexing ~175k houses to
		// test the trees took ~140 ms on the main thread.
		hideInHouses({ n: N, start, xz }) {
			const clear = 1.5, C = 50, cells = new Map(), key = (i, j) => (i + 32768) * 65536 + (j + 32768)
			spots.forEach(([x, z], i) => { const k = key(Math.floor(x / C), Math.floor(z / C)); let a = cells.get(k); if (!a) cells.set(k, a = []); a.push(i) })
			const hidden = new Uint8Array(spots.length)
			for (let b = 0; b < N; b++) {
				let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity
				for (let v = start[b]; v < start[b + 1]; v++) { const x = xz[v * 2], z = xz[v * 2 + 1]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z }
				let P = null
				for (let ci = Math.floor((x0 - clear) / C); ci <= Math.floor((x1 + clear) / C); ci++)
					for (let cj = Math.floor((z0 - clear) / C); cj <= Math.floor((z1 + clear) / C); cj++) {
						const a = cells.get(key(ci, cj)); if (!a) continue
						for (const i of a) {
							if (hidden[i]) continue
							const [x, z] = spots[i]
							if (x < x0 - clear || x > x1 + clear || z < z0 - clear || z > z1 + clear) continue
							if (!P) { P = []; for (let v = start[b]; v < start[b + 1]; v++) P.push([xz[v * 2], xz[v * 2 + 1]]) }
							let hit = inside(x, z, P)
							for (let e = 0; !hit && e < P.length; e++) hit = segDist(x, z, P[e], P[(e + 1) % P.length]) < clear
							if (hit) hidden[i] = 1
						}
					}
			}
			const zero = new THREE.Matrix4().makeScale(0, 0, 0)
			let n = 0
			hidden.forEach((h, i) => { if (h) { const [ms, j] = where[i]; ms.setMatrixAt(j, zero); ms.instanceMatrix.needsUpdate = true; n++ } })
			return n
		},
	}
}
