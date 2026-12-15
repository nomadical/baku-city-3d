// The GlobalBuildingAtlas houses' data and geometry, with no three.js, so the house worker can build them
// (workers don't get the page's import map); gbaBuildings.mjs has the page side.
import earcut from 'https://esm.sh/earcut@2.2.4'
import { orientedBox } from './footprint.mjs?v=1'
import { splitTiles } from './tileSplit.mjs?v=1'
import { standOn } from './stand.mjs?v=1'

// [h dm, x0, y0, dx, dy, ...] (1e-6 deg from centre) -> projected footprints:
// { n, h: heights, start: first vertex of each house (n + 1 entries), xz: [x, z, x, z, ...],
//   base: ground height each house's floor stands on, foot: its walls' bottom below that (stand.mjs) }
export function decodeGba(doc, proj, ground = () => 0) {
	const [cx, cy] = doc.center, q = doc.q, B = doc.buildings, n = B.length
	let nv = 0
	for (const a of B) nv += (a.length - 1) / 2
	const h = new Float32Array(n), start = new Uint32Array(n + 1), xz = new Float32Array(nv * 2)
	let v = 0
	for (let b = 0; b < n; b++) {
		const a = B[b]
		h[b] = a[0] / 10; start[b] = v
		let x = 0, y = 0
		for (let i = 1; i < a.length; i += 2) {
			x += a[i]; y += a[i + 1]
			const [px, pz] = proj(cx + x * q, cy + y * q)
			xz[v * 2] = px; xz[v * 2 + 1] = pz; v++
		}
	}
	start[n] = v
	const base = new Float32Array(n), foot = new Float32Array(n)
	for (let b = 0; b < n; b++) {
		const P = []
		for (let i = start[b]; i < start[b + 1]; i++) P.push([xz[i * 2], xz[i * 2 + 1]])
		const s = standOn(ground, P, h[b])
		base[b] = s.base; foot[b] = s.foot
	}
	return { n, h, start, xz, base, foot }
}

// walk/fly colliders for the houses, in the shape walkColliders produces; built on demand (walk mode)
export function gbaColliders(g) {
	const out = new Array(g.n)
	for (let b = 0; b < g.n; b++) {
		const P = []
		for (let v = g.start[b]; v < g.start[b + 1]; v++) P.push([g.xz[v * 2], g.xz[v * 2 + 1]])
		out[b] = { P, holes: [], bottom: g.base[b] + (g.foot ? g.foot[b] : 0), top: g.base[b] + g.h[b] }
	}
	return out
}

