// build_monuments.mjs — statues, busts and memorials -> data/monuments.json, for src/monuments.mjs.
//
//   osmium tags-filter raw/city.osm.pbf n/historic=memorial,monument n/tourism=artwork n/man_made=obelisk \
//     -o raw/monuments.osm.pbf --overwrite
//   osmium export raw/monuments.osm.pbf -f geojson -a type,id -o raw/monuments.geojson --overwrite
//   node scripts/build_monuments.mjs raw/monuments.geojson data/roads.json scripts/monument_specs.json data/monuments.json
//
// OSM gives a point and a name; scripts/monument_specs.json, keyed by OSM node id, gives what the real
// monument is (pose, figure and pedestal heights, materials, facing), researched from Wikipedia,
// Commons photos and news reports. Without a spec, the kind comes from the tags and the name, the
// sizes are typical ones, and the figure faces the nearest street. Plaques, untyped artworks (murals,
// mislabelled businesses) and mapped outlines (Flag Square, the Eternal Flame) are left out.

import fs from 'node:fs'

const [geoPath, roadsPath, specPath, outPath] = process.argv.slice(2)
const feats = JSON.parse(fs.readFileSync(geoPath, 'utf8')).features
const roads = JSON.parse(fs.readFileSync(roadsPath, 'utf8'))
const specs = JSON.parse(fs.readFileSync(specPath, 'utf8'))
const KX = Math.cos(40.375 * Math.PI / 180) * 111320, KY = 110540
const r6 = v => +v.toFixed(6)

// kind from the tags and the Azerbaijani name: heykəl = statue, büst = bust, abidə = monument
function kindOf(p) {
	const m = p.memorial || p.artwork_type || '', n = (p.name || '').toLowerCase()
	if (m === 'plaque') return null
	if (m === 'bust' || /büst/.test(n)) return 'bust'
	if (m === 'stone' || m === 'stele' || m === 'obelisk' || p.man_made === 'obelisk') return 'stele'
	if (m === 'statue' || /heykəl/.test(n)) return 'standing'
	if (m === 'sculpture' || m === 'installation') return 'sculpture'
	if (m === 'war_memorial' || /şəhid|1941|abidə|memorial|kompleks/.test(n)) return 'stele'
	if (p.historic) return 'standing'
	return null
}

// segments of the streets (and, as a fallback, footpaths) in a 50 m grid, for "faces the nearest street"
const grid = (lines, cell = 50) => {
	const g = new Map()
	for (const l of lines) for (let i = 1; i < l.p.length; i++) {
		const a = [(l.p[i - 1][0] - 49.85) * KX, -(l.p[i - 1][1] - 40.375) * KY], b = [(l.p[i][0] - 49.85) * KX, -(l.p[i][1] - 40.375) * KY]
		const k = `${Math.floor((a[0] + b[0]) / 2 / cell)},${Math.floor((a[1] + b[1]) / 2 / cell)}`
		if (!g.has(k)) g.set(k, [])
		g.get(k).push([a, b])
	}
	return { g, cell }
}
const streets = grid([...roads.roads, ...roads.minor]), paths = grid(roads.paths)
function nearest({ g, cell }, x, z, reach) {
	let best = null, bd = reach
	const cx = Math.floor(x / cell), cz = Math.floor(z / cell), n = Math.ceil(reach / cell) + 1
	for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) for (const [a, b] of g.get(`${cx + i},${cz + j}`) || []) {
		const dx = b[0] - a[0], dz = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1)))
		const px = a[0] + dx * t, pz = a[1] + dz * t, d = Math.hypot(px - x, pz - z)
		if (d < bd && d > 1.5) { bd = d; best = [px, pz] }
	}
	return best
}
// compass bearing (deg, clockwise from north) from the monument to the nearest street, else footpath
function facing(lon, lat) {
	const x = (lon - 49.85) * KX, z = -(lat - 40.375) * KY
	const p = nearest(streets, x, z, 60) || nearest(paths, x, z, 30)
	if (!p) return 180
	return Math.round(((Math.atan2(p[0] - x, -(p[1] - z)) * 180 / Math.PI) + 360) % 360)
}

const out = [], seen = new Set()
for (const f of feats) {
	if (f.geometry.type !== 'Point') continue
	const p = f.properties, id = 'n' + p['@id'], s = specs[id]
	if (s && s.skip) continue
	const k = s?.kind || kindOf(p)
	if (!k) continue
	const [lon, lat] = s?.at || f.geometry.coordinates
	const key = lon.toFixed(5) + ',' + lat.toFixed(5)
	if (seen.has(key)) continue // the same monument mapped twice
	seen.add(key)
	// facing: a bearing, or toward (faceTo) / away from (faceFrom) a named place, else the nearest street
	const toward = ([lo, la], sign) => Math.round(((Math.atan2(sign * (lo - lon) * KX, sign * (la - lat) * KY) * 180 / Math.PI) + 360) % 360)
	const fc = s?.facing ?? (s?.faceTo ? toward(s.faceTo, 1) : s?.faceFrom ? toward(s.faceFrom, -1) : facing(lon, lat))
	const m = { id, name: p['name:en'] || p.name || '', k, at: [r6(lon), r6(lat)], f: fc }
	if (p.height && !s) m.th = +p.height || undefined
	if (s) for (const [key_, v] of Object.entries(s)) if (!['kind', 'facing', 'faceTo', 'faceFrom', 'at', 'note', 'src'].includes(key_)) m[key_] = v
	out.push(m)
}
// monuments OSM does not map as points (specs with an `at` and no OSM node)
for (const [id, s] of Object.entries(specs)) if (s.at && !id.startsWith('n')) out.push({ id, name: s.name || id, k: s.kind, at: s.at, f: s.facing ?? facing(...s.at), ...Object.fromEntries(Object.entries(s).filter(([k]) => !['kind', 'facing', 'at', 'note', 'src', 'name'].includes(k))) })

fs.writeFileSync(outPath, JSON.stringify({ source: 'OpenStreetMap contributors (ODbL); forms and sizes researched from photos and published descriptions', monuments: out }))
const by = {}
for (const m of out) by[m.k] = (by[m.k] || 0) + 1
console.log('monuments', out.length, by, 'with specs', out.filter(m => specs[m.id]).length, 'bytes', fs.statSync(outPath).size)
