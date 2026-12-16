// Imports georeferenced SketchUp 3D Warehouse models (GLB downloads) as landmark models.
// The old Google Earth models carry their geolocation: origin at the listed lon/lat, north is -Z, metres.
// Drops the ground plates (Google Earth imagery snapshots), welds, compresses (meshopt + webp), lifts the
// model's base to y = 0 and writes data/models/wh_<name>.glb plus data/warehouse.json (credits, position,
// outline for removing the generic buildings under it).
// Needs @gltf-transform/{core,extensions,functions}, meshoptimizer and sharp resolvable from this file
// (e.g. run a copy from a folder where they are installed):
//   node import_warehouse.mjs <spec.json> <inDir> <repoDir>
// spec.json: [{ name, id, title, author, at: [lon, lat], turn?: radians, scale?: factor, simplify?: ratio, error?, tex?: max texture px, foot?: [[[x, z], ...], ...] }]; <inDir>/<name>.glb (KHR spec-gloss already converted to metal-rough)
import fs from 'fs'
import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { prune, dedup, weld, simplify, meshopt, textureCompress, getBounds, flatten, join } from '@gltf-transform/functions'
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer'
import sharp from 'sharp'

const [specFile, inDir, repo] = process.argv.slice(2)
const spec = JSON.parse(fs.readFileSync(specFile, 'utf8'))
await MeshoptEncoder.ready; await MeshoptSimplifier.ready
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder })
const KX = 84850, KZ = 110540 // metres per degree at Baku, as the city's projection

function worldVerts(node) {
	const M = node.getWorldMatrix(), out = []
	for (const p of node.getMesh().listPrimitives()) {
		const a = p.getAttribute('POSITION'), v = [0, 0, 0], base = out.length, ix = p.getIndices(), tris = []
		for (let i = 0; i < a.getCount(); i++) { a.getElement(i, v); out.push([M[0] * v[0] + M[4] * v[1] + M[8] * v[2] + M[12], M[1] * v[0] + M[5] * v[1] + M[9] * v[2] + M[13], M[2] * v[0] + M[6] * v[1] + M[10] * v[2] + M[14]]) }
		const n = ix ? ix.getCount() : a.getCount()
		for (let t = 0; t + 2 < n; t += 3) tris.push([0, 1, 2].map(k => base + (ix ? ix.getScalar(t + k) : t + k)))
		p.__tris = tris
	}
	return out
}
// a ground plate covers most of the scene's footprint and faces up almost everywhere
function isPlate(node, sceneArea) {
	const V = worldVerts(node); let up = 0, tot = 0
	const mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9]
	for (const p of V) for (const k of [0, 1, 2]) { mn[k] = Math.min(mn[k], p[k]); mx[k] = Math.max(mx[k], p[k]) }
	for (const p of node.getMesh().listPrimitives()) for (const [i, j, k] of p.__tris) {
		const a = V[i], b = V[j], c = V[k], u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]]
		const N = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], L = Math.hypot(...N)
		tot += L; if (Math.abs(N[1]) > 0.9 * L) up += L
	}
	return (mx[0] - mn[0]) * (mx[2] - mn[2]) > 0.45 * sceneArea && up > 0.85 * tot
}
function hull(P) {
	P = P.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1])
	const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]), lo = [], up = []
	for (const p of P) { while (lo.length >= 2 && cr(lo.at(-2), lo.at(-1), p) <= 0) lo.pop(); lo.push(p) }
	for (const p of P.reverse()) { while (up.length >= 2 && cr(up.at(-2), up.at(-1), p) <= 0) up.pop(); up.push(p) }
	return lo.slice(0, -1).concat(up.slice(0, -1))
}

