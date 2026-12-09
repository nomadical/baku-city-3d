import fs from 'fs'
const [,, inp, out] = process.argv
const d = JSON.parse(fs.readFileSync(inp))
const RANK = { motorway: 0, trunk: 0, motorway_link: 1, trunk_link: 1, primary: 1, primary_link: 1, secondary: 2, secondary_link: 2, tertiary: 2, residential: 3, unclassified: 3, living_street: 3 }
const roads = [], towers = []
for (const e of d.elements) {
	if (e.type !== 'way' || !e.geometry) continue
	const t = e.tags || {}
	if (t.highway in RANK) roads.push({ k: RANK[t.highway], p: e.geometry.map(g => [+g.lon.toFixed(6), +g.lat.toFixed(6)]) })
	else towers.push({ name: t.name, tags: t, p: e.geometry.map(g => [g.lon, g.lat]) })
}
const cnt = [0, 0, 0, 0]; roads.forEach(r => cnt[r.k]++)
fs.writeFileSync(out, JSON.stringify({ source: 'OpenStreetMap contributors (ODbL)', roads }))
console.log('roads', roads.length, 'by rank', cnt, 'bytes', fs.statSync(out).size)
towers.forEach(t => console.log('feature', t.name, t.tags.height, t.tags['building:levels'], t.p.length))
