// Appends the south strip's buildings and greenery (scripts/south_strip.mjs, then build_detail.mjs and
// drop_temporary.mjs on its own files) to data/buildings.json and data/green.json, skipping any outline the
// first extract already holds (Overpass returned the ways crossing its edge too).
//   node scripts/merge_south.mjs <south buildings.json> <south green.json> [south GBA houses.json]
// The GBA houses: build_detail.mjs writes every satellite footprint the strip's OSM buildings do not cover,
// city-wide; only those south of the first clip's edge (40.325) are new, the rest are in data/buildings_gba.json.
import fs from 'node:fs'
const [sb, sg, sx] = process.argv.slice(2), GBA_EDGE = 40.325
const key = r => r.slice(0, -1).map(p => p.join(',')).sort().join(';')
const B = JSON.parse(fs.readFileSync('data/buildings.json', 'utf8')), G = JSON.parse(fs.readFileSync('data/green.json', 'utf8'))
const hb = new Set(B.buildings.map(b => key(b.r))), hg = new Set(G.parks.map(p => key(p.r)))
const nb = JSON.parse(fs.readFileSync(sb, 'utf8')).buildings.filter(b => !hb.has(key(b.r)))
const s = JSON.parse(fs.readFileSync(sg, 'utf8')), ng = s.parks.filter(p => !hg.has(key(p.r)))
B.buildings.push(...nb); G.parks.push(...ng); G.trees.push(...s.trees)
fs.writeFileSync('data/buildings.json', JSON.stringify(B)); fs.writeFileSync('data/green.json', JSON.stringify(G))
console.log('south strip merged:', nb.length, 'buildings,', ng.length, 'green areas,', s.trees.length, 'trees')
if (sx) {
	const X = JSON.parse(fs.readFileSync('data/buildings_gba.json', 'utf8')), S = JSON.parse(fs.readFileSync(sx, 'utf8'))
	if (S.center[0] !== X.center[0] || S.center[1] !== X.center[1] || S.q !== X.q) throw new Error('GBA packing differs')
	// [height dm, x0, y0, dx, dy, ...] relative to the centre: the mean vertex's latitude
	const lat = a => { let y = 0, s = 0, n = 0; for (let i = 2; i < a.length; i += 2) { y += a[i]; s += y; n++ } return S.center[1] + s / n * S.q }
	const add = S.buildings.filter(a => lat(a) < GBA_EDGE)
	X.buildings.push(...add)
	fs.writeFileSync('data/buildings_gba.json', JSON.stringify(X))
	console.log('south strip GBA houses merged:', add.length)
}
