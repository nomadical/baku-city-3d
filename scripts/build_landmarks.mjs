// build_landmarks.mjs — the few OSM objects that get hand-made models -> data/landmarks.json
//
//   osmium getid -r raw/baku.osm.pbf w249204041 w1375055417 r19380164 n2632141262 n3745028382 w901738189 \
//     -o raw/landmarks.osm.pbf --overwrite
//   osmium export raw/landmarks.osm.pbf -f geojson -a type,id -o raw/landmarks.geojson --overwrite
//   node scripts/build_landmarks.mjs raw/landmarks.geojson data/landmarks.json
//
// Positions and footprints are OSM (ODbL). Heights not in OSM come from published figures.

import fs from 'node:fs'

const [inPath, outPath] = process.argv.slice(2)
const fc = JSON.parse(fs.readFileSync(inPath, 'utf8'))
const r6 = v => +v.toFixed(6)
const pick = (type, id, geom) => fc.features.find(f => f.properties['@type'] === type && f.properties['@id'] === id && (!geom || f.geometry.type === geom))
const outer = f => f.geometry.coordinates[0][0].map(([x, y]) => [r6(x), r6(y)])
const centroid = ring => {
	const n = ring.length - 1
	return ring.slice(0, n).reduce((a, p) => [a[0] + p[0] / n, a[1] + p[1] / n], [0, 0]).map(r6)
}
const point = f => f.geometry.coordinates.map(r6)

const flag = pick('node', 2632141262)
const tv = pick('way', 1375055417, 'MultiPolygon')
const out = {
	source: 'OpenStreetMap contributors (ODbL); heights not in OSM from published figures',
	// National Flag Square: OSM gives flag 80 x 40 m; the pole is 162 m tall
	flagpole: { at: point(flag), h: 162, flagW: +flag.properties['flag:width'] || 70, flagH: +flag.properties['flag:height'] || 35 },
	// Baku TV Tower: 310 m to the antenna tip, restaurant pod at ~175 m
	tvTower: { at: centroid(outer(tv)), h: +tv.properties.height || 310 },
	// Baku Eye: 60 m wheel on the Boulevard
	bakuEye: { at: point(pick('node', 3745028382)), d: 60 },
	// Crystal Hall: faceted LED facade, ~25 m
	crystalHall: { ring: outer(pick('way', 249204041, 'MultiPolygon')), h: 25 },
	// Heydar Aliyev Center: one flowing shell, ~74 m at its highest
	heydarAliyevCenter: { ring: outer(pick('relation', 19380164)), h: 74 },
	// Crescent Hotel (Crescent Development): OSM has only a square outline; the tower is an upright
	// crescent facing the bay. OSM height 166 m.
	crescent: (() => { const f = pick('way', 901738189, 'MultiPolygon'); return { ring: outer(f), at: centroid(outer(f)), h: +f.properties.height || 166 } })(),
}
fs.writeFileSync(outPath, JSON.stringify(out))
console.log('landmarks ->', outPath, fs.statSync(outPath).size, 'bytes')
