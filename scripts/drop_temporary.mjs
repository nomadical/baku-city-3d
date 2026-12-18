// drop_temporary.mjs — remove buildings that are not really there from data/buildings.json and
// data/buildings_gba.json: anything whose centroid lies inside one of the CLEAR areas; and correct a few
// heights that came out wrong, or mark glass buildings (HEIGHT).
//
//   node scripts/drop_temporary.mjs data/buildings.json data/buildings_gba.json
//
// It also drops satellite (GBA) footprints that are vehicles, not houses (checked against Esri imagery):
// any lying wholly on the carriageway of a mapped road (data/roads.json, bridges aside), and car-sized
// ones (<= 4.5 m tall, <= 120 m2) in surface car parks. The car parks are OSM's amenity=parking areas:
//   osmium tags-filter raw/city.osm.pbf a/amenity=parking -o raw/parking.osm.pbf --overwrite
//   osmium export raw/parking.osm.pbf -f geojsonseq -o raw/parking.geojsonseq --overwrite
//
// Freedom Square and Neftchilar Avenue in front of the House of Government: OSM (and the satellite
// footprints) carry the Baku City Circuit's temporary F1 pit garages and stands, traced from imagery
// taken during a race. The square is open the rest of the year.
import fs from 'node:fs'
import { orientedBox } from '../src/footprint.mjs'

const CLEAR = [
	{ name: 'Freedom Square (F1 pit lane)', ring: [[49.8511, 40.372949], [49.854549, 40.374121], [49.855554, 40.37238], [49.852106, 40.371208]] },
	// satellite footprints that cut the House of Government and its podium into separate houses
	// (GBA only: the OSM outline there is the building itself)
	// a satellite footprint under the Jafar Jabbarly monument on Station Square (the statue's plinth and
	// flower beds read as a house); GBA only
	// Botanical Garden: a bare earth plot crossed by paths, not a building (Esri imagery)
	{ name: 'Botanical Garden plot', ring: [[49.81595, 40.35650], [49.81633, 40.35650], [49.81633, 40.35690], [49.81595, 40.35690]] },
	{ name: 'Jafar Jabbarly monument', gbaOnly: true, ring: [[49.84772, 40.37918], [49.84814, 40.37918], [49.84814, 40.37947], [49.84772, 40.37947]] },
	{ name: 'House of Government', gbaOnly: true, ring: [[49.851576, 40.373867], [49.853343, 40.374468], [49.853709, 40.373835], [49.851941, 40.373234]] },
]
// National Flag Square: the platform is a model (src/flagSquare.mjs); satellite footprints on and right
// round it are its pavilions and stair towers. GBA only, the outline (data/landmarks.json) grown by 12 %.
{
	const lm = fs.existsSync('data/landmarks.json') ? JSON.parse(fs.readFileSync('data/landmarks.json', 'utf8')) : {}
	const r = lm.flagSquare?.ring
	if (r) {
		const c = r.slice(0, -1).reduce((a, p, _, A) => [a[0] + p[0] / A.length, a[1] + p[1] / A.length], [0, 0])
		CLEAR.push({ name: 'National Flag Square platform', gbaOnly: true, ring: r.map(([x, y]) => [c[0] + (x - c[0]) * 1.12, c[1] + (y - c[1]) * 1.12]) })
	}
}

function pointInRing([x, y], ring) {
	let inside = false
	for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
		const [xi, yi] = ring[i], [xj, yj] = ring[j]
		if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
	}
	return inside
}
const cleared = (c, gba = false) => CLEAR.some(a => (gba || !a.gbaOnly) && pointInRing(c, a.ring))

