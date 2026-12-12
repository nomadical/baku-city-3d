// How a building stands on sloping ground (no three.js: the house worker uses it too). Its floor is
// level; it would stand on the lowest ground under its footprint, but on a slope the uphill side then
// sinks into the hill, a low or long building's roof with it. So the building is lifted until its roof
// clears the highest ground under it by a storey (3 m, or its whole height if lower), and its walls run
// on down to the lowest ground as a plinth.
// P: footprint [[x, z], ...] (open ring); returns { base, foot }: the floor's height, and the walls'
// bottom relative to it (0, or negative under a lifted building).
export function standOn(ground, P, h) {
	let gmin = Infinity, gmax = -Infinity, x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity, cx = 0, cz = 0
	const see = (x, z) => { const g = ground(x, z); if (g < gmin) gmin = g; if (g > gmax) gmax = g }
	for (const [x, z] of P) {
		see(x, z); cx += x / P.length; cz += z / P.length
		if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z
	}
	see(cx, cz)
	// inside big footprints the ground can peak between the corners: sample a grid, keep points inside
	const span = Math.max(x1 - x0, z1 - z0)
	if (span > 12) {
		const st = Math.max(6, span / 10)
		for (let x = x0 + st / 2; x < x1; x += st) for (let z = z0 + st / 2; z < z1; z += st) {
			let c = false
			for (let i = 0, j = P.length - 1; i < P.length; j = i++) if ((P[i][1] > z) !== (P[j][1] > z) && x < (P[j][0] - P[i][0]) * (z - P[i][1]) / (P[j][1] - P[i][1]) + P[i][0]) c = !c
			if (c) see(x, z)
		}
	}
	const lift = Math.max(0, gmax - gmin - h + Math.min(h, 3))
	return { base: gmin + lift, foot: -lift }
}
