// Appends the south strip's buildings and greenery (scripts/south_strip.mjs, then build_detail.mjs and
// drop_temporary.mjs on its own files) to data/buildings.json and data/green.json, skipping any outline the
// first extract already holds (Overpass returned the ways crossing its edge too).
//   node scripts/merge_south.mjs <south buildings.json> <south green.json>
import fs from 'node:fs'
const [sb, sg] = process.argv.slice(2)
const key = r => r.slice(0, -1).map(p => p.join(',')).sort().join(';')
const B = JSON.parse(fs.readFileSync('data/buildings.json', 'utf8')), G = JSON.parse(fs.readFileSync('data/green.json', 'utf8'))
const hb = new Set(B.buildings.map(b => key(b.r))), hg = new Set(G.parks.map(p => key(p.r)))
const nb = JSON.parse(fs.readFileSync(sb, 'utf8')).buildings.filter(b => !hb.has(key(b.r)))
const s = JSON.parse(fs.readFileSync(sg, 'utf8')), ng = s.parks.filter(p => !hg.has(key(p.r)))
B.buildings.push(...nb); G.parks.push(...ng); G.trees.push(...s.trees)
fs.writeFileSync('data/buildings.json', JSON.stringify(B)); fs.writeFileSync('data/green.json', JSON.stringify(G))
console.log('south strip merged:', nb.length, 'buildings,', ng.length, 'green areas,', s.trees.length, 'trees')
