// One-off patch of data/buildings.json with scripts/build_detail.mjs's newer fallback, without a rebuild (later
// hand-made steps such as drop_temporary.mjs, merge_south.mjs and the oil tanks live in that file): untagged
// OSM buildings GBA does not know by id, still at their footprint-size guess, get the area-weighted GBA height of
// the footprints inside them (scripts/lib/gbaMatch.mjs).
//   node --max-old-space-size=8192 scripts/gba_spatial_heights.mjs raw/osm_detail.json raw/osm_detail_south.json -- raw/gba_baku.json raw/gba_e050/clip.json
import fs from 'node:fs'
import { gbaSpatial } from './lib/gbaMatch.mjs'
const args = process.argv.slice(2), cut = args.indexOf('--'), osmFiles = args.slice(0, cut), gbaFiles = args.slice(cut + 1)
const gba = gbaFiles.flatMap(f => JSON.parse(fs.readFileSync(f, 'utf8')))
const byId = new Set(gba.filter(g => g.s === 'osm' && g.h >= 1).map(g => String(g.id)))
const under = gbaSpatial(gba)
const num = v => { const m = String(v ?? '').replace(',', '.').match(/[\d.]+/); return m ? parseFloat(m[0]) : NaN }
const r6 = v => +v.toFixed(6), ring = g => g.map(p => [r6(p.lon), r6(p.lat)])
const key = r => r.slice(0, -1).map(p => p.join(',')).sort().join(';')
// the outlines whose height build_detail.mjs guessed from their size
const guessed = new Set()
for (const f of osmFiles) for (const e of JSON.parse(fs.readFileSync(f, 'utf8')).elements) {
	const t = e.tags || {}
	if (t.building !== 'yes' || !isNaN(num(t.height)) || !isNaN(num(t['building:levels'])) || byId.has(String(e.id))) continue
	if (e.type === 'way' && e.geometry) guessed.add(key(ring(e.geometry)))
	else if (e.type === 'relation') for (const m of e.members) if (m.role === 'outer' && m.geometry) guessed.add(key(ring(m.geometry)))
}
const B = JSON.parse(fs.readFileSync('data/buildings.json', 'utf8'))
let n = 0, up = 0, down = 0
for (const b of B.buildings) {
	if (b.mh || !guessed.has(key(b.r))) continue
	const h = under(b.r)
	if (!(h >= 1)) continue
	const nh = +Math.max(2.5, Math.min(h, 260)).toFixed(1)
	if (Math.abs(nh - b.h) < 0.05) continue
	nh > b.h ? up++ : down++; b.h = nh; n++
}
fs.writeFileSync('data/buildings.json', JSON.stringify(B))
console.log(guessed.size, 'guessed outlines;', n, 'given the GBA height of the footprints inside (', up, 'taller,', down, 'lower )')