// heights (h), glass (g), class (k), roof (rc) or wall colour (wc) that come out wrong: OSM buildings without height tags that took a GlobalBuildingAtlas estimate, or untagged ones,
// matched by the first vertex of their outline
const HEIGHT = [
	// Həsən Seyidzadə street: Shaig Agayev's 3D Warehouse models of these five-storey panel blocks stood here until
	// they were taken out for the city's own Soviet blocks (same outline, walls and balconies as their neighbours):
	// each block's height measured on its model (with the roof) instead of the GBA guesses (8-16 m); wc (HSL, working
	// colour space): the colour covering most of the model's walls, white panels (no. 24: beige), at the city's own
	// white-panel lightness (the photos' white is overexposed)
	{ name: 'Həsən Seyidzadə block 28', at: [49.812441, 40.417915], n: 5, h: 15.1, wc: [0.08, 0.04, 0.5] },
	{ name: 'Həsən Seyidzadə block 31', at: [49.812228, 40.417657], n: 5, h: 16.1, wc: [0.08, 0.04, 0.5] },
	{ name: 'Həsən Seyidzadə block 24', at: [49.813945, 40.418145], n: 5, h: 12.8, wc: [0.097, 0.166, 0.496] },
	{ name: 'Həsən Seyidzadə block 27', at: [49.812558, 40.417531], n: 5, h: 16.2, wc: [0.08, 0.04, 0.5] },
	{ name: 'Həsən Seyidzadə block 30', at: [49.812641, 40.418739], n: 6, h: 14.9, wc: [0.08, 0.04, 0.5] },
	{ name: 'Həsən Seyidzadə block 22', at: [49.813631, 40.417396], n: 5, h: 16.2, wc: [0.08, 0.04, 0.5] },
	{ name: 'Həsən Seyidzadə block 26', at: [49.813185, 40.41789], n: 5, h: 16.1, wc: [0.08, 0.04, 0.5] },
	{ name: 'Həsən Seyidzadə block 32', at: [49.811781, 40.418384], n: 5, h: 15, wc: [0.08, 0.04, 0.5] },
	{ name: 'Həsən Seyidzadə block 48', at: [49.811183, 40.417938], n: 5, h: 15.5, wc: [0.08, 0.04, 0.5] },
	{ name: 'Həsən Seyidzadə block 35', at: [49.811448, 40.417391], n: 5, h: 16.1, wc: [0.08, 0.04, 0.5] },
	{ name: 'Həsən Seyidzadə block 19', at: [49.813842, 40.416376], n: 5, h: 14.9, wc: [0.08, 0.04, 0.5] },
	{ name: 'Həsən Seyidzadə block 23', at: [49.812617, 40.416162], n: 5, h: 14.6, wc: [0.08, 0.04, 0.5] },
	// Botanical Garden (Esri imagery): the glass house (south) and the white barrel-vaulted greenhouse
	// (north) are single-storey halls, not 9 m houses; the 17 m crescent in the south is the garden's
	// semicircular pergola
	{ name: 'Botanical Garden glass house', at: [49.813013, 40.356622], n: 5, h: 7, g: 1, rc: [0.55, 0.18, 0.55] },
	{ name: 'Botanical Garden greenhouse', at: [49.813266, 40.357422], n: 5, h: 7, k: 3, rc: [0.1, 0.05, 0.86] },
	{ name: 'Botanical Garden pergola', at: [49.814171, 40.355926], n: 16, h: 4, k: 3 },
	// Port Baku Mall (w286020273): untagged, GBA gives it 48 m, the height of the apartment block it
	// interlocks with, so the two read as one slab. It is a 3-storey mall (the sibling outline w152991868
	// by the South Tower is tagged 3 levels).
	// (both mall outlines are glazed all round, white fins: g gives them the curtain-wall facade, not flats')
	{ name: 'Port Baku Mall', at: [49.859392, 40.37511], n: 24, h: 16, g: 1 },
	{ name: 'Port Baku Mall, west wing', at: [49.858554, 40.375389], n: 9, g: 1 },
	// w307000322: untagged 381 m L-shaped outline; on Esri imagery the podium of a shopping
	// complex (glass dome, pyramid and atrium skylights), not flats: k 3 for mostly blank cladding (the commercial class draws a full window grid)
	{ name: 'shopping podium (w307000322)', at: [49.853932, 40.414373], n: 33, k: 3 },
	// w188605208: the railway station's one-storey concourse hall behind the old station (flat roof with
	// skylights on imagery); untagged class gave it flats' windows at 3.2 m: a tall plain hall
	{ name: 'railway station concourse (w188605208)', at: [49.84967, 40.38082], n: 9, h: 8, k: 3 },
	// Baku Central Railway Station's main hall (r3983639) and 28 Mall (w188605211): glazed fronts and
	// atria on imagery and photos, not the commercial class's punched window grid; the hall is ~14 m, not 2 x 3.2
	{ name: 'railway station hall (r3983639)', at: [49.848985, 40.380646], n: 15, h: 14, g: 1 },
	{ name: '28 Mall (w188605211)', at: [49.846002, 40.379337], n: 23, g: 1 },
	// the Bibi-Heybat Mosque's courtyard galleries (w291299391): untagged, low and long, so the shed rule took it;
	// on the imagery cream stone under terracotta tiles. `rc`: its roof colour (HSL)
	{ name: 'Bibi-Heybat galleries (w291299391)', at: [49.820201, 40.308388], n: 13, k: 4, rc: [0.03, 0.5, 0.3] },
	// the Landmark office complex on Nizami Street: blue curtain-wall towers, not flats
	{ name: 'Landmark III (w200195772)', at: [49.850714, 40.37606], n: 8, g: 1 },
	{ name: 'Landmark I (w200195781)', at: [49.849935, 40.375776], n: 5, g: 1 },
	{ name: 'Landmark tower east', at: [49.851308, 40.375958], n: 7, g: 1 },
	// SOCAR Tower annex (w357399623): the 6-storey podium at the tower's foot is a glass building; g marks it
	// for the curtain-wall facade (otherwise only towers of 45 m and more get one)
	{ name: 'SOCAR Tower annex', at: [49.883219, 40.4057], n: 24, g: 1 },
]

