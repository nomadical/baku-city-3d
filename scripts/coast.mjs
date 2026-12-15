// coast.mjs — runs of the sea outline (data/water.json) inside a lon/lat box, for the seafront balustrades
// (build_landmarks.mjs) and promenades (build_roads.mjs). The sea ring's vertices in the box are split
// wherever the ring leaves the box, so a run never jumps across a headland; each point is moved `off`
// metres inland (off > 0) along the shore's normal.
import fs from 'node:fs'

const KX = Math.cos(40.37 * Math.PI / 180) * 111320, KY = 110540
const r6 = v => +v.toFixed(6)
let sea = null
const inSea = ([x, y]) => { let c = false; for (let i = 0, j = sea.length - 1; i < sea.length; j = i++) { const [xi, yi] = sea[i], [xj, yj] = sea[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c } return c }

export function coastRuns(x0, x1, y0, y1, off = 0.8, minPts = 3) {
	sea ??= JSON.parse(fs.readFileSync(new URL('../data/water.json', import.meta.url), 'utf8')).sea
	const runs = []
	let cur = []
	sea.forEach((p, i) => {
		const inBox = p[0] > x0 && p[0] < x1 && p[1] > y0 && p[1] < y1
		if (inBox) cur.push(p)
		if ((!inBox || i === sea.length - 1) && cur.length) { if (cur.length >= minPts) runs.push(cur); cur = [] }
	})
	return runs.map(run => run.map((p, i) => {
		const a = run[Math.max(0, i - 1)], b = run[Math.min(run.length - 1, i + 1)]
		const dx = (b[0] - a[0]) * KX, dy = (b[1] - a[1]) * KY, l = Math.hypot(dx, dy) || 1
		let n = [-dy / l, dx / l]
		if (inSea([p[0] + n[0] * 3 / KX, p[1] + n[1] * 3 / KY])) n = [-n[0], -n[1]]
		return [r6(p[0] + n[0] * off / KX), r6(p[1] + n[1] * off / KY)]
	}))
}
