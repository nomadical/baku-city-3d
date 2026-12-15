// Oil storage tanks -> data/oil_tanks.json, and the buildings standing on them dropped.
// OSM maps only 45 tanks in the whole city and the satellite footprints (GlobalBuildingAtlas) miss the
// Black City's depots, so the tanks were traced on aerial imagery (scripts/oil_tanks_traced.json):
// 16 tank farms outlined by hand; in each, bright white domes found as distance-transform peaks of the
// white, unsaturated pixels (round: the ring just outside mostly dark), rusted and open-topped ones placed
// by hand. Radii from the imagery; heights follow from them in src/oilTanks.mjs.
// A tank traced as a building (a GBA block, an OSM storage_tank) is dropped from the building sets.
// The refinery's process area and a few big sheds neither set has are traced too (scripts/black_city_traced.json):
// halls and process units join data/buildings.json as industrial blocks (marked bc, so a rerun replaces
// them); its distillation columns and main stack go with the tanks.
//   node scripts/build_oil_tanks.mjs  (after build_detail, drop_temporary and merge_south)
import fs from 'node:fs'
const BC = JSON.parse(fs.readFileSync('scripts/black_city_traced.json', 'utf8'))
const T = [...JSON.parse(fs.readFileSync('scripts/oil_tanks_traced.json', 'utf8')).tanks, ...BC.tanks]
const KX = 84850, KY = 110540
const near = ([x, y]) => T.some(([lon, lat, r]) => Math.hypot((x - lon) * KX, (y - lat) * KY) < r + 2)
// OSM buildings: drop those whose centre is on a tank and that are not much bigger than it
const B = JSON.parse(fs.readFileSync('data/buildings.json', 'utf8'))
const area = r => { let a = 0; for (let i = 1; i < r.length; i++) a += (r[i - 1][0] - r[i][0]) * KX * (r[i - 1][1] + r[i][1]) * KY / 2; return Math.abs(a) }
B.buildings = B.buildings.filter(b => !b.bc)
const b0 = B.buildings.length
const inRing = ([x, y], r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, yi] = r[i], [xj, yj] = r[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c } return c }
const traced = BC.buildings.map(b => b.r)
const onTraced = c => traced.some(r => inRing(c, r))
B.buildings = B.buildings.filter(b => {
	const r = b.r, c = [r.reduce((s, p) => s + p[0], 0) / r.length, r.reduce((s, p) => s + p[1], 0) / r.length]
	return !(near(c) && area(r) < 2500) && !onTraced(c)
})
const b1 = B.buildings.length
for (const t of BC.buildings) B.buildings.push({ h: t.h, k: 3, r: t.r, bc: 1 })
fs.writeFileSync('data/buildings.json', JSON.stringify(B))
// GBA houses: packed [height dm, x0, y0, dx, dy, ...] relative to the centre
const X = JSON.parse(fs.readFileSync('data/buildings_gba.json', 'utf8')), [cx, cy] = X.center, q = X.q
const x0 = X.buildings.length
X.buildings = X.buildings.filter(a => {
	let x = 0, y = 0, sx = 0, sy = 0, n = 0
	for (let i = 1; i < a.length; i += 2) { x += a[i]; y += a[i + 1]; sx += x; sy += y; n++ }
	const c = [cx + sx / n * q, cy + sy / n * q]
	return !near(c) && !onTraced(c)
})
fs.writeFileSync('data/buildings_gba.json', JSON.stringify(X))
fs.writeFileSync('data/oil_tanks.json', JSON.stringify({ source: 'traced on aerial imagery (Esri World Imagery, reference only)', tanks: T, columns: BC.columns }))
console.log('oil tanks', T.length, '· OSM buildings on them dropped', b0 - b1, '· traced halls and units added', BC.buildings.length, '· GBA houses dropped', x0 - X.buildings.length)
