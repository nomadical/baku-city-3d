// build_bus_osm.mjs — OSM bus route relations (OPL from osmium) -> data/bus_routes_osm.json
//
// Same shape as the local AYNA file busSim.mjs already reads, so the two are
// interchangeable. OSM data is ODbL: publishable with attribution.
//
//   osmium tags-filter raw/baku.osm.pbf r/route=bus,minibus -o raw/bus.osm.pbf --overwrite
//   osmium cat raw/bus.osm.pbf -f opl -o raw/bus.opl --overwrite
//   node scripts/build_bus_osm.mjs raw/bus.opl data/bus_routes_osm.json
//
// Each OSM relation is one direction (PTv2); directions are paired by route_master,
// falling back to the ref tag.

import fs from 'node:fs'
import { readOpl } from './lib/opl.mjs'

const [inPath, outPath] = process.argv.slice(2)
if (!inPath || !outPath) {
	console.error('usage: node build_bus_osm.mjs <bus.opl> <out.json>')
	process.exit(1)
}

const { nodes, rels, stitch, toLonLat } = readOpl(inPath)

const lengthKm = pts => {
	let m = 0
	for (let i = 1; i < pts.length; i++) {
		const [a, b] = [pts[i - 1], pts[i]]
		const kx = Math.cos((a[1] * Math.PI) / 180) * 111.32
		m += Math.hypot((b[0] - a[0]) * kx, (b[1] - a[1]) * 110.54)
	}
	return m
}

// Sumqayıt and the Absheron villages reuse Baku's route numbers, so keep only
// relations that run at least partly through the city proper (Sumqayıt routes never do).
const BAKU = { s: 40.3, n: 40.47, w: 49.76, e: 50.05 }
const inBaku = ([lon, lat]) => lat > BAKU.s && lat < BAKU.n && lon > BAKU.w && lon < BAKU.e

let gapTotal = 0
let dropped = 0
const routeRels = new Map()
for (const r of rels) {
	if (r.tags.type !== 'route') continue
	if (r.timestamp < '2020') continue // untouched for years: likely a dead route
	const s = stitch(r.members.filter(m => m.type === 'w' && !/platform/.test(m.role)).map(m => m.ref))
	if (!s.ids) continue
	r.geometry = toLonLat(s.ids)
	if (r.geometry.length < 2) continue
	if (r.geometry.filter(inBaku).length / r.geometry.length < 0.15) {
		dropped++
		continue
	}
	gapTotal += s.gaps
	routeRels.set(r.id, r)
}

// group directions: route_master first, then leftovers by ref + endpoints
const groups = []
const used = new Set()
for (const m of rels.filter(r => r.tags.type === 'route_master')) {
	const dirs = m.members.filter(x => x.type === 'r' && routeRels.has(x.ref)).map(x => routeRels.get(x.ref))
	if (!dirs.length) continue
	dirs.forEach(d => used.add(d.id))
	groups.push({ ref: m.tags.ref || dirs[0].tags.ref, master: m, dirs })
}
const loose = new Map()
for (const r of routeRels.values()) {
	if (used.has(r.id)) continue
	const key = [r.tags.ref || `rel${r.id}`, ...[r.tags.from || '', r.tags.to || ''].sort()].join('|')
	if (!loose.has(key)) loose.set(key, [])
	loose.get(key).push(r)
}
for (const dirs of loose.values()) groups.push({ ref: dirs[0].tags.ref || `rel${dirs[0].id}`, dirs })

const routes = []
for (const g of groups) {
	const directions = []
	const stops = []
	g.dirs.slice(0, 2).forEach((rel, i) => {
		const direction = i + 1
		directions.push({ direction, destination: `${rel.tags.from || '?'} - ${rel.tags.to || '?'}`, geometry: rel.geometry, osmRelation: +rel.id, osmTimestamp: rel.timestamp })
		for (const m of rel.members) {
			if (m.type !== 'n' || !/platform|stop/.test(m.role)) continue
			const n = nodes.get(m.ref)
			if (n) stops.push({ name: n.tags.name || '', lon: n.lon, lat: n.lat, direction })
		}
	})
	const t = g.dirs[0].tags
	routes.push({
		id: 0,
		number: g.ref,
		carrier: (g.master?.tags.operator || t.operator || '').trim(),
		from: t.from || '',
		to: t.to || '',
		lengthKm: +lengthKm(directions[0].geometry).toFixed(1),
		durationMin: +(t.duration || '').split(':').reduce((a, b) => a * 60 + +b, 0) || 0,
		fare: t.charge || '',
		directions,
		stops,
		stamp: directions.reduce((t, d) => (d.osmTimestamp > t ? d.osmTimestamp : t), ''),
	})
}
// a ref can still appear twice (stale duplicate); keep the freshest
const best = new Map()
for (const r of routes) if (!best.get(r.number) || r.stamp > best.get(r.number).stamp) best.set(r.number, r)
routes.length = 0
for (const r of best.values()) {
	delete r.stamp
	routes.push(r)
}
routes.sort((a, b) => a.number.localeCompare(b.number, 'en', { numeric: true }))
routes.forEach((r, i) => (r.id = i + 1))

const out = {
	source: 'OpenStreetMap contributors, ODbL 1.0 — route=bus relations around Baku',
	note: 'Route geometry and stops only; no timetable. Positions are simulated.',
	routeCount: routes.length,
	routes,
}
fs.writeFileSync(outPath, JSON.stringify(out))
console.log(`${routes.length} routes, ${routes.reduce((n, r) => n + r.directions.length, 0)} directions, ${gapTotal} way gaps, ${dropped} relations outside Baku dropped -> ${outPath}`)
