import fs from 'fs'
const [,, inp, out] = process.argv
const d = JSON.parse(fs.readFileSync(inp))
const KEEP = [456668, 7680413, 456667, 7664611, 22283230]
const COL = { red: '#e8322b', green: '#1fa34a', lightgreen: '#8bd14a', purple: '#9b4fd6' }
const ways = new Map(d.elements.filter(e => e.type === 'way').map(e => [e.id, e]))
const nodes = new Map(d.elements.filter(e => e.type === 'node').map(e => [e.id, e]))
const KX = Math.cos(40.375 * Math.PI / 180) * 111320, KY = 110540
const dist = (a, b) => Math.hypot((a[0] - b[0]) * KX, (a[1] - b[1]) * KY)
const same = (a, b) => dist(a, b) < 1
const lines = []
for (const id of KEEP) {
	const r = d.elements.find(e => e.id === id)
	const segs = r.members.filter(m => m.type === 'way' && m.role === '').map(m => (m.geometry || ways.get(m.ref)?.geometry || []).map(p => [p.lon, p.lat]))
	// orient & chain
	let path = segs[0].slice()
	if (segs.length > 1) {
		const n = segs[1]
		const e0 = path[path.length - 1], s0 = path[0]
		const touchEnd = same(e0, n[0]) || same(e0, n[n.length - 1])
		if (!touchEnd && (same(s0, n[0]) || same(s0, n[n.length - 1]))) path.reverse()
		else if (!touchEnd) { const dE = Math.min(dist(e0, n[0]), dist(e0, n.at(-1))), dS = Math.min(dist(s0, n[0]), dist(s0, n.at(-1))); if (dS < dE) path.reverse() }
	}
	for (const s of segs.slice(1)) {
		const end = path[path.length - 1]
		const seg = dist(end, s[0]) <= dist(end, s[s.length - 1]) ? s : s.slice().reverse()
		path.push(...(same(end, seg[0]) ? seg.slice(1) : seg))
	}
	// cumulative distance
	const cum = [0]; for (let i = 1; i < path.length; i++) cum.push(cum[i - 1] + dist(path[i - 1], path[i]))
	const len = cum.at(-1)
	// stops projected onto path
	const stops = r.members.filter(m => m.type === 'node' && m.role.startsWith('stop')).map(m => {
		const nd = nodes.get(m.ref); const p = [m.lon ?? nd.lon, m.lat ?? nd.lat]
		let best = 1e18, at = 0
		for (let i = 1; i < path.length; i++) {
			const a = path[i - 1], b = path[i]
			const ax = (b[0] - a[0]) * KX, ay = (b[1] - a[1]) * KY, px = (p[0] - a[0]) * KX, py = (p[1] - a[1]) * KY
			const L2 = ax * ax + ay * ay || 1; const t = Math.max(0, Math.min(1, (px * ax + py * ay) / L2))
			const dd = Math.hypot(px - t * ax, py - t * ay)
			if (dd < best) { best = dd; at = cum[i - 1] + t * Math.sqrt(L2) }
		}
		let t = nd?.tags || {}
		if (!t.name) { let bd = 1e18; for (const n of nodes.values()) if (n.tags?.name && !/^Y\d|deposu|entrance/.test(n.tags.name)) { const dd = dist(p, [n.lon, n.lat]); if (dd < bd) { bd = dd; t = n.tags } } }
		return { name: t['name:en'] || t.name || '', lon: p[0], lat: p[1], at: Math.round(at), off: Math.round(best) }
	})
	const t = r.tags
	lines.push({ id, ref: t.ref, name: t.name, colour: COL[t.colour] || t.colour, length: Math.round(len), path, stops })
	console.log(t.ref, t.name, 'len', (len / 1000).toFixed(1) + 'km', 'pts', path.length, 'segs', segs.length, 'stops', stops.map(s => `${s.name}@${(s.at/1000).toFixed(1)}(${s.off}m)`).join(' '))
}
fs.writeFileSync(out, JSON.stringify({ source: 'OpenStreetMap contributors (ODbL)', lines }))