const models = []
for (const s of spec) {
	const doc = await io.read(`${inDir}/${s.name}.glb`), root = doc.getRoot(), scene = root.listScenes()[0]
	const b0 = getBounds(scene), area = (b0.max[0] - b0.min[0]) * (b0.max[2] - b0.min[2])
	let plates = 0
	for (const node of root.listNodes()) if (node.getMesh() && isPlate(node, area)) { node.getMesh().dispose(); node.dispose(); plates++ }
	// and every other piece textured with Google Earth imagery (SketchUp names its material "Google Earth
	// Snapshot"; Google's imagery is not the author's to license): at ground level (patches and kerbs the
	// plate test misses) it goes; above it, it is the building's roof, which the old Google Earth models
	// textured with the aerial photo: kept, plain, or the building would stand open to the sky
	const base = getBounds(scene).min[1]
	let roofMat = null, roofs = 0
	for (const node of root.listNodes()) {
		const mesh = node.getMesh(); if (!mesh) continue
		const snaps = mesh.listPrimitives().filter(p => /^Google Earth Snapshot/i.test(p.getMaterial()?.getName() ?? ''))
		if (!snaps.length) continue
		const V = worldVerts(node), prims = mesh.listPrimitives(), offs = new Map()
		prims.reduce((n, q) => { offs.set(q, n); return n + q.getAttribute('POSITION').getCount() }, 0)
		for (const p of snaps) {
			const keep = []
			for (const [i, j, k] of p.__tris) if ((V[i][1] + V[j][1] + V[k][1]) / 3 > base + 2.5) keep.push(i, j, k)
			if (!keep.length) { p.dispose(); plates++; continue }
			// __tris index the node's vertices across its primitives: back to this primitive's own indices
			const off = offs.get(p)
			p.setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(keep.map(i => i - off))).setBuffer(root.listBuffers()[0]))
			roofMat ||= doc.createMaterial('roof').setBaseColorFactor([0.5, 0.5, 0.48, 1]).setRoughnessFactor(0.9).setMetallicFactor(0).setDoubleSided(true)
			p.setMaterial(roofMat); roofs++
		}
	}
	// `scale`: a few authors drew at the wrong scale (a school model of the Hajinski house came out six times life
	// size); applied about the origin, before the turn
	if (s.scale) for (const n of scene.listChildren()) { n.setTranslation(n.getTranslation().map(v => v * s.scale)); n.setScale(n.getScale().map(v => v * s.scale)) }
	// `turn` (radians about +y): the author's placement drifts a few degrees on some models; with `at` moved
	// to match (see the spec's maker) the model is turned about its own origin here
	if (s.turn) {
		const c = Math.cos(s.turn / 2), q = [0, Math.sin(s.turn / 2), 0, c], cs = Math.cos(s.turn), sn = Math.sin(s.turn)
		const mul = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]]
		for (const n of scene.listChildren()) {
			const t = n.getTranslation()
			n.setTranslation([t[0] * cs + t[2] * sn, t[1], -t[0] * sn + t[2] * cs]); n.setRotation(mul(q, n.getRotation()))
		}
	}
	await doc.transform(prune(), dedup(), weld())
	// SketchUp exports every component instance as a node: a block of flats can carry 1,400 of them,
	// 340 KB of JSON for 1,600 triangles. `flat` bakes them into one mesh per material
	if (s.flat) await doc.transform(flatten(), join({ keepNamed: false }), prune())
	if (s.simplify) await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio: s.simplify, error: s.error ?? 0.002 }))
	// base to y = 0, keeping the georeferenced x/z origin
	const pts = []
	for (const node of root.listNodes()) if (node.getMesh()) for (const p of worldVerts(node)) pts.push(p)
	let minY = Infinity, maxY = -Infinity
	for (const p of pts) { if (p[1] < minY) minY = p[1]; if (p[1] > maxY) maxY = p[1] }
	for (const n of scene.listChildren()) { const t = n.getTranslation(); n.setTranslation([t[0], t[1] - minY, t[2]]) }
	await doc.transform(textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [s.tex ?? 1024, s.tex ?? 1024], quality: s.tex ? 72 : undefined }), meshopt({ encoder: MeshoptEncoder, level: 'medium' }))
	const out = `data/models/wh_${s.name}.glb`
	await io.write(`${repo}/${out}`, doc)
	// the outline that removes the generic buildings under the model: its roofs' footprint when the spec
	// gives one (`foot`: local x/z rings, measured on the raised roof faces, so the paving and kerbs some
	// models carry round the building do not swallow the neighbours), else the convex hull of the model
	const toLL = r => r.map(([x, z]) => [+(s.at[0] + x / KX).toFixed(7), +(s.at[1] - z / KZ).toFixed(7)])
	const hr = hull(pts.map(p => [p[0], p[2]])), rings = s.foot ? s.foot.map(toLL) : [toLL(hr.concat([hr[0]]))]
	const lonlat = rings[0]
	let tris = 0; for (const m of root.listMeshes()) for (const p of m.listPrimitives()) tris += (p.getIndices()?.getCount() ?? p.getAttribute('POSITION').getCount()) / 3
	console.log(s.name, 'plates', plates, 'roofs', roofs, 'tris', Math.round(tris), 'h', (maxY - minY).toFixed(1), (fs.statSync(`${repo}/${out}`).size / 1024).toFixed(0) + ' KB')
	models.push({ name: s.name, title: s.title, author: s.author, url: `https://3dwarehouse.sketchup.com/model/${s.id}`, file: out, at: s.at, ring: lonlat, ...(rings.length > 1 ? { rings } : {}) })
}
fs.writeFileSync(`${repo}/data/warehouse.json`, JSON.stringify({ source: '3D Warehouse (SketchUp), used under its General Model License; geolocated by their authors', models }))
