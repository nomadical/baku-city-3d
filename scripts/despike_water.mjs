// Despike the sea ring in data/water.json: the OSM coastline sometimes runs out to the tip of a pier and
// straight back (Bayil), which draws a thin channel of sea far inland. Drops each vertex where the ring
// turns back on itself at an acute angle (< 12°) and the sliver it encloses is sea; repeats until none.
// Land spikes into the sea (real piers drawn as coastline) are kept.
import fs from 'fs'
const [,, file] = process.argv
const W = JSON.parse(fs.readFileSync(file))
const KX = 111320 * Math.cos(40.375 * Math.PI / 180), KY = 110540
const area = r => { let a = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += r[j][0] * r[i][1] - r[i][0] * r[j][1]; return a / 2 }
const orient = Math.sign(area(W.sea))
let ring = W.sea, dropped = []
for (let pass = 0; pass < 20; pass++) {
	const out = []
	let n = 0
	for (let i = 0; i < ring.length; i++) {
		const a = out.length ? out[out.length - 1] : ring[(i - 1 + ring.length) % ring.length], p = ring[i], c = ring[(i + 1) % ring.length]
		const ux = (a[0] - p[0]) * KX, uy = (a[1] - p[1]) * KY, vx = (c[0] - p[0]) * KX, vy = (c[1] - p[1]) * KY
		const lu = Math.hypot(ux, uy), lv = Math.hypot(vx, vy)
		const ang = Math.acos(Math.max(-1, Math.min(1, (ux * vx + uy * vy) / (lu * lv || 1)))) * 180 / Math.PI
		const tri = Math.sign(area([a, p, c]))
		if (lu > 20 && lv > 20 && ang < 12 && tri === orient) { n++; dropped.push(p); continue }
		out.push(p)
	}
	ring = out
	if (!n) break
}
W.sea = ring
fs.writeFileSync(file, JSON.stringify(W))
console.log('sea ring despiked:', dropped.length, 'vertices dropped', JSON.stringify(dropped))
