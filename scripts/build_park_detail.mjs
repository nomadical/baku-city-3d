// build_park_detail.mjs — what OSM maps in and around the parks -> data/park_detail.json, for src/parkDetail.mjs:
// street lamps, benches, bins, drinking fountains, playgrounds, sports pitches (with their sport), outdoor
// gyms, hedges, and the parks' outlines (leisure=park / garden). Benches and lamps along park paths
// are added procedurally where OSM has none.
//
//   osmium tags-filter raw/city.osm.pbf nwr/amenity=bench,waste_basket,drinking_water n/highway=street_lamp \
//     nwr/leisure=playground,pitch,fitness_station,park,garden w/barrier=hedge -o raw/park_detail.osm.pbf --overwrite
//   osmium export raw/park_detail.osm.pbf -f geojson -a type,id -o raw/park_detail.geojson --overwrite
//   node scripts/build_park_detail.mjs raw/park_detail.geojson data/park_detail.json

import fs from 'node:fs'

const [inp, out] = process.argv.slice(2)
const r6 = v => +v.toFixed(6)
const pt = c => c.map(r6)
const ring = c => c.map(pt)
const doc = { source: 'OpenStreetMap contributors (ODbL)', lamps: [], benches: [], bins: [], water: [], play: [], playPts: [], pitches: [], gyms: [], gymPts: [], hedges: [], parks: [] }
const polys = g => g.type === 'Polygon' ? [g.coordinates[0]] : g.type === 'MultiPolygon' ? g.coordinates.map(p => p[0]) : []
for (const f of JSON.parse(fs.readFileSync(inp, 'utf8')).features) {
	const t = f.properties, g = f.geometry
	if (g.type === 'Point') {
		const p = pt(g.coordinates)
		if (t.highway === 'street_lamp') doc.lamps.push(p)
		else if (t.amenity === 'bench') doc.benches.push(t.direction && !isNaN(+t.direction) ? [...p, +t.direction] : p)
		else if (t.amenity === 'waste_basket') doc.bins.push(p)
		else if (t.amenity === 'drinking_water') doc.water.push(p)
		else if (t.leisure === 'playground') doc.playPts.push(p)
		else if (t.leisure === 'fitness_station') doc.gymPts.push(p)
		continue
	}
	if (t.barrier === 'hedge' && g.type === 'LineString') { doc.hedges.push(ring(g.coordinates)); continue }
	for (const r of polys(g)) {
		if (t.barrier === 'hedge') doc.hedges.push(ring(r))
		else if (t.leisure === 'park' || t.leisure === 'garden') doc.parks.push(ring(r))
		else if (t.leisure === 'playground') doc.play.push(ring(r))
		else if (t.leisure === 'fitness_station') doc.gyms.push(ring(r))
		else if (t.leisure === 'pitch') doc.pitches.push({ r: ring(r), s: (t.sport || '').split(';')[0], ...(t.surface ? { f: t.surface } : {}) })
	}
}
fs.writeFileSync(out, JSON.stringify(doc))
console.log(Object.entries(doc).filter(([k]) => k !== 'source').map(([k, v]) => k + ' ' + v.length).join(', '), 'bytes', fs.statSync(out).size)
