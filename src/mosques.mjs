// Three of Baku's mosques, from Wikimedia Commons photos and Esri aerial imagery (reference only), built on
// the Heydar Mosque's parts (ribbed dome on a drum, minaret, arched portal):
// - Təzəpir (1905-1914): OSM's outline (w174900792) is the square domed hall; a broad ribbed sandstone dome
//   on a drum ringed by small turrets, two minarets on the front corners, the portal facing the courtyard.
// - Juma Mosque, Old City (1899 hall; minaret 1437): a low sandstone hall (w299418024) with a small white
//   dome, its carved portal in the courtyard wall, and the old round stone minaret with one balcony.
// - Bibi-Heybat (rebuilt 1998-2008): not mapped as a building; the hall traced on the aerial imagery, three
//   fluted domes in a row along it, two minarets at the ends of the facade facing the plaza, a tall portal.
import * as THREE from 'three'
import { Mesher, material } from './stadiumMall.mjs?v=6'
import { orientedBox } from './footprint.mjs?v=1'
import { STONE, TRIM, LIT, lathe, dome, minaret, portal } from './heydarMosque.mjs?v=2'

const ring = (r, proj) => r.slice(0, -1).map(([lon, lat]) => proj(lon, lat))
const centre = P => P.reduce((a, p) => [a[0] + p[0] / P.length, a[1] + p[1] / P.length], [0, 0])

// a hall on an outline: walls with a stone window grid, cornice, flat roof, merlons along the edge
function hall(m, P, H, { merlons = true, col = STONE } = {}) {
	m.wall(P, 0, H, col, { k: 5, em: LIT }, true)
	m.wall(P, H, H + 0.6, TRIM, { em: LIT }, true)
	const tris = THREE.ShapeUtils.triangulateShape(P.map(([x, z]) => new THREE.Vector2(x, z)), [])
	for (const [a, b, c] of tris) m.tri([P[a][0], H + 0.6, P[a][1]], [P[b][0], H + 0.6, P[b][1]], [P[c][0], H + 0.6, P[c][1]], TRIM, { face: 1 })
	if (!merlons) return
	const C = centre(P)
	for (let i = 0; i < P.length; i++) {
		const p = P[i], q = P[(i + 1) % P.length], L = Math.hypot(q[0] - p[0], q[1] - p[1]), ux = (q[0] - p[0]) / L, uz = (q[1] - p[1]) / L
		// inward normal: towards the centre
		let nx = -uz, nz = ux
		if ((C[0] - p[0]) * nx + (C[1] - p[1]) * nz < 0) { nx = -nx; nz = -nz }
		for (let s = 1; s + 0.8 < L; s += 2.4) {
			const a = [p[0] + ux * s, p[1] + uz * s]
			m.prism([a, [a[0] + ux * 0.9, a[1] + uz * 0.9], [a[0] + ux * 0.9 + nx * 0.5, a[1] + uz * 0.9 + nz * 0.5], [a[0] + nx * 0.5, a[1] + nz * 0.5]], H + 0.6, H + 1.7, TRIM, { em: LIT })
		}
	}
}
// a small turret with an onion cap
function turret(m, C, y, h, r) {
	lathe(m, C, [[r, y], [r, y + h], [r * 1.25, y + h], [r * 1.25, y + h + 0.4], [r, y + h + 0.4], [r * 1.1, y + h + r * 0.8], [r * 0.15, y + h + r * 2.1], [0.03, y + h + r * 2.6]], STONE, { seg: 10 })
}

