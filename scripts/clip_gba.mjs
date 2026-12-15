// Clip the GlobalBuildingAtlas tile that holds Baku to the city and join its heights into raw/gba_baku.json,
// which scripts/build_detail.mjs reads. GBA (Zhu et al. 2025, doi:10.5194/essd-17-6647-2025) is CC BY-NC 4.0
// (heights, LoD1) and ODbL (OSM/Microsoft footprints). Download the 5° tile e045_n45_e050_n40 (~2 GB) into a
// folder first, from the official Hugging Face releases (not the viewer's WFS, which is not for bulk use):
//   B=https://huggingface.co/datasets/zhu-xlab
//   curl -L -o lod1.json    $B/GBA.LoD1/resolve/main/LoD1/europe/e045_n45_e050_n40.json
//   curl -L -o poly.geojson $B/GBA.LoD1/resolve/main/Polygon/europe/e045_n45_e050_n40.geojson
//   curl -L -o odbl.geojson $B/GBA.ODbLPolygon/resolve/main/europe/e045_n45_e050_n40.geojson
// then: node --max-old-space-size=8192 scripts/clip_gba.mjs <that folder> raw/gba_baku.json
// The tile ends at 50°E: the last ~2 km of the city's east edge (to 50.02°E) have no GBA footprints.
import fs from 'fs'; import readline from 'readline'
const [,, dir, out] = process.argv
const BB = [49.755, 40.29, 50.025, 40.465] // south to 40.29: the strip to Bibiheybat
const R = 6378137, toLon = x => x / R * 180 / Math.PI, toLat = y => (2 * Math.atan(Math.exp(y / R)) - Math.PI / 2) * 180 / Math.PI
const H = JSON.parse(fs.readFileSync(dir + '/lod1.json', 'utf8'))
const res = []
for (const f of ['odbl.geojson', 'poly.geojson']) {
	const rl = readline.createInterface({ input: fs.createReadStream(dir + '/' + f), crlfDelay: Infinity })
	for await (let line of rl) {
		if (!line.startsWith('{ "type": "Feature"')) continue
		const m = line.match(/"coordinates": \[ \[ \[ ([\d.-]+), ([\d.-]+)/); if (!m) continue
		const lon = toLon(+m[1]), lat = toLat(+m[2])
		if (lon < BB[0] || lon > BB[2] || lat < BB[1] || lat > BB[3]) continue
		if (line.endsWith(',')) line = line.slice(0, -1)
		const ft = JSON.parse(line), p = ft.properties, g = ft.geometry
		const rings = (g.type === 'Polygon' ? g.coordinates : g.coordinates[0]).map(r => r.map(([x, y]) => [+toLon(x).toFixed(6), +toLat(y).toFixed(6)]))
		const h = H[p.source + p.id + p.region]
		res.push({ s: p.source, id: p.id, h: h?.height ?? null, v: h?.var ?? null, r: rings })
	}
}
fs.writeFileSync(out, JSON.stringify(res))
const by = {}; res.forEach(b => by[b.s] = (by[b.s] || 0) + 1)
console.log(res.length, by, 'no height', res.filter(b => b.h == null).length)
