// build_landmarks.mjs — the few OSM objects that get hand-made models -> data/landmarks.json
//
//   osmium getid -r raw/baku.osm.pbf w249204041 w1375055417 r19380164 n2632141262 n3745028382 w901738189 w299418016 w357399633 w152193991 w997697649 w153131528 r2864616 w674677959 w687226634 w687226633 \
//     w178464252 w178464250 w1124802925 w178464251 w1124802926 w1124802924 w732972138 w152301644 w399442046 w387570161 w387570160 w1312434909 w1312434907 \
//     w152192792 w152192493 w1376705837 w356483868 w174900792 w299418024 w337131956 \
//     -o raw/landmarks.osm.pbf --overwrite
//   osmium export raw/landmarks.osm.pbf -f geojson -a type,id -o raw/landmarks.geojson --overwrite
//   node scripts/build_landmarks.mjs raw/landmarks.geojson data/landmarks.json
//
// Positions and footprints are OSM (ODbL). Heights not in OSM come from published figures.

import fs from 'node:fs'
import { coastRuns } from './coast.mjs'

const [inPath, outPath] = process.argv.slice(2)
const fc = JSON.parse(fs.readFileSync(inPath, 'utf8'))
const r6 = v => +v.toFixed(6)
const pick = (type, id, geom) => fc.features.find(f => f.properties['@type'] === type && f.properties['@id'] === id && (!geom || f.geometry.type === geom))
const outer = f => f.geometry.coordinates[0][0].map(([x, y]) => [r6(x), r6(y)])
const centroid = ring => {
	const n = ring.length - 1
	return ring.slice(0, n).reduce((a, p) => [a[0] + p[0] / n, a[1] + p[1] / n], [0, 0]).map(r6)
}
// least-squares circle through the outline's vertices near radius R (algebraic Kasa fit, two passes)
function fitDrum(ring, R) {
	const kx = Math.cos(40.37 * Math.PI / 180) * 111320, ky = 110540
	let [cx, cy] = centroid(ring)
	for (let pass = 0; pass < 3; pass++) {
		const pts = ring.slice(0, -1).map(([lon, lat]) => [(lon - cx) * kx, (lat - cy) * ky]).filter(([x, y]) => Math.abs(Math.hypot(x, y) - R) < (pass ? 1.5 : 4))
		if (pts.length < 4) break
		// solve x^2+y^2 + D x + E y + F = 0
		let Sxx = 0, Sxy = 0, Syy = 0, Sx = 0, Sy = 0, Sz = 0, Sxz = 0, Syz = 0, n = pts.length
		for (const [x, y] of pts) { const z = x * x + y * y; Sxx += x * x; Sxy += x * y; Syy += y * y; Sx += x; Sy += y; Sz += z; Sxz += x * z; Syz += y * z }
		const A = [[Sxx, Sxy, Sx], [Sxy, Syy, Sy], [Sx, Sy, n]], B = [-Sxz, -Syz, -Sz]
		const det = m => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0])
		const d0 = det(A), col = (i) => A.map((row, r) => row.map((v, c) => c === i ? B[r] : v))
		const D = det(col(0)) / d0, E = det(col(1)) / d0
		cx += -D / 2 / kx; cy += -E / 2 / ky
		console.log('maiden drum fit pass', pass, 'points', n, 'radius', Math.sqrt(D * D / 4 + E * E / 4 - det(col(2)) / d0).toFixed(2))
	}
	return [r6(cx), r6(cy)]
}
const point = f => f.geometry.coordinates.map(r6)

