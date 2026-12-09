// build_rail.mjs — railway tracks + Absheron suburban train lines -> data/rail.json
//
//   osmium tags-filter raw/baku.osm.pbf w/railway=rail r/route=train -o raw/rail.osm.pbf --overwrite
//   osmium cat raw/rail.osm.pbf -f opl -o raw/rail.opl --overwrite
//   node scripts/build_rail.mjs raw/rail.opl data/rail.json
//
// `lines` uses the metro.json shape so src/metroSim.mjs can run it. OSM has no timetable:
// headway, speed and dwell below are assumptions, not data.

import fs from 'node:fs'
import { readOpl } from './lib/opl.mjs'

const [inPath, outPath] = process.argv.slice(2)
const { nodes, wayTags, rels, stitch, toLonLat } = readOpl(inPath)

const BOX = { s: 40.3, n: 40.6, w: 49.6, e: 50.1 }
const inBox = ([lon, lat]) => lat > BOX.s && lat < BOX.n && lon > BOX.w && lon < BOX.e
const KX = Math.cos((40.375 * Math.PI) / 180) * 111320, KY = 110540
const dist = (a, b) => Math.hypot((a[0] - b[0]) * KX, (a[1] - b[1]) * KY)

// tracks: k 0 = main/branch line, 1 = yard/siding/industrial
const tracks = []
for (const [id, t] of wayTags) {
	if (t.railway !== 'rail') continue
	const p = toLonLat(stitch([id]).ids || [])
	if (p.length < 2 || !p.some(inBox)) continue
	tracks.push({ k: t.service || /industrial|military|test/.test(t.usage || '') ? 1 : 0, p })
}

// Absheron ring suburban service (ADY), one relation per route; the sim runs both directions
const LINES = [
	{ id: 9128774, ref: 'S1', colour: '#f0a030', headway: 3600 }, // Bakı – Pirşağı – Sumqayıt
	{ id: 17217385, ref: 'S2', colour: '#e0d040', headway: 3600, phase: 1800 }, // Bakı – Xırdalan – Sumqayıt
]
const lines = []
for (const L of LINES) {
	const r = rels.find(x => x.id === String(L.id))
	if (!r) { console.warn('missing relation', L.id); continue }
	const s = stitch(r.members.filter(m => m.type === 'w' && m.role === '').map(m => m.ref))
	const path = toLonLat(s.ids)
	const cum = [0]
	for (let i = 1; i < path.length; i++) cum.push(cum[i - 1] + dist(path[i - 1], path[i]))
	const stops = []
	for (const m of r.members) {
		if (m.type !== 'n' || !m.role.startsWith('stop')) continue
		const n = nodes.get(m.ref)
		if (!n) continue
		let best = Infinity, at = 0
		for (let i = 1; i < path.length; i++) {
			const a = path[i - 1], b = path[i]
			const ax = (b[0] - a[0]) * KX, ay = (b[1] - a[1]) * KY, px = (n.lon - a[0]) * KX, py = (n.lat - a[1]) * KY
			const L2 = ax * ax + ay * ay || 1
			const t = Math.max(0, Math.min(1, (px * ax + py * ay) / L2))
			const d = Math.hypot(px - t * ax, py - t * ay)
			if (d < best) { best = d; at = cum[i - 1] + t * Math.sqrt(L2) }
		}
		if (best < 150) stops.push({ name: n.tags['name:en'] || n.tags.name || '', lon: n.lon, lat: n.lat, at: Math.round(at), off: Math.round(best) })
	}
	stops.sort((a, b) => a.at - b.at)
	// assumed service: 80 km/h line speed, 1 min stops, 06:00–23:00
	lines.push({ id: L.id, ref: L.ref, name: r.tags.name, colour: L.colour, length: Math.round(cum.at(-1)), path, stops,
		headway: L.headway, phase: L.phase || 0, cruise: 22, dwell: 60, service: [6 * 3600, 23 * 3600] })
	console.log(L.ref, r.tags.name, (cum.at(-1) / 1000).toFixed(1) + ' km', 'gaps', s.gaps, 'stops', stops.length)
}

fs.writeFileSync(outPath, JSON.stringify({ source: 'OpenStreetMap contributors (ODbL); train timetable assumed', tracks, lines }))
console.log('tracks', tracks.length, '->', outPath, fs.statSync(outPath).size, 'bytes')