export function tazaPir(spec, proj, uNight) {
	const m = new Mesher(), P = ring(spec.ring, proj), box = orientedBox(P), C = [box.cx, box.cz]
	hall(m, P, spec.hallH)
	dome(m, C, spec.domeR, spec.hallH, spec.drum, spec.h - spec.drum - 0.9 - spec.domeR * 0.34, { ribs: 24 })
	// turrets round the drum's foot, on the hall's corners and edge middles
	for (const [a, b] of [[1, 1], [1, -1], [-1, 1], [-1, -1], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
		const x = C[0] + (box.ux * a * (box.hl - 1.2) + box.vx * b * (box.hs - 1.2)), z = C[1] + (box.uz * a * (box.hl - 1.2) + box.vz * b * (box.hs - 1.2))
		turret(m, [x, z], spec.hallH + 0.6, 2.5, a && b ? 1.1 : 0.8)
	}
	// portal and minarets on the side facing the courtyard
	const F = proj(...spec.front), d = [F[0] - C[0], F[1] - C[1]]
	const axes = [[box.ux, box.uz, box.hl, box.vx, box.vz, box.hs], [-box.ux, -box.uz, box.hl, box.vx, box.vz, box.hs], [box.vx, box.vz, box.hs, box.ux, box.uz, box.hl], [-box.vx, -box.vz, box.hs, box.ux, box.uz, box.hl]]
	const [nx, nz, reach, tx, tz, half] = axes.reduce((b, a) => (a[0] * d[0] + a[1] * d[1] > b[0] * d[0] + b[1] * d[1] ? a : b))
	portal(m, C, P, box, F, spec.portal, { W: 7, Dp: 3, aw: 4.5, steps: 4 })
	const ang = Math.atan2(box.uz, box.ux)
	for (const s of [-1, 1]) minaret(m, [C[0] + nx * (reach + 1.5) + tx * s * (half + 1.5), C[1] + nz * (reach + 1.5) + tz * s * (half + 1.5)], ang, spec.minaret, spec.hallH)
	return m.mesh(material(uNight))
}

// the Juma Mosque's old minaret: a plain round stone shaft tapering a little, a corbelled balcony, a short
// top storey and a low cap
const OLD = 0xc9b48e
function oldMinaret(m, C, H) {
	const r = 2.2, b = H * 0.78
	lathe(m, C, [[r * 1.15, 0], [r * 1.15, 1.2], [r, 1.2], [r * 0.86, b - 1.6]], OLD, { seg: 16, em: LIT })
	lathe(m, C, [[r * 0.86, b - 1.6], [r * 1.25, b - 0.3], [r * 1.25, b + 0.5], [r * 1.25 - 0.1, b + 1.4], [r * 0.7, b + 1.4]], TRIM, { seg: 16, em: LIT })
	lathe(m, C, [[r * 0.7, b + 1.4], [r * 0.66, H - 1.2], [r * 0.78, H - 0.8], [r * 0.4, H + 0.6], [0.05, H + 1.2]], OLD, { seg: 16, em: LIT })
}
export function jumaMosque(spec, proj, uNight) {
	const m = new Mesher(), P = ring(spec.ring, proj), box = orientedBox(P), C = [box.cx, box.cz]
	hall(m, P, spec.hallH, { merlons: false })
	// a small low white dome on a short drum
	dome(m, C, spec.domeR, spec.hallH, spec.hallH + 1.2, spec.domeR * 0.75, { ribs: 0, seg: 24, col: 0xe8e3d8 })
	// the portal in the courtyard wall, in front of the hall: a carved arch block on its own
	const F = proj(...spec.front)
	portal(m, C, P, box, F, spec.portal, { W: 3.2, Dp: 6, aw: 1.8, steps: 3 })
	oldMinaret(m, proj(...spec.minaretAt), spec.minaret)
	return m.mesh(material(uNight))
}

export function bibiHeybat(spec, proj, uNight) {
	const m = new Mesher(), P = ring(spec.ring, proj), box = orientedBox(P), C = [box.cx, box.cz]
	hall(m, P, spec.hallH)
	for (const [lon, lat, r, top] of spec.domes) {
		const D = proj(lon, lat)
		dome(m, D, r, spec.hallH, spec.hallH + r * 0.7, top - spec.hallH - r * 0.7 - 0.9 - r * 0.34, { ribs: 28 })
	}
	const ang = Math.atan2(box.uz, box.ux)
	for (const [lon, lat, h] of spec.minarets) minaret(m, proj(lon, lat), ang, h, spec.hallH)
	portal(m, C, P, box, proj(...spec.front), spec.portal, { W: 6, Dp: 2.5, aw: 3.8, steps: 4 })
	return m.mesh(material(uNight))
}
