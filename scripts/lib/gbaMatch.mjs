// Satellite height (GlobalBuildingAtlas) for an OSM outline GBA does not know by OSM id: the GBA footprints
// (Microsoft- or OSM-traced) whose centre lies inside the outline, their heights averaged by area. Used only
// when they cover at least MIN_COVER of the outline; otherwise the caller keeps its footprint-size guess.
const MIN_COVER = 0.3, CELL = 0.002
const area = r => { let a = 0; for (let i = 1; i < r.length; i++) a += r[i - 1][0] * r[i][1] - r[i][0] * r[i - 1][1]; return Math.abs(a) / 2 }
const pointIn = ([x, y], P) => { let s = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const [xi, yi] = P[i], [xj, yj] = P[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) s = !s } return s }

// gba: clip_gba.mjs records ({ h, r: [outer, ...] }); returns ring ([lon, lat], closed) -> height or NaN
export function gbaSpatial(gba) {
	const grid = new Map()
	for (const g of gba) {
		if (!(g.h >= 1)) continue
		const r = g.r[0], c = [r.reduce((a, p) => a + p[0], 0) / r.length, r.reduce((a, p) => a + p[1], 0) / r.length]
		const k = Math.floor(c[0] / CELL) + ':' + Math.floor(c[1] / CELL)
		if (!grid.has(k)) grid.set(k, [])
		grid.get(k).push({ c, h: g.h, a: area(r) })
	}
	return ring => {
		let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity
		for (const [x, y] of ring) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y) }
		let sa = 0, sh = 0
		for (let gx = Math.floor(x0 / CELL); gx <= Math.floor(x1 / CELL); gx++)
			for (let gy = Math.floor(y0 / CELL); gy <= Math.floor(y1 / CELL); gy++)
				for (const g of grid.get(gx + ':' + gy) || []) if (pointIn(g.c, ring)) { sa += g.a; sh += g.a * g.h }
		return sa >= MIN_COVER * area(ring) && sa > 0 ? sh / sa : NaN
	}
}