// palette: makePalette's { wallColour, roofColour, tinColour }, as for the OSM buildings;
// pitched: near-rectangular houses get tin roofs (tinColour).
// far: the version for several kilometres off, drawn with gbaFarMaterial: only each roof outline at its
// height (a pitched one flat at mid-slope, in its tin), with what the shader needs to stand in for the
// walls: aW (their mean colour), aC (each corner's outward direction), aS (the house's size, sqrt area),
// aB.x the walls' foot below the floor (stand.mjs)
// Returns plain arrays, { attributes: [[name, { array, itemSize, normalized }]], index }, for splitTiles.
// the Old City inside its walls (scripts/old_centre.json, projected): houses there are class 9, the
// Old City's limestone, with flat roofs, as the OSM ones (scripts/drop_temporary.mjs)
const OLD_CITY = [[-1533.9,979.4],[-1528.0,983.8],[-1523.7,1010.3],[-1523.7,1015.9],[-1512.7,1040.2],[-1517.0,1046.8],[-1511.0,1049.0],[-1506.8,1082.2],[-1502.5,1085.5],[-1502.5,1117.6],[-1497.4,1124.2],[-1493.2,1156.2],[-1487.3,1160.7],[-1428.7,1210.4],[-1332.9,1270.1],[-1282.8,1199.4],[-1220.0,1129.7],[-1126.7,1054.6],[-1093.6,1021.4],[-1072.4,992.6],[-1066.5,982.7],[-1044.4,871.1],[-1058.0,832.4],[-1077.5,772.7],[-1089.4,740.6],[-1096.1,715.2],[-1117.4,688.7],[-1117.4,687.6],[-1119.9,687.6],[-1147.1,688.7],[-1149.6,687.6],[-1154.7,689.8],[-1166.6,689.8],[-1175.9,689.8],[-1176.7,687.6],[-1178.4,687.6],[-1186.9,689.8],[-1203.0,687.6],[-1205.6,684.2],[-1209.8,685.3],[-1210.7,688.7],[-1235.3,693.1],[-1237.8,694.2],[-1237.8,696.4],[-1259.9,706.4],[-1262.4,707.5],[-1262.4,709.7],[-1283.6,720.7],[-1285.3,719.6],[-1287.0,720.7],[-1308.2,731.8],[-1309.9,730.7],[-1312.5,731.8],[-1333.7,739.5],[-1357.5,753.9],[-1380.4,767.1],[-1385.5,771.6],[-1406.7,791.5],[-1413.5,798.1],[-1485.6,868.8],[-1492.4,875.5],[-1499.1,895.4],[-1500.8,902.0],[-1510.2,919.7],[-1514.4,924.1],[-1516.1,947.3],[-1522.0,950.6],[-1519.5,956.2],[-1531.4,975.0]]
function inOldCity(x, z) {
	let c = false
	for (let i = 0, j = OLD_CITY.length - 1; i < OLD_CITY.length; j = i++) {
		const [ax, az] = OLD_CITY[i], [bx, bz] = OLD_CITY[j]
		if ((az > z) !== (bz > z) && x < (bx - ax) * (z - az) / (bz - az) + ax) c = !c
	}
	return c
}

