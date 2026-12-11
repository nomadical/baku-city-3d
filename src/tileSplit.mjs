// Splitting a big indexed mesh's arrays into square tiles, with no three.js so a worker can do it too
// (tiles.mjs turns the result into meshes). geometry: { attributes: [[name, { array, itemSize, normalized }]],
// index: array | null }. Each triangle goes to the tile of its centroid; each tile gets only the vertices
// it uses, its own index (16-bit when it can) and its bounding sphere, computed as three.js does.
// Returns [{ key: "i,j", attributes, index, sphere: [x, y, z, r] }] in order of first appearance.
export function splitTiles({ attributes, index }, { size = 2000, origin = [0, 0] } = {}) {
	const pos = attributes.find(([n]) => n === 'position')[1], P = pos.array, I = index
	const nVert = P.length / 3, nTri = Math.floor((I ? I.length : nVert) / 3)
	const vert = c => (I ? I[c] : c)
	// tile of each triangle, by centroid; counting sort of the triangles by tile
	const keyOf = new Map(), tileOf = new Int32Array(nTri), counts = [], names = []
	for (let t = 0; t < nTri; t++) {
		const a = vert(t * 3) * 3, b = vert(t * 3 + 1) * 3, c = vert(t * 3 + 2) * 3
		const x = (P[a] + P[b] + P[c]) / 3, z = (P[a + 2] + P[b + 2] + P[c + 2]) / 3
		const tx = Math.floor((x - origin[0]) / size), tz = Math.floor((z - origin[1]) / size), k = tx * 65536 + tz
		let id = keyOf.get(k)
		if (id === undefined) { id = counts.length; keyOf.set(k, id); counts.push(0); names.push(tx + ',' + tz) }
		tileOf[t] = id; counts[id]++
	}
	const start = new Int32Array(counts.length + 1)
	for (let i = 0; i < counts.length; i++) start[i + 1] = start[i] + counts[i]
	const fill = start.slice(0, -1), order = new Int32Array(nTri)
	for (let t = 0; t < nTri; t++) order[fill[tileOf[t]]++] = t

	const stamp = new Int32Array(nVert).fill(-1), remap = new Int32Array(nVert), used = new Int32Array(nVert)
	const tiles = []
	for (let id = 0; id < counts.length; id++) {
		let nv = 0, idxOut = null
		if (I) {
			const idx = new Uint32Array(counts[id] * 3)
			for (let j = start[id], o = 0; j < start[id + 1]; j++) for (let c = 0; c < 3; c++) {
				const v = I[order[j] * 3 + c]
				if (stamp[v] !== id) { stamp[v] = id; remap[v] = nv; used[nv++] = v }
				idx[o++] = remap[v]
			}
			idxOut = nv > 65535 ? idx : new Uint16Array(idx)
		} else {
			for (let j = start[id]; j < start[id + 1]; j++) for (let c = 0; c < 3; c++) used[nv++] = order[j] * 3 + c
		}
		const attrs = attributes.map(([name, a]) => {
			const n = a.itemSize, src = a.array, dst = new src.constructor(nv * n)
			for (let i = 0; i < nv; i++) { const s = used[i] * n; for (let k = 0; k < n; k++) dst[i * n + k] = src[s + k] }
			return [name, { array: dst, itemSize: n, normalized: a.normalized }]
		})
		tiles.push({ key: names[id], attributes: attrs, index: idxOut, sphere: sphereOf(attrs.find(([n]) => n === 'position')[1].array) })
	}
	return tiles
}

// three.js BufferGeometry.computeBoundingSphere: centre of the box, radius to the farthest vertex
function sphereOf(P) {
	let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity
	for (let i = 0; i < P.length; i += 3) {
		const x = P[i], y = P[i + 1], z = P[i + 2]
		if (x < x0) x0 = x; if (y < y0) y0 = y; if (z < z0) z0 = z
		if (x > x1) x1 = x; if (y > y1) y1 = y; if (z > z1) z1 = z
	}
	const cx = (x0 + x1) * 0.5, cy = (y0 + y1) * 0.5, cz = (z0 + z1) * 0.5
	let r2 = 0
	for (let i = 0; i < P.length; i += 3) { const dx = cx - P[i], dy = cy - P[i + 1], dz = cz - P[i + 2]; r2 = Math.max(r2, dx * dx + dy * dy + dz * dz) }
	return [cx, cy, cz, Math.sqrt(r2)]
}