const flag = pick('node', 2632141262)
const tv = pick('way', 1375055417, 'MultiPolygon')
// the boulevard's sea wall: the coastline the city draws (data/water.json, OSM) from just north of Deniz Mall
// to the Port Baku marina and along White City Boulevard, moved 0.8 m inland (away from the sea polygon)
function boulevardRail() {
	const sea = JSON.parse(fs.readFileSync('data/water.json', 'utf8')).sea
	const inSea = ([x, y]) => { let c = false; for (let i = 0, j = sea.length - 1; i < sea.length; j = i++) { const [xi, yi] = sea[i], [xj, yj] = sea[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c } return c }
	const KX = Math.cos(40.37 * Math.PI / 180) * 111320, KY = 110540
	const line = (x0, x1, y0, y1) => { const run = sea.filter(([x, y]) => x > x0 && x < x1 && y > y0 && y < y1)
	return run.map((p, i) => {
		const a = run[Math.max(0, i - 1)], b = run[Math.min(run.length - 1, i + 1)]
		const dx = (b[0] - a[0]) * KX, dy = (b[1] - a[1]) * KY, l = Math.hypot(dx, dy) || 1
		let n = [-dy / l, dx / l]
		if (inSea([p[0] + n[0] * 3 / KX, p[1] + n[1] * 3 / KY])) n = [-n[0], -n[1]]
		return [r6(p[0] + n[0] * 0.8 / KX), r6(p[1] + n[1] * 0.8 / KY)]
	}) }
	// and White City Boulevard's quay, from the Port Baku marina east to the end of the park (w355301699)
	// and the Bayil seafront: the bay from Dəniz Mall south to the Flag Square marina (coast.mjs splits the
	// run where the shore leaves the box, so it does not cut across the headland)
	return { lines: [line(49.8255, 49.8562, 40.359, 40.374), line(49.8636, 49.8879, 40.369, 40.3762), ...coastRuns(49.836, 49.8425, 40.3445, 40.3592, 0.8, 2)] }
}
const out = {
	source: 'OpenStreetMap contributors (ODbL); heights not in OSM from published figures',
	// National Flag Square: OSM gives flag 80 x 40 m; the pole is 162 m tall
	flagpole: { at: point(flag), h: 162, flagW: +flag.properties['flag:width'] || 70, flagH: +flag.properties['flag:height'] || 35 },
	// Baku TV Tower: 310 m to the antenna tip, restaurant pod at ~175 m
	tvTower: { at: centroid(outer(tv)), h: +tv.properties.height || 310 },
	// the Parachute Tower on the boulevard (1936): OSM node 4720927490, 75 m
	parachuteTower: { at: [49.8440045, 40.3685653], h: 75 },
	// Baku Eye: 60 m wheel on the Boulevard
	bakuEye: { at: point(pick('node', 3745028382)), d: 60 },
	// Crystal Hall: faceted LED facade, ~25 m
	crystalHall: { ring: outer(pick('way', 249204041, 'MultiPolygon')), h: 25 },
	// Heydar Aliyev Center: one flowing shell, ~74 m at its highest
	heydarAliyevCenter: { ring: outer(pick('relation', 19380164)), h: 74 },
	// Crescent Hotel (Crescent Development): OSM has only a square outline; the tower is an upright
	// crescent facing the bay. OSM height 166 m.
	// Maiden Tower: the drum centre fitted to the OSM outline (the buttress vertices are left out),
	// for the model built from nasraddinzade/maiden-tower-simulator. Drum radius 8.25 m.
	maidenTower: (() => { const f = pick('way', 299418016, 'MultiPolygon'); const ring = outer(f); return { ring, at: fitDrum(ring, 8.25) } })(),
	// SOCAR Tower: OSM has a square outline tagged 209 m; the model twists and tapers it (photo)
	socarTower: (() => { const f = pick('way', 357399633, 'MultiPolygon'); return { ring: outer(f), h: +f.properties.height || 209 } })(),
	// Port Baku Towers (Chapman Taylor): OSM maps both wedges ('Port Baku Towers 1' / '2') with storey
	// counts far too low; heights are Wikipedia's roof heights, South 120 m, North 167 m
	portBaku: [[152193991, 120], [997697649, 167]].map(([id, h]) => ({ ring: outer(pick('way', id, 'MultiPolygon')), h })),
	// Port Baku Residences (Broadway Malyan, 2013): OSM's 'Port Baku Towers' apartments outline (15 levels)
	// is the comb of three residential slabs whose prongs run south between the mall's. The slabs rise
	// from the mall podium in terraces towards the back, all to the same height: the developer (PASHA
	// Construction) describes 3 retail floors and 3 towers stepping up to 32 floors, ru.wikipedia gives
	// 32 + 3 floors and a 130 m roof. Skyscraper Center's 135 m for Block A counts the podium floors; its
	// 110 m for B and C is only an estimate from 32 floors.
	// prongs: [south corner a, south corner b, a vertex further up a's side, same for b]; back: the rear edge
	portBakuResidence: (() => {
		const ring = outer(pick('way', 153131528, 'MultiPolygon'))
		return { ring, podium: 16, prongs: [[1, 2, 0, 3], [5, 6, 4, 7], [9, 10, 8, 11]], back: [11, 0], heights: [130, 130, 130] }
	})(),
	// Tofiq Bahramov Republican Stadium: OSM's building multipolygon gives the roof's outer edge and the
	// stands' front (inner ring). The main stand's separate roof (corners: inner west, inner east, outer
	// east, outer west), the clock tower and the north entrance block are traced from Esri aerial imagery.
	bahramovStadium: (() => {
		const f = pick('relation', 2864616)
		const r = ring => ring.map(([x, y]) => [r6(x), r6(y)])
		return {
			ring: r(f.geometry.coordinates[0][0]), inner: r(f.geometry.coordinates[0][1]),
			stand: [[49.851996, 40.396733], [49.85306, 40.396968], [49.853162, 40.396757], [49.8521, 40.396533]],
			tower: [49.85192, 40.396686],
			north: [[49.851679, 40.398436], [49.852242, 40.398494], [49.852283, 40.398253], [49.851719, 40.398191]],
		}
	})(),
	// Ganjlik Mall (Chapman Taylor, 2017): OSM outline, 6 levels; the body is ~22 m (shadow in imagery),
	// the canopy over the top-floor terrace ~31 m. front: the outline's vertices at the ends of the
	// Fatali Khan Khoyski Avenue side
	ganjlikMall: { ring: outer(pick('way', 674677959, 'MultiPolygon')), h: 22, front: [9, 0] },
	// Flame Towers podium (HOK, 2012): OSM's two podium outlines (3 levels and the north wing). The plaza
	// pools, the glass skylight and the atrium roof between the towers are traced from Esri aerial imagery.
	flamePodium: {
		ring: outer(pick('way', 687226634, 'MultiPolygon')), north: outer(pick('way', 687226633, 'MultiPolygon')),
		pools: [
			[[49.826588, 40.360143], [49.826682, 40.360092], [49.826763, 40.35999], [49.826816, 40.359928], [49.826789, 40.359898], [49.826709, 40.359918], [49.826642, 40.35999], [49.826588, 40.360072]],
			[[49.82636, 40.359438], [49.826427, 40.359407], [49.826427, 40.359346], [49.826387, 40.359295], [49.826334, 40.359264], [49.826285, 40.359274], [49.826334, 40.359336], [49.826334, 40.359387]],
		],
		glass: [
			[[49.826159, 40.359601], [49.826307, 40.359612], [49.826334, 40.359509], [49.826266, 40.359438], [49.826146, 40.359448]],
			[[49.826575, 40.359771], [49.826771, 40.359608], [49.826583, 40.359554]],
		],
	},
	// Baku Funicular: top station (Martyrs' Lane) to bottom (Bahram Gur), through the short tunnel under
	// the hill, the two cars passing on the loop halfway. a / b: each car's track, top to bottom; tunnel: its
	// span along them (m from the top). Timings (simulated): Wikipedia's 4 min trip and 10 min headway,
	// hours from funicular.az.
	funicular: (() => {
		const line = id => pick('way', id, 'LineString').geometry.coordinates.map(([x, y]) => [r6(x), r6(y)])
		const join = (...ls) => ls.reduce((a, l) => a.concat(a.length && a.at(-1)[0] === l[0][0] && a.at(-1)[1] === l[0][1] ? l.slice(1) : l), [])
		const head = join(line(178464252), line(178464250), line(1124802925)), tail = line(1124802924)
		const a = join(head, line(178464251), tail), b = join(head, line(1124802926).reverse(), tail)
		const kx = Math.cos(40.36 * Math.PI / 180) * 111320, ky = 110540, len = P => P.slice(1).reduce((s, p, i) => s + Math.hypot((p[0] - P[i][0]) * kx, (p[1] - P[i][1]) * ky), 0)
		const t0 = len(line(178464252)), t1 = t0 + len(line(178464250))
		return { a, b, tunnel: [+t0.toFixed(1), +t1.toFixed(1)] }
	})(),
	// Martyrs' Lane: the main walkway (axis traced from Esri imagery, ends at the Eternal Flame), lined by
	// the graves
	martyrsLane: { walk: [[49.827468, 40.357942], [49.829475, 40.356143]], width: 15 },
	// National Flag Square: OSM's outline of the raised platform (w152301644) is its outer terrace. Traced from
	// Esri aerial imagery (reference only), heights from the shadows (the pole's gives a 31 deg sun): terrace
	// ~4.5 m, upper plaza ~10 m (over the flag museum), its corners traced; the pole's octagonal base ~48 m across;
	// glass pavilions on the east terrace; the ramp from the north-west road up to the plaza
	flagSquare: {
		ring: outer(pick('way', 152301644, 'MultiPolygon')), terrace: 4.5, plaza: 10, corner: 22, octagon: 24,
		plazaRing: [[49.843881, 40.345148], [49.845597, 40.345489], [49.846256, 40.343605], [49.844846, 40.343214]],
		pavilions: [[49.845785, 40.34521], [49.846374, 40.344222], [49.845516, 40.343358]],
		ramp: [[49.843559, 40.345118], [49.844369, 40.344839]], rampW: 10,
	},
	// Deniz Mall (Chapman Taylor, 2020): OSM's outline is the eight-point star of the shell roofs. Heights
	// measured from the architect's front-on photo against the outline's span: podium ~14 m, shell valleys
	// ~30 m, wing tips ~48 m, the central 'flame' ~70 m (published: up to 70 m)
	denizMall: { ring: outer(pick('way', 732972138, 'MultiPolygon')), podium: 14, valley: 30, tip: 48, h: 70 },
	// Baku Convention Center: roof edge and crown from photos (it stands about level with the 7th floor of
	// the blocks behind it, the crown a few metres higher)
	// Heydar Mosque: minarets 95 m (Wikipedia); hall ~14 m, a short drum and a near-hemispherical dome, scaled
	// to the minarets on the photo (Wikipedia's 55 and 35 m dome heights must count the podium below the
	// square: on the photo the main dome's top is well under half the minarets'); the portal faces the
	// square, between the two fountains
	heydarMosque: { ring: outer(pick('way', 387570161, 'MultiPolygon')), dome: outer(pick('way', 387570160, 'MultiPolygon')),
		dome2: outer(pick('way', 1312434909, 'MultiPolygon')), dome3: outer(pick('way', 1312434907, 'MultiPolygon')),
		hallH: 14, drum: 24, h: 42, drum2: 18, h2: 29, minaret: 95, minaretOffset: 17.5, portal: 24, front: [49.8245, 40.42888] },
	conventionCenter: { ring: outer(pick('way', 399442046, 'MultiPolygon')), edge: 19, h: 26 },
	// Hilton Baku: 25 floors (press releases); podium, slab and crown band from the photos against the floor
	// count; the drum's radius from the aerial imagery
	hilton: { ring: outer(pick('way', 152192792, 'MultiPolygon')), podium: 12, h: 84, crown: 90, drum: 92, drumR: 10 },
	// Park Bulvar: 4 floors above ground (Wikipedia); eave and vault crown from the photos; the central block
	// is OSM's building:part (w1376705837); the two glass bubbles placed and sized on the aerial imagery
	parkBulvar: { ring: outer(pick('way', 152192493, 'MultiPolygon')), block: outer(pick('way', 1376705837, 'MultiPolygon')), eave: 9, h: 22, blockH: 21,
		bubbles: [[49.8505, 40.370971, 14], [49.84916, 40.370539, 6.5]] },
	// Little Venice: OSM's water outline; the planted islands [lon, lat, width, length] (along the canals) and
	// the two footbridges traced on Esri aerial imagery (reference only)
	littleVenice: { ring: outer(pick('way', 356483868, 'MultiPolygon')),
		beds: [[49.836134, 40.361691, 6.8, 17.1], [49.836086, 40.361454, 5.7, 8], [49.836051, 40.361238, 8, 18.2], [49.836013, 40.361053, 6.8, 10.2],
			[49.835978, 40.360898, 6.8, 12.5], [49.835938, 40.360713, 8, 15.9], [49.835898, 40.360549, 6.8, 13.7], [49.835643, 40.36061, 17.1, 23.9]],
		bridges: [[[49.835951, 40.361541], [49.83626, 40.361541]], [[49.835764, 40.360812], [49.836112, 40.360804]]] },
	boulevardRail: boulevardRail(),
	// the old railway station (1880, the Tiflis building) on 28 May square: a downloaded model (Karpulya, Sketchfab,
	// CC BY 4.0) set on the row of OSM outlines it replaces; its long axis runs at 38 degrees, the front faces the square
	oldStation: { ring: [[49.849939, 40.379985], [49.8506, 40.380634], [49.850902, 40.380452], [49.850241, 40.379804], [49.849939, 40.379985]],
		at: [49.85042, 40.380219], bearing: 128, scale: 0.9, pivot: [26.31, -42.02], front: [1, 1] },
	// National Gymnastics Arena: OSM's outline; wall and dome heights from the Commons photos (5 levels in OSM)
	gymnasticsArena: { ring: outer(pick('way', 337131956, 'MultiPolygon')), h: 22, rise: 7 },
	// Təzəpir Mosque: OSM's outline is the domed hall; the portal and minarets face the courtyard (its fountain,
	// on the aerial imagery); heights scaled on the Commons photos (minarets about twice the dome's top)
	tazaPir: { ring: outer(pick('way', 174900792, 'MultiPolygon')), hallH: 12, domeR: 9.5, drum: 17, h: 28, minaret: 46, portal: 16,
		front: [49.829069, 40.372111] },
	// Juma Mosque (Old City): OSM's hall; its portal stands in the courtyard wall in front, the 15th-century
	// minaret (about 22 m) off the hall's north-east corner (photos; placed on the aerial imagery)
	jumaMosque: { ring: outer(pick('way', 299418024, 'MultiPolygon')), hallH: 9, domeR: 3.3, portal: 8, front: [49.835517, 40.365187],
		minaretAt: [49.835817, 40.365496], minaret: 22 },
	// Bibi-Heybat Mosque: OSM has only a point (n2947442051); hall, domes and minarets traced on the Esri aerial
	// imagery (reference only), heights scaled on the Commons photos
	bibiHeybat: { ring: [[49.820198, 40.308951], [49.820461, 40.308914], [49.820345, 40.30843], [49.820082, 40.308467], [49.820198, 40.308951]],
		hallH: 13, portal: 18, front: [49.820666, 40.308635],
		domes: [[49.820275, 40.308816, 6, 26], [49.820243, 40.308684, 7, 28], [49.820214, 40.308563, 5, 23]],
		minarets: [[49.820486, 40.308928, 45], [49.820362, 40.308411, 36]] },
	crescent: (() => { const f = pick('way', 901738189, 'MultiPolygon'); return { ring: outer(f), at: centroid(outer(f)), h: +f.properties.height || 166 } })(),
}
fs.writeFileSync(outPath, JSON.stringify(out))
console.log('landmarks ->', outPath, fs.statSync(outPath).size, 'bytes')