export function buildGbaArrays(g, { wallColour, roofColour, tinColour: tin }, { pitched = true, far = false } = {}) {
	const tinColour = pitched ? tin : null
	const { n: N, h: H, start, xz } = g
	const nIn = start[N] // footprint vertices
	const nv = far ? nIn : nIn * 5 + (tinColour ? N * 14 : 0), ni = (far ? 0 : nIn * 6) + Math.max(0, nIn - 2 * N) * 3 + (tinColour && !far ? N * 18 : 0)
	const aw = far ? new Uint8Array(nv * 3) : null, ac = far ? new Int8Array(nv * 2) : null, as = far ? new Float32Array(nv) : null
	const pos = new Float32Array(nv * 3), nrm = new Int8Array(nv * 3), col = new Uint8Array(nv * 3), ab = new Float32Array(nv * 3), tb = new Float32Array(nv)
	let curBase = 0, cls = 1
	const idx = new Uint32Array(ni)
	let v = 0, t = 0
	const put = (x, y, z, nx, nz, c, h, r1, ny = nx === 0 && nz === 0 ? 1 : 0) => {
		pos[v * 3] = x; pos[v * 3 + 1] = y; pos[v * 3 + 2] = z
		nrm[v * 3] = Math.round(nx * 127); nrm[v * 3 + 1] = Math.round(ny * 127); nrm[v * 3 + 2] = Math.round(nz * 127)
		col[v * 3] = c[0]; col[v * 3 + 1] = c[1]; col[v * 3 + 2] = c[2]
		ab[v * 3] = cls; ab[v * 3 + 1] = h; ab[v * 3 + 2] = r1 // class 1 (residential; 9 in the Old City), height, seed
		tb[v] = curBase
		return v++
	}
	// emit triangle a, b, c facing (nx, ny, nz): swap two corners if its winding points the other way
	const tri = (a, b, c, nx, ny, nz) => {
		const ux = pos[b * 3] - pos[a * 3], uy = pos[b * 3 + 1] - pos[a * 3 + 1], uz = pos[b * 3 + 2] - pos[a * 3 + 2]
		const wx = pos[c * 3] - pos[a * 3], wy = pos[c * 3 + 1] - pos[a * 3 + 1], wz = pos[c * 3 + 2] - pos[a * 3 + 2]
		const d = (uy * wz - uz * wy) * nx + (uz * wx - ux * wz) * ny + (ux * wy - uy * wx) * nz
		idx[t++] = a; if (d >= 0) { idx[t++] = b; idx[t++] = c } else { idx[t++] = c; idx[t++] = b }
	}
	const fract = x => x - Math.floor(x)
	// hipped or gabled roof over the footprint's bounding rectangle (no overhang: GBA outlines are roof edges)
	const roofOver = ({ box, rise, eave, hip }, tin, gableC, h, r1) => {
		const { cx, cz, ux, uz, vx, vz, hl, hs } = box
		const at = (a, b, y) => [cx + ux * a + vx * b, y, cz + uz * a + vz * b]
		const c = [at(-hl, -hs, eave), at(hl, -hs, eave), at(hl, hs, eave), at(-hl, hs, eave)]
		const rl = hip ? Math.max(hl - hs, 0) : hl
		const r0 = at(-rl, 0, eave + rise), r1p = at(rl, 0, eave + rise)
		const face = (pts, colour, flatN) => {
			const [a, b, d] = pts
			let nx, ny, nz
			if (flatN) [nx, ny, nz] = flatN
			else {
				const ux_ = b[0] - a[0], uy = b[1] - a[1], uz_ = b[2] - a[2], wx = d[0] - a[0], wy = d[1] - a[1], wz = d[2] - a[2]
				nx = uy * wz - uz_ * wy; ny = uz_ * wx - ux_ * wz; nz = ux_ * wy - uy * wx
				const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l
				if (ny < 0) { nx = -nx; ny = -ny; nz = -nz }
			}
			const s = v
			for (const p of pts) put(p[0], p[1], p[2], nx, nz, colour, h, r1, ny)
			tri(s, s + 1, s + 2, nx, ny, nz)
			if (pts.length === 4) tri(s, s + 2, s + 3, nx, ny, nz)
		}
		face([c[0], c[1], r1p, r0], tin)
		face([c[2], c[3], r0, r1p], tin)
		if (hip) { face([c[1], c[2], r1p], tin); face([c[3], c[0], r0], tin) }
		else { face([c[1], c[2], r1p], gableC, [ux, 0, uz]); face([c[3], c[0], r0], gableC, [-ux, 0, -uz]) }
	}
	const c8 = (c, s = 1) => [Math.min(255, c.r * s * 255) | 0, Math.min(255, c.g * s * 255) | 0, Math.min(255, c.b * s * 255) | 0]
	const b = { h: 0, k: 1 }
	for (let bi = 0; bi < N; bi++) {
		const s0 = start[bi], n = start[bi + 1] - s0, h = H[bi]
		curBase = g.base ? g.base[bi] : 0
		const fy = g.foot ? g.foot[bi] : 0
		const X = i => xz[(s0 + i) * 2], Z = i => xz[(s0 + i) * 2 + 1]
		let A = 0 // signed area in the x/z plane: sign tells which side of each edge is outside
		for (let i = 0; i < n; i++) { const j = (i + 1) % n; A += X(i) * Z(j) - X(j) * Z(i) }
		const sg = A > 0 ? 1 : -1
		const r1 = fract(Math.sin((bi + 7) * 12.9898) * 43758.5453), r2 = fract(Math.sin((bi + 7) * 78.2330) * 24634.6345)
		b.h = h
		let mx = 0, mz = 0; for (let i = 0; i < n; i++) { mx += X(i) / n; mz += Z(i) / n }
		cls = b.k = inOldCity(mx, mz) ? 9 : 1
		const wall = wallColour(b, r1, r2), roof = c8(roofColour(b, r1, r2))
		const lo = c8(wall, 0.55), hi = c8(wall, 1) // same street-level darkening as the OSM buildings
		// pitched tin roof on most near-rectangular one-storey houses: eaves drop so the ridge keeps the
		// measured (satellite) height
		let pitch = null
		const r3 = fract(Math.sin((bi + 7) * 39.3468) * 11057.2117)
		if (tinColour && cls !== 9 && r3 < (h < 8 ? 0.7 : 0.25) && h < 20) {
			const P = []; for (let i = 0; i < n; i++) P.push([X(i), Z(i)])
			const box = orientedBox(P)
			if (box && box.hs > 2 && box.hl < 40 && Math.abs(A) / 2 / box.area > 0.93) {
				const rise = Math.min(box.hs * 0.55, 3, h * 0.35)
				pitch = { box, rise, eave: h - rise, hip: r3 < 0.4 }
			}
		}
		const hw = pitch ? pitch.eave : h
		if (far) {
			const base = v, y = pitch ? h - pitch.rise / 2 : h, c = pitch ? c8(tinColour(r1, r2)) : roof
			const wm = c8(wall, 0.62), size = Math.sqrt(Math.abs(A) / 2) // walls: street-level darkening and the side in shade
			for (let i = 0; i < n; i++) {
				const p = (i + n - 1) % n, q = (i + 1) % n
				let nx = (Z(q) - Z(p)) * sg, nz = -(X(q) - X(p)) * sg; const l = Math.hypot(nx, nz) || 1
				const k = put(X(i), y, Z(i), 0, 0, c, h, r1)
				aw.set(wm, k * 3); ac[k * 2] = Math.round(nx / l * 127); ac[k * 2 + 1] = Math.round(nz / l * 127); as[k] = size
				ab[k * 3] = fy // aB.x: the walls' foot (below the floor on a slope), where near-side corners drop to
			}
			const tris = earcut(xz.subarray(s0 * 2, (s0 + n) * 2))
			for (let i = 0; i < tris.length; i += 3) tri(base + tris[i], base + tris[i + 1], base + tris[i + 2], 0, 1, 0)
			continue
		}
		for (let i = 0; i < n; i++) {
			const j = (i + 1) % n, x0 = X(i), z0 = Z(i), x1 = X(j), z1 = Z(j)
			let nx = (z1 - z0) * sg, nz = -(x1 - x0) * sg
			const L = Math.hypot(nx, nz) || 1; nx /= L; nz /= L
			const s = put(x0, fy, z0, nx, nz, lo, h, r1); put(x1, fy, z1, nx, nz, lo, h, r1)
			put(x1, hw, z1, nx, nz, hi, h, r1); put(x0, hw, z0, nx, nz, hi, h, r1)
			tri(s, s + 1, s + 2, nx, 0, nz); tri(s, s + 2, s + 3, nx, 0, nz)
		}
		if (pitch) { roofOver(pitch, c8(tinColour(r1, r2)), hi, h, r1); continue }
		const base = v
		for (let i = 0; i < n; i++) put(X(i), h, Z(i), 0, 0, roof, h, r1)
		const tris = earcut(xz.subarray(s0 * 2, (s0 + n) * 2))
		for (let i = 0; i < tris.length; i += 3) tri(base + tris[i], base + tris[i + 1], base + tris[i + 2], 0, 1, 0)
	}
	const A = (array, itemSize, normalized = false) => ({ array, itemSize, normalized })
	const attributes = [['position', A(pos.subarray(0, v * 3), 3)], ['normal', A(nrm.subarray(0, v * 3), 3, true)],
		['color', A(col.subarray(0, v * 3), 3, true)], ['aB', A(ab.subarray(0, v * 3), 3)], ['aTBase', A(tb.subarray(0, v), 1)]]
	if (far) attributes.push(['aW', A(aw.subarray(0, v * 3), 3, true)], ['aC', A(ac.subarray(0, v * 2), 2, true)], ['aS', A(as.subarray(0, v), 1)])
	return { attributes, index: idx.subarray(0, t) }
}


// Everything between the JSON and the meshes: footprints decoded and projected, then the near and the far
// version built and split into the 2 km tiles the page draws (tiles.mjs adoptTiles). Runs in gbaWorker.mjs,
// or on the page if a worker can't.
export function buildGbaTiles(doc, proj, ground, palette, pitched) {
	const houses = decodeGba(doc, proj, ground)
	const near = splitTiles(buildGbaArrays(houses, palette, { pitched }), { size: 2000 })
	const far = splitTiles(buildGbaArrays(houses, palette, { pitched, far: true }), { size: 2000 })
	return { houses, near, far }
}