// local metres (x east, z south)
const KX = Math.cos(40.375 * Math.PI / 180) * 111320, KY = 110540
const m = ([lon, lat]) => [(lon - 49.85) * KX, -(lat - 40.375) * KY]
// (P: footprint in metres, h: height) -> a vehicle, not a building?
function vehicleTest() {
	// carriageway half-widths as src/streets.mjs draws them (lanes x lane width)
	const LANE_W = [3.75, 3.5, 3.5, 3.25], TWO = [6, 4, 4, 2], ONE = [3, 3, 2, 1]
	const hw = r => r.n ? 2.6 : (r.l || (r.o ? ONE[r.k] : r.t ? 2 : TWO[r.k])) * LANE_W[r.k] / 2
	const C = 40, grid = new Map(), K = (i, j) => (i + 50000) * 100000 + (j + 50000), segs = []
	const roads = fs.existsSync('data/roads.json') ? JSON.parse(fs.readFileSync('data/roads.json', 'utf8')).roads : []
	for (const r of roads) { if (r.b) continue; const P = r.p.map(m), w = hw(r); for (let i = 0; i + 1 < P.length; i++) segs.push([P[i], P[i + 1], w]) }
	segs.forEach(([a, b], n) => {
		for (let i = Math.floor(Math.min(a[0], b[0]) / C); i <= Math.floor(Math.max(a[0], b[0]) / C); i++)
			for (let j = Math.floor(Math.min(a[1], b[1]) / C); j <= Math.floor(Math.max(a[1], b[1]) / C); j++) { const k = K(i, j); let A = grid.get(k); if (!A) grid.set(k, A = []); A.push(n) }
	})
	const segD = (p, a, b) => { const dx = b[0] - a[0], dz = b[1] - a[1], t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / (dx * dx + dz * dz || 1))); return Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dz * t) }
	const onRoad = p => (grid.get(K(Math.floor(p[0] / C), Math.floor(p[1] / C))) || []).some(n => segD(p, segs[n][0], segs[n][1]) < segs[n][2] - 0.3)
	const pip = (p, P) => { let s = false; for (let a = 0, b = P.length - 1; a < P.length; b = a++) if ((P[a][1] > p[1]) !== (P[b][1] > p[1]) && p[0] < (P[b][0] - P[a][0]) * (p[1] - P[a][1]) / (P[b][1] - P[a][1]) + P[a][0]) s = !s; return s }
	const lots = []
	if (fs.existsSync('raw/parking.geojsonseq')) for (const l of fs.readFileSync('raw/parking.geojsonseq', 'utf8').split('\n')) {
		if (!l.trim()) continue
		const f = JSON.parse(l.replace(/^\x1e/, '')), t = f.properties
		if (!/Polygon/.test(f.geometry.type) || t.building || /multi-storey|underground|rooftop/.test(t.parking || '')) continue
		for (const r of f.geometry.type === 'Polygon' ? [f.geometry.coordinates[0]] : f.geometry.coordinates.map(p => p[0])) {
			const P = r.map(m); let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity
			for (const [x, z] of P) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z) }
			lots.push({ P, x0, x1, z0, z1 })
		}
	} else console.warn('raw/parking.geojsonseq missing: car parks not checked')
	const area = P => { let a = 0; P.forEach((p, i) => { const q = P[(i + 1) % P.length]; a += p[0] * q[1] - q[0] * p[1] }); return Math.abs(a) / 2 }
	return (P, h) => {
		const c = P.reduce((a, p) => [a[0] + p[0] / P.length, a[1] + p[1] / P.length], [0, 0])
		if (onRoad(c) && P.every(onRoad)) return true
		return h <= 4.5 && area(P) <= 120 && lots.some(L => c[0] >= L.x0 && c[0] <= L.x1 && c[1] >= L.z0 && c[1] <= L.z1 && pip(c, L.P))
	}
}

