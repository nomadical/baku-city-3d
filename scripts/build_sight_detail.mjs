// build_sight_detail.mjs — footprints for the sightseeing stops that get hand-modelled detail,
// added to data/city_detail.json as `sights`.
//
//   osmium getid -r raw/baku.osm.pbf w152190848 w152191003 w152809510 w174900792 w211468839 w273101274 \
//     w299450008 w357033239 w387070885 w249230198 n4432864367 n4452302341 n4618962458 n4827120023 \
//     w153876715 w170047092 w152184311 w25359715 w152190583 w174900796 w179120750 n3745104603 n4417690790 \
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
	// (`exact`: the height is the published one even where OSM's storey count reads higher)
	const b = keep(list).map(x => (extra.h && (x.h < extra.h || extra.exact) ? { ...x, h: extra.h } : x))
	S.push({ id, style, b, ...extra })
}
// classical facades: colour, storey height; `towers` and `domes` placed by the renderer
add('philharmonic', 'classic', inside(outline(feat('way', 152190848))), { col: 0xe2bd62, fh: 7, cupolas: 2, h: 15 })
add('palace-of-happiness', 'gothic', inside(outline(feat('way', 387070885))), { col: 0xbab3a3, fh: 5.6, h: 17 })
add('nizami-museum', 'arcade', under(at(feat('node', 4452302341))), { col: 0xe9d9a4, fh: 6 })
add('history-museum', 'classic', under(at(feat('node', 4618962458))), { col: 0xdccb98, fh: 5.5 })
add('opera', 'classic', under(at(feat('node', 4432864367))), { col: 0xc9a54c, fh: 6, opera: true, front: 155, h: 20 }) // main front on Nizami Street, SSE (towers on imagery)
// State Theatre for Young Spectators across from the Opera, Akhundov National Library and the Rashid
// Behbudov Song Theatre beside them (stone fronts; heights read from photos)
add('youth-theatre', 'classic', inside(outline(feat('way', 179120750))), { col: 0xe2d2ae, fh: 5.5, h: 15, exact: true })
add('akhundov-library', 'classic', under(at(feat('node', 3745104603))), { col: 0xe6dcc4, fh: 6, h: 20, exact: true })
add('behbudov-theatre', 'classic', under(at(feat('node', 4417690790))), { col: 0xd8c39a, fh: 5.5, h: 15 })
// Baku's first telephone exchange (1887, which gave 28 May Street its old name, Telefonnaya): the
// two-storey stone house with domed corner turrets facing Station Square, between the 28 May metro
// pavilion and the Oil Academy; untagged in OSM, located by a point on it
// Nizami cinema (1939; photos): peach stucco with white pilasters and cornices, a stepped square
// tower over the corner entrance on the SSW
add('nizami-cinema', 'classic', under([49.843624, 40.375612]), { col: 0xe9c79c, fh: 5, h: 26, stepTower: 210 })
// Villa Petrolea (Nobel brothers, 1880s; photos): two storeys of pale Absheron limestone with tall
// windows and cornices, in its park on the Black City road
add('villa-petrolea', 'classic', under([49.893809, 40.379959]), { col: 0xc2b18c, fh: 4.6, h: 10 })
// Physiotherapy Institute (G. Ter-Mikelov, 1937; Khatai Avenue 3, Commons photos): constructivist, smooth pale-grey
// render, rows of steel-framed windows, tall glazed stair strips, flat roof behind a thin cornice
add('physiotherapy-institute', 'constructivist', under([49.852311, 40.384157]), { col: 0xd9d8d0, fh: 4, h: 13 })
add('telephone-exchange', 'classic', under([49.848059, 40.379827]), { col: 0xd9c6a0, fh: 5, h: 11, towers: 2, towerW: 3.6, towerH: 2.2, towerCap: 0x5d6b70, front: 160 })
// the Ritz-Carlton (ex-Trump Tower): a pointed-arch slab, 130 m (OSM height), from photos
add('ritz-carlton', 'ogive', under([49.86476, 40.389161]), { col: 0x8c9aa6, fh: 4, h: 130, exact: true, y0: 35, front: 200 })
// Baku Sea Terminal (Dəniz Vağzalı): the cream hall under its deep roof slab and piers (from photos)
add('sea-terminal', 'modern', inside(outline(feat('way', 25402557))), { col: 0xe6dfcf, fh: 4.5, h: 10, exact: true, terminal: true, front: 340 })
add('house-of-government', 'stalinist', inside(outline(feat('way', 152809510))), { col: 0xdcc7a0, fh: 3.4, front: 150, h: 34 })
add('heydar-aliyev-palace', 'fins', inside(outline(feat('way', 211468839))), { col: 0xeee8dc })
// Ismailiyya (1913, now the Academy of Sciences' Presidium): Venetian Gothic in sandstone, three tall storeys;
// pinnacles along the parapet, stepped gables and spires on the corner bays (Commons photos)
add('ismailiyya', 'venetian', inside(outline(feat('way', 153876715))), { col: 0xd2b47c, fh: 6.6, h: 20 })
// Academy of Sciences main building (M. Huseynov, 1967): four-storey wings round a nine-storey core (archnet),
// square crenellated towers on the core's corners (Commons photos). OSM's outline is an H: the core is the
// crossbar band across both arms, its corners where the crossbar's edges meet the arms' outer edges
{
	const R = outline(feat('way', 170047092))
	const meet = ([a, b], [c, d]) => {
		const r = [b[0] - a[0], b[1] - a[1]], q = [d[0] - c[0], d[1] - c[1]], den = r[0] * q[1] - r[1] * q[0]
		const t = ((c[0] - a[0]) * q[1] - (c[1] - a[1]) * q[0]) / den
		return [r6(a[0] + r[0] * t), r6(a[1] + r[1] * t)]
	}
	const left = [R[0], R[1]], right = [R[7], R[6]], front_ = [R[10], R[9]], back = [R[3], R[4]]
	const core = [meet(front_, left), meet(front_, right), meet(back, right), meet(back, left)]
	add('academy', 'academy', inside(R), { col: 0xd6bd8c, fh: 4.4, h: 18, core: [...core, core[0]], coreH: 36, towerH: 9, exact: true })
}
// Puppet Theatre, Museum Center and the Mugham Center: 3D Warehouse models (data/warehouse.json)
// Museum Centre (1980s, the former Lenin Museum): slim white piers in front of dark glass
// Four Seasons (2012): Beaux-Arts sandstone, a verdigris mansard with domed corner pavilions (Commons photos)
add('four-seasons', 'classic', inside(outline(feat('way', 152190583))), { col: 0xd9c49b, fh: 4, h: 30, mansard: true })
// National Drama Theatre (1960): a stone box fronted by a colonnade of tall square piers (Commons)
add('drama-theatre', 'fins', inside(outline(feat('way', 174900796))), { col: 0xe3d8bf, h: 22 })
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
