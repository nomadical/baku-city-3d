// Streets from the Geofabrik extract (osmium export -f geojsonseq of highways + crossing/signal nodes).
// roads: drivable streets by rank with lanes/oneway, tertiary (t) and kerbside parking (pk); minor: service lanes and tracks; paths: footways,
// steps, cycleways; plazas: pedestrian areas; crossings and signals: node positions (zebras, stop lines).
// Bridges carry their layer in b (roads) or b: 1 (footbridges). Tunnels are not drawn; drivable ones go to
// tunnels (centre lines only), so buses can be hidden underground. Usage: node build_roads.mjs hw.geojsonseq data/roads.json
import fs from 'fs'
import { coastRuns } from './coast.mjs'
const [,, inp, out] = process.argv
const RANK = { motorway: 0, trunk: 0, motorway_link: 1, trunk_link: 1, primary: 1, primary_link: 1, secondary: 2, secondary_link: 2, tertiary: 2, tertiary_link: 2, residential: 3, unclassified: 3, living_street: 3, busway: 3 }
const MINOR = new Set(['service', 'track'])
// kerbside parking from parking:<side> (current scheme) or parking:lane:<side> (old): sides with cars
const PARKED = new Set(['lane', 'street_side', 'on_kerb', 'half_on_kerb', 'shoulder', 'parallel', 'diagonal', 'perpendicular', 'marked', 'yes'])
const NOT_PARKED = new Set(['no', 'separate', 'no_parking', 'no_stopping', 'no_standing', 'fire_lane'])
function parkedSides(t) {
	let sides = 0, tagged = false
	for (const side of ['left', 'right']) {
		const v = t['parking:' + side] ?? t['parking:both'] ?? t['parking:lane:' + side] ?? t['parking:lane:both']
		if (PARKED.has(v)) { sides++; tagged = true } else if (NOT_PARKED.has(v)) tagged = true
	}
	return tagged ? sides : null
}
const PATH = new Set(['footway', 'path', 'steps', 'cycleway', 'pedestrian', 'bridleway'])
// squares OSM does not map as pedestrian areas: Freedom Square between the House of Government and
// Neftchilar Avenue (paved; the F1 pit garages on it are temporary)
const MANUAL_PLAZAS = [
	[[49.851618, 40.373169], [49.853989, 40.373975], [49.854433, 40.373206], [49.852062, 40.3724], [49.851618, 40.373169]],
	// Heydar Mosque's square (traced from aerial imagery: OSM maps only the fountains in it)
	[[49.824233,40.429648], [49.824555,40.4297], [49.82533,40.429648], [49.825464,40.429433], [49.825304,40.429002], [49.825116,40.428612], [49.824769,40.428509], [49.824448,40.428365], [49.8241,40.42816], [49.823805,40.428078], [49.823351,40.428232], [49.823377,40.428776], [49.823618,40.428837], [49.823859,40.429145], [49.824073,40.429433], [49.824233,40.429648]],
	// Deniz Mall's reclaimed quay, paved all round the mall: the OSM coastline, closed ~100 m west of the mall
	[[49.836506, 40.357465], [49.837925, 40.357307], [49.837909, 40.357201], [49.838343, 40.357154], [49.838675, 40.358863],
		[49.837068, 40.359196], [49.836177, 40.359196], [49.836177, 40.357465], [49.836506, 40.357465]],
]
const r6 = c => [+c[0].toFixed(6), +c[1].toFixed(6)]
// a closed ring round a line, `h` m each side (mitred at the joins, the mitre capped at 2h)
const BKX = Math.cos(40.37 * Math.PI / 180) * 111320, BKY = 110540
function buffer(p, h) {
	const P = p.map(([x, y]) => [x * BKX, y * BKY]), L = [], R = []
	for (let i = 0; i < P.length; i++) {
		const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)], d = [b[0] - a[0], b[1] - a[1]], l = Math.hypot(...d) || 1
		let n = [-d[1] / l, d[0] / l], k = 1
		if (i > 0 && i < P.length - 1) {
			const u = [P[i][0] - a[0], P[i][1] - a[1]], lu = Math.hypot(...u) || 1, nu = [-u[1] / lu, u[0] / lu]
			k = Math.min(2, 1 / Math.max(0.5, n[0] * nu[0] + n[1] * nu[1]))
		}
		L.push([P[i][0] + n[0] * h * k, P[i][1] + n[1] * h * k]); R.push([P[i][0] - n[0] * h * k, P[i][1] - n[1] * h * k])
	}
	const ring = [...L, ...R.reverse()].map(([x, y]) => r6([x / BKX, y / BKY]))
	return [...ring, ring[0]]
}
const roads = [], minor = [], paths = [], plazas = [], crossings = [], signals = [], tunnels = []
for (const line of fs.readFileSync(inp, 'utf8').split('\n')) {
	const s = line.replace(/^\x1e/, '').trim()
	if (!s) continue
	const f = JSON.parse(s), t = f.properties, g = f.geometry
	if (g.type === 'Point') {
		if (t.highway === 'crossing' && t.crossing !== 'no' && t.crossing !== 'unmarked') crossings.push(r6(g.coordinates))
		else if (t.highway === 'traffic_signals') signals.push(r6(g.coordinates))
		continue
	}
	if (t.tunnel && t.tunnel !== 'no') {
		if (t.highway in RANK && g.type === 'LineString' && g.coordinates.length > 1) {
			// with the carriageway's rank, lanes and direction: portals are drawn to its width
			const c = { p: g.coordinates.map(r6), k: RANK[t.highway] }, lanes = parseInt(t.lanes)
			if (lanes > 0 && lanes < 12) c.l = lanes
			if (t.oneway === 'yes' || t.oneway === '1' || /motorway|_link/.test(t.highway) && t.oneway !== 'no') c.o = 1
			if (/^tertiary/.test(t.highway)) c.t = 1
			tunnels.push(c)
		}
		continue
	}
	if (t.indoor === 'yes' || t.level?.startsWith('-')) continue
	if ((g.type === 'Polygon' || g.type === 'MultiPolygon') && (t.highway === 'pedestrian' || t.area === 'yes')) {
		const polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates
		for (const p of polys) plazas.push({ r: p[0].map(r6), i: p.slice(1).map(h => h.map(r6)) })
		continue
	}
	const lines = g.type === 'LineString' ? [g.coordinates] : g.type === 'Polygon' ? [g.coordinates[0]] : g.type === 'MultiLineString' ? g.coordinates : []
	for (const c of lines) {
		if (c.length < 2) continue
		const p = c.map(r6), hw = t.highway
		if (hw in RANK) {
			const r = { k: RANK[hw], p }
			const lanes = parseInt(t.lanes)
			if (lanes > 0 && lanes < 12) r.l = lanes
			if (t.oneway === 'yes' || t.oneway === '1' || t.junction === 'roundabout' || /motorway|_link/.test(hw) && t.oneway !== 'no') r.o = 1
			if (t.bridge && t.bridge !== 'no') r.b = Math.min(Math.max(parseInt(t.layer) || 1, 1), 3) // bridge: its layer (deck height)
			if (/^tertiary/.test(hw)) r.t = 1 // untagged two-way: 2 lanes (secondary: 4)
			const pk = parkedSides(t)
			if (pk != null) r.pk = pk // sides with parked cars (0-2); untagged: by rank
			if (hw === 'living_street') r.n = 1 // courtyard streets: no markings, no kerbs
			if (hw === 'motorway' || hw === 'motorway_link') r.m = 1 // no sidewalks
			roads.push(r)
		} else if (MINOR.has(hw)) {
			if (t.service === 'parking_aisle' || t.access === 'private' && t.service === 'driveway') continue
			minor.push({ p })
		} else if (PATH.has(hw)) {
			if (t.footway === 'sidewalk' || t.footway === 'crossing') continue // sidewalks are drawn along roads; crossings as zebras
			paths.push({ p, ...(hw === 'steps' ? { s: 1 } : {}), ...(t.bridge && t.bridge !== 'no' ? { b: 1 } : {}) })
			// the centre's named pedestrian streets (Nizami/Torgovaya, Khagani, Gogol, Rasul Rza, ...) are paved
			// wall to wall: OSM maps them as lines; paved to their tagged width, else ~14 m (Nizami) or ~10 m
			if (hw === 'pedestrian' && t.name && p.every(([x, y]) => x > 49.82 && x < 49.87 && y > 40.36 && y < 40.385))
				plazas.push({ r: buffer(p, (parseFloat(t.width) || (/Nizami/.test(t.name) ? 14 : 10)) / 2), i: [] })
		}
	}
}
for (const r of MANUAL_PLAZAS) plazas.push({ r, i: [] })
// the Bayil seafront promenade: a 13 m band of paving along the bay from Dəniz Mall to the Flag Square
// marina, 0.5-13.5 m in from the water, pinkish-beige slabs (Esri / Google imagery)
for (const run of coastRuns(49.836, 49.8425, 40.3445, 40.3592, 7, 2)) plazas.push({ r: buffer(run, 6.5), i: [], c: 1 }) // c: warm sandstone paving
const cnt = [0, 0, 0, 0]; roads.forEach(r => cnt[r.k]++)
fs.writeFileSync(out, JSON.stringify({ source: 'OpenStreetMap contributors (ODbL)', roads, minor, paths, plazas, crossings, signals, tunnels }))
console.log('roads', roads.length, cnt, 'minor', minor.length, 'paths', paths.length, 'plazas', plazas.length, 'crossings', crossings.length, 'signals', signals.length, 'tunnels', tunnels.length, 'bytes', fs.statSync(out).size)