const [osmPath, gbaPath] = process.argv.slice(2)
const osm = JSON.parse(fs.readFileSync(osmPath, 'utf8'))
// (P: footprint in metres) -> does a main road run through it? Satellite houses across the carriageway of a
// primary, secondary or tertiary street (not on a bridge; tunnels are not in roads.json) were pulled down
// when the street was widened: at least 30 % of the footprint, and 40 m2, under the carriageway. Not used
// on OSM buildings: where one meets a road, the road is the one drawn too wide.
function acrossRoadTest() {
	const LANE_W = [3.75, 3.5, 3.5, 3.25], TWO = [6, 4, 4, 2], ONE = [3, 3, 2, 1]
	const hw = r => r.n ? 2.6 : (r.l || (r.o ? ONE[r.k] : r.t ? 2 : TWO[r.k])) * LANE_W[r.k] / 2
	const C = 40, grid = new Map(), K = (i, j) => (i + 50000) * 100000 + (j + 50000), segs = []
	const roads = JSON.parse(fs.readFileSync('data/roads.json', 'utf8')).roads
	for (const r of roads) { if (r.b || r.k > 2) continue; const P = r.p.map(m), w = hw(r); for (let i = 0; i + 1 < P.length; i++) segs.push([P[i], P[i + 1], w]) }
	segs.forEach(([a, b], n) => {
		for (let i = Math.floor(Math.min(a[0], b[0]) / C); i <= Math.floor(Math.max(a[0], b[0]) / C); i++)
			for (let j = Math.floor(Math.min(a[1], b[1]) / C); j <= Math.floor(Math.max(a[1], b[1]) / C); j++) { const k = K(i, j); let A = grid.get(k); if (!A) grid.set(k, A = []); A.push(n) }
	})
	const segD = (p, a, b) => { const dx = b[0] - a[0], dz = b[1] - a[1], t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / (dx * dx + dz * dz || 1))); return Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dz * t) }
	const onRoad = p => (grid.get(K(Math.floor(p[0] / C), Math.floor(p[1] / C))) || []).some(n => segD(p, segs[n][0], segs[n][1]) < segs[n][2] - 0.5)
	const pip = (p, P) => { let s = false; for (let a = 0, b = P.length - 1; a < P.length; b = a++) if ((P[a][1] > p[1]) !== (P[b][1] > p[1]) && p[0] < (P[b][0] - P[a][0]) * (p[1] - P[a][1]) / (P[b][1] - P[a][1]) + P[a][0]) s = !s; return s }
	return P => {
		let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity
		for (const [x, z] of P) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z) }
		let n = 0, on = 0
		for (let x = x0 + 0.5; x < x1; x += 1) for (let z = z0 + 0.5; z < z1; z += 1) if (pip([x, z], P)) { n++; if (onRoad([x, z])) on++ }
		return on >= 40 && on >= 0.3 * n
	}
}
const across = acrossRoadTest()
const n0 = osm.buildings.length
osm.buildings = osm.buildings.filter(b => {
	const P = b.r.slice(0, -1), c = P.reduce((a, p) => [a[0] + p[0] / P.length, a[1] + p[1] / P.length], [0, 0])
	if (cleared(c)) return false
	return true
})
let fixed = 0
for (const b of osm.buildings) for (const f of HEIGHT) {
	if (b.r.length !== f.n || b.r[0][0] !== f.at[0] || b.r[0][1] !== f.at[1]) continue
	if (f.h && b.h !== f.h) { b.h = f.h; fixed++ }
	if (f.g && !b.g) { b.g = 1; fixed++ }
	if (f.k !== undefined && b.k !== f.k) { b.k = f.k; fixed++ }
	if (f.rc) { b.rc = f.rc; fixed++ }
	if (f.wc) { b.wc = f.wc; fixed++ }
}
// untagged (class 0) low buildings that are long, or long and thin, are not flats: on Esri imagery they are
// rows of shops and garages along roads, market stalls, depot and warehouse sheds. Class 3 (industrial:
// a few scattered windows) instead of the apartment facade. Two-storey housing blocks (~60 x 12 m) stay.
let sheds = 0
for (const b of osm.buildings) {
	if (b.k !== 0 || b.h > 8 || b.g) continue
	const box = orientedBox(b.r.slice(0, -1).map(m))
	if (!box) continue
	const L = box.hl * 2, W = box.hs * 2
	if (L >= 80 || (L >= 40 && L / W >= 7)) { b.k = 3; sheds++ }
}
console.log('long low untagged buildings made sheds (class 3):', sheds)
// the oil-boom centre round the Old City (scripts/old_centre.json): its low and mid-rise houses, flats and
// shops (up to ~5 storeys, 7-20 m) are the 1870s-1910s stone buildings: class 8, the stone-house facade.
// Taller blocks there are Soviet or new; the Old City keeps its own houses; flagged glass stays glass.
{
	const oc = JSON.parse(fs.readFileSync(new URL('./old_centre.json', import.meta.url)))
	let stone = 0
	for (const b of osm.buildings) {
		if (b.k > 2 || b.g || b.h < 7 || b.h > 20) continue
		const n = b.r.length - 1, c = b.r.slice(0, n).reduce((a, q) => [a[0] + q[0] / n, a[1] + q[1] / n], [0, 0])
		if (pointInRing(c, oc.centre) && !pointInRing(c, oc.oldCity)) { b.k = 8; stone++ }
	}
	console.log('old-centre stone houses (class 8):', stone)
	// inside the walls: the Old City's own low limestone houses (untyped, residential or shops, up to 16 m)
	let old = 0
	for (const b of osm.buildings) {
		if (b.k > 2 || b.g || b.h > 16) continue
		const n = b.r.length - 1, c = b.r.slice(0, n).reduce((a, q) => [a[0] + q[0] / n, a[1] + q[1] / n], [0, 0])
		if (pointInRing(c, oc.oldCity)) { b.k = 9; old++ }
	}
	console.log('Old City houses (class 9):', old)
}
// small tall buildings standing against a glass tower (within 6 m) are its annexes, stair and lift cores,
// mapped as separate outlines: the tower's curtain wall (g), not a sliver of flats between glass towers
{
	const glassy = b => b.g || b.h >= 45
	const segD = (p, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy, t = l2 ? Math.min(Math.max(((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2, 0), 1) : 0; return Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dy * t) }
	const ringD = (A, B) => { let d = Infinity; for (const p of A) for (let i = 1; i < B.length; i++) d = Math.min(d, segD(p, B[i - 1], B[i])); return d }
	const towers = osm.buildings.filter(glassy).map(b => { const P = b.r.map(m); return { P, c: P.reduce((s, q) => [s[0] + q[0] / P.length, s[1] + q[1] / P.length], [0, 0]) } })
	let annexes = 0
	for (const b of osm.buildings) {
		if (glassy(b) || b.h < 15 || b.k > 2) continue
		const P = b.r.map(m)
		let a = 0; for (let i = 1; i < P.length; i++) a += P[i - 1][0] * P[i][1] - P[i][0] * P[i - 1][1]
		if (Math.abs(a / 2) > 120) continue // a core or annex, ~10 x 10 m at most (a block of flats beside a tower stays flats)
		const c = P.reduce((s, q) => [s[0] + q[0] / P.length, s[1] + q[1] / P.length], [0, 0])
		if (towers.some(t => Math.hypot(t.c[0] - c[0], t.c[1] - c[1]) < 150 && Math.min(ringD(P, t.P), ringD(t.P, P)) < 6)) { b.g = 1; annexes++ }
	}
	console.log('small buildings against glass towers glazed:', annexes)
}
fs.writeFileSync(osmPath, JSON.stringify(osm))
console.log('OSM buildings dropped:', n0 - osm.buildings.length, '· buildings fixed:', fixed)

if (gbaPath) {
	const gba = JSON.parse(fs.readFileSync(gbaPath, 'utf8')), [cx, cy] = gba.center, q = gba.q
	const g0 = gba.buildings.length
	gba.buildings = gba.buildings.filter(a => {
		let x = 0, y = 0, sx = 0, sy = 0, n = 0
		for (let i = 1; i < a.length; i += 2) { x += a[i]; y += a[i + 1]; sx += x; sy += y; n++ }
		return !cleared([cx + sx / n * q, cy + sy / n * q], true)
	})
	const g1 = gba.buildings.length
	const vehicle = vehicleTest()
	gba.buildings = gba.buildings.filter(a => {
		let x = 0, y = 0; const P = []
		for (let i = 1; i < a.length; i += 2) { x += a[i]; y += a[i + 1]; P.push(m([cx + x * q, cy + y * q])) }
		return !vehicle(P, a[0] / 10) && !(a[0] < 100 && across(P)) // satellite houses: only low ones (taller ones there are over arches or the road is drawn off)
	})
	console.log('GBA vehicles and houses across main roads dropped:', g1 - gba.buildings.length)
	// satellite slivers against a glass tower (small, tall, within 10 m): a piece of the tower (a core, a
	// setback or roof plant) traced as its own house, drawn as a thin block of flats between the towers
	{
		const glassy = osm.buildings.filter(b => b.g || b.h >= 45).map(b => { const P = b.r.map(m); return { P, c: P.reduce((s, q) => [s[0] + q[0] / P.length, s[1] + q[1] / P.length], [0, 0]) } })
		const segD = (p, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy, t = l2 ? Math.min(Math.max(((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2, 0), 1) : 0; return Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dy * t) }
		const ringD = (A, B) => { let d = Infinity; for (const p of A) for (let i = 1; i < B.length; i++) d = Math.min(d, segD(p, B[i - 1], B[i])); return d }
		const g2 = gba.buildings.length
		gba.buildings = gba.buildings.filter(a => {
			if (a[0] < 150) return true // under 15 m
			let x = 0, y = 0; const P = []
			for (let i = 1; i < a.length; i += 2) { x += a[i]; y += a[i + 1]; P.push(m([cx + x * q, cy + y * q])) }
			let ar = 0; for (let i = 1; i < P.length; i++) ar += P[i - 1][0] * P[i][1] - P[i][0] * P[i - 1][1]
			if (Math.abs(ar / 2) > 150) return true
			const c = P.reduce((s, p) => [s[0] + p[0] / P.length, s[1] + p[1] / P.length], [0, 0])
			return !glassy.some(t => Math.hypot(t.c[0] - c[0], t.c[1] - c[1]) < 150 && Math.min(ringD(P, t.P), ringD(t.P, P)) < 10)
		})
		console.log('GBA slivers against glass towers dropped:', g2 - gba.buildings.length)
	}
	fs.writeFileSync(gbaPath, JSON.stringify(gba))
	console.log('GBA houses dropped:', g0 - gba.buildings.length)
}
