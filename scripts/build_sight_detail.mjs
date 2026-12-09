// build_sight_detail.mjs — footprints for the sightseeing stops that get hand-modelled detail,
// added to data/city_detail.json as `sights`.
//
//   osmium getid -r raw/baku.osm.pbf w152190848 w152191003 w152809510 w174900792 w211468839 w273101274 \
//     w299450008 w357033239 w387070885 w249230198 n4432864367 n4452302341 n4618962458 n4827120023 \
//     -o raw/sights.osm.pbf --overwrite
//   osmium export raw/sights.osm.pbf -f geojson -a type,id -o raw/sights.geojson --overwrite
//   node scripts/build_sight_detail.mjs raw/sights.geojson data/buildings.json data/city_detail.json
//
// Each stop names the OSM object that locates it. Buildings come from data/buildings.json: the ones
// the object's outline contains, or the one under its point. Styles and extra parts are rendered
// by src/sightDetail.mjs. Outlines are OSM (ODbL).

import fs from 'node:fs'

const [geoPath, bldPath, outPath] = process.argv.slice(2)
const fc = JSON.parse(fs.readFileSync(geoPath, 'utf8'))
const buildings = JSON.parse(fs.readFileSync(bldPath, 'utf8')).buildings
const doc = JSON.parse(fs.readFileSync(outPath, 'utf8'))

const r6 = v => +v.toFixed(6)
function pointInRing([x, y], ring) {
	let inside = false
	for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
		const [xi, yi] = ring[i], [xj, yj] = ring[j]
		if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
	}
	return inside
}
const centroid = r => { const n = r.length - 1; return r.slice(0, n).reduce((a, p) => [a[0] + p[0] / n, a[1] + p[1] / n], [0, 0]) }
const feat = (type, id) => {
	const fs_ = fc.features.filter(f => f.properties['@type'] === type && f.properties['@id'] === id)
	return fs_.find(f => f.geometry.type !== 'LineString') || fs_[0]
}
const outline = f => (f.geometry.type === 'MultiPolygon' ? f.geometry.coordinates[0][0] : f.geometry.coordinates[0])
const at = f => f.geometry.coordinates.map(r6)
const KX = Math.cos(40.37 * Math.PI / 180) * 111320, KY = 110540
const dist = (a, b) => Math.hypot((a[0] - b[0]) * KX, (a[1] - b[1]) * KY)

// buildings whose centroid is inside an outline / the building under a point / near a point
// (a U-shaped or courtyard building's centroid can fall outside its own outline: shared vertices count too)
const vkey = p => p[0].toFixed(6) + ',' + p[1].toFixed(6)
const inside = ring => {
	const V = new Set(ring.map(vkey))
	return buildings.filter(b => pointInRing(centroid(b.r), ring) || b.r.filter(p => V.has(vkey(p))).length >= 3)
}
const under = p => buildings.filter(b => pointInRing(p, b.r)).sort((a, b) => b.h - a.h).slice(0, 1)
const near = (p, m, maxH) => buildings.filter(b => dist(centroid(b.r), p) < m && b.h <= maxH)
// the building's key: its first vertex (src/sightDetail.mjs filters these out of the OSM extrusions)
const keep = list => list.map(b => ({ r: b.r, i: b.i, h: b.h, mh: b.mh || 0 }))

const S = []
const add = (id, style, list, extra = {}) => {
	if (!list.length) console.warn('no buildings for', id)
	// `h`: OSM storey counts under-read these tall-storeyed old buildings; a published or photo-read height
	const b = keep(list).map(x => (extra.h && x.h < extra.h ? { ...x, h: extra.h } : x))
	S.push({ id, style, b, ...extra })
}
// classical facades: colour, storey height; `towers` and `domes` placed by the renderer
add('philharmonic', 'classic', inside(outline(feat('way', 152190848))), { col: 0xe2bd62, fh: 7, cupolas: 2, h: 15 })
add('palace-of-happiness', 'gothic', inside(outline(feat('way', 387070885))), { col: 0xc8a466, fh: 5.6, h: 17 })
add('nizami-museum', 'arcade', under(at(feat('node', 4452302341))), { col: 0xe9d9a4, fh: 6 })
add('history-museum', 'classic', under(at(feat('node', 4618962458))), { col: 0xdccb98, fh: 5.5 })
add('opera', 'classic', under(at(feat('node', 4432864367))), { col: 0xc9a54c, fh: 6, towers: 2, front: 120 })
add('house-of-government', 'stalinist', inside(outline(feat('way', 152809510))), { col: 0xdcc7a0, fh: 3.4, front: 150, h: 34 })
add('mugham-center', 'modern', inside(outline(feat('way', 152191003))), { col: 0xf1eee6 })
add('heydar-aliyev-palace', 'fins', inside(outline(feat('way', 211468839))), { col: 0xeee8dc })
// Old City monuments in Absheron limestone
add('shirvanshahs-palace', 'stone', inside(outline(feat('way', 299450008))))
add('caravanserais', 'stone', near([49.8370, 40.3668], 28, 12))
// Martyrs' Lane: OSM maps the Eternal Flame monument as a building; it becomes the domed pavilion
add('eternal-flame', 'pavilion', inside(outline(feat('way', 249230198))))
// Baku Olympic Stadium: the facade ring and its roof, pitch and stands inside
add('olympic-stadium', 'stadium', inside(outline(feat('way', 357033239))), { ring: outline(feat('way', 357033239)).map(p => p.map(r6)) })
// Fountains Square: fountains spread over the open square (not a building)
S.push({ id: 'fountains-square', style: 'fountains', b: [], ring: outline(feat('way', 273101274)).map(p => p.map(r6)) })
// Double Gates (Qoşa Qala Qapısı): two round towers either side of the gate
S.push({ id: 'double-gates', style: 'gate-towers', b: [], at: at(feat('node', 4827120023)) })

for (const s of S) console.log(s.id.padEnd(22), s.style.padEnd(10), s.b.length, 'buildings', s.b.map(b => b.h).join(' '))
doc.sights = S
fs.writeFileSync(outPath, JSON.stringify(doc))
