// Inventoried trees: one instance per registered tree, standing where the register puts it, shaped by its
// species and sized by its measurements. Used instead of every other tree when data/tree_inventory.json
// exists (scripts/build_tree_inventory.mjs):
//   { species: [{ name, latin, kind, category }], conditions: [...],
//     trees: [[number, lon, lat, species index, height m, trunk diameter cm, age years, condition index], ...] }
// Any measurement may be null. A missing one is estimated for the drawing only: the info card shows it as unknown.
import * as THREE from 'three'
import * as BufferGeometryUtils from 'three/addons/utils/BufferGeometryUtils.js'
import { tileInstances } from './tiles.mjs?v=8'
import { batchTiles } from './batch.mjs?v=4'

// full: height (m) of a full-grown city tree; r0 + r1 x trunk cm: crown radius (m); hsl: foliage
const FORMS = {
	pine: { full: 14, r0: 0.6, r1: 0.075, hsl: [0.3, 0.38, 0.11] },
	cone: { full: 15, r0: 0.6, r1: 0.06, hsl: [0.34, 0.32, 0.11] },
	column: { full: 13, r0: 0.35, r1: 0.02, hsl: [0.32, 0.4, 0.09] },
	palm: { full: 9, r0: 1.5, r1: 0.015, hsl: [0.25, 0.42, 0.15] },
	broad: { full: 13, r0: 0.7, r1: 0.09, hsl: [0.26, 0.5, 0.14] },
	spreading: { full: 9, r0: 0.8, r1: 0.11, hsl: [0.25, 0.52, 0.15] },
	shrub: { full: 3.5, r0: 0.5, r1: 0.08, hsl: [0.27, 0.45, 0.14] },
}
const SILVER = [0.22, 0.16, 0.24]
// Latin genus -> [form, full height, foliage] (the last two where they differ from the form's)
const GENUS = {
	pinus: ['pine'], cedrus: ['cone', 18, [0.4, 0.2, 0.16]], picea: ['cone'], abies: ['cone'],
	// 'Mediterranean cypress' and 'Leylandi' stand in the register's Latin field
	mediterranean: ['column', 15], leylandi: ['column', 12], taxus: ['cone', 6], cupressus: ['column', 15], platycladus: ['column', 6], thuja: ['column', 6], juniperus: ['column', 5, [0.38, 0.2, 0.15]],
	populus: ['column', 20, [0.25, 0.45, 0.16]],
	palmae: ['palm', 9], arecaceae: ['palm', 9], phoenix: ['palm', 10], washingtonia: ['palm', 14], trachycarpus: ['palm', 6], chamaerops: ['palm', 3], butia: ['palm', 5], yucca: ['palm', 3],
	platanus: ['broad', 20], quercus: ['broad', 15], ulmus: ['broad', 14], fraxinus: ['broad', 14], acer: ['broad', 12],
	ailanthus: ['broad', 15], robinia: ['broad', 13], gleditsia: ['broad', 13], eucalyptus: ['broad', 18, [0.3, 0.2, 0.2]],
	tilia: ['broad', 14], magnolia: ['broad', 8], ziziphus: ['spreading', 7], photinia: ['shrub', 3], viburnum: ['shrub', 3], celtis: ['broad', 13], aesculus: ['broad', 14], juglans: ['broad', 13],
	morus: ['spreading', 9], melia: ['spreading', 9], albizia: ['spreading', 8], sophora: ['spreading', 11], styphnolobium: ['spreading', 11],
	salix: ['spreading', 10, [0.22, 0.45, 0.19]], ficus: ['spreading', 6], catalpa: ['spreading', 10], koelreuteria: ['spreading', 8],
	olea: ['spreading', 6, SILVER], elaeagnus: ['spreading', 6, SILVER],
	prunus: ['spreading', 6], malus: ['spreading', 5], pyrus: ['spreading', 7], cydonia: ['spreading', 4], eriobotrya: ['spreading', 5], diospyros: ['spreading', 7],
	acacia: ['spreading', 9], cercis: ['spreading', 6], cerasus: ['spreading', 6], maclura: ['spreading', 9], pistacia: ['spreading', 5], crataegus: ['spreading', 5], paulownia: ['spreading', 10],
	callistemon: ['shrub', 3], vitis: ['shrub', 2.5], rosmarinus: ['shrub', 1.2, SILVER], lavandula: ['shrub', 0.8, SILVER], agave: ['shrub', 1.2, SILVER],
	punica: ['shrub', 4], nerium: ['shrub', 3], ligustrum: ['shrub', 4], tamarix: ['shrub', 4, SILVER], laurus: ['shrub', 5], buxus: ['shrub', 1.5],
	pittosporum: ['shrub', 3], euonymus: ['shrub', 2.5], hibiscus: ['shrub', 3], lagerstroemia: ['shrub', 4], rosa: ['shrub', 1.5], cotinus: ['shrub', 4], vitex: ['shrub', 3],
}
export function speciesLook({ latin = '', category = '', kind = '' } = {}) {
	let [form, full, hsl] = GENUS[(latin || '').trim().toLowerCase().split(/\s+/)[0]] || [kind === 'Shrub' ? 'shrub' : /fruit/i.test(category || '') ? 'spreading' : 'broad']
	// privet, pomegranate, oleander... registered as a tree: grown on a trunk, not a bush
	if (form === 'shrub' && kind === 'Tree') { full ??= FORMS.shrub.full; form = 'spreading' }
	const F = FORMS[form]
	return { form, full: full ?? F.full, hsl: hsl ?? F.hsl, r0: F.r0, r1: F.r1 }
}

const num = v => (Number.isFinite(v) && v > 0 ? v : null)
const clamp = (v, a, b) => Math.min(Math.max(v, a), b)
// Size and maturity (0 sapling .. 1 full-grown) from what was measured; the rest follows from it
export function treeSize(look, height, trunk, age) {
	const grown = a => 1 - Math.exp(-a / 18)
	height = num(height); trunk = num(trunk); age = num(age)
	const h = clamp(height ?? look.full * (age ? grown(age) : trunk ? grown(trunk * 1.1) : 0.6), 0.6, 35)
	const d = trunk ?? clamp((h / look.full) ** 1.4 * 32, 2, 120)
	// a crown is bounded by its tree's height: a 120 cm veteran is not 25 m across
	const r = clamp(look.r0 + look.r1 * d, 0.3, look.form === 'column' ? 0.2 * h + 0.3 : look.form === 'palm' ? 3 : 0.5 * h + 0.5)
	return { h, r: Math.min(r, 8), mature: age ? grown(age) : clamp(h / look.full, 0, 1) }
}

// geometry of each form in a unit box: 1 m tall, crown radius 1 m
const paint = (g, c) => {
	g = g.index ? g.toNonIndexed() : g
	g.deleteAttribute('uv')
	const n = g.attributes.position.count, a = new Float32Array(n * 3)
	for (let i = 0; i < n; i++) a.set(c, i * 3)
	g.setAttribute('color', new THREE.BufferAttribute(a, 3))
	return g
}
const LEAF = [1, 1, 1], BARK = [1.1, 0.62, 0.5]
const blob = (r, ry, x, y, z) => paint(new THREE.IcosahedronGeometry(1, 0).scale(r, ry, r).translate(x, y, z), LEAF)
const trunkTo = (top, r = 0.08) => paint(new THREE.CylinderGeometry(r * 0.7, r, top, 5).translate(0, top / 2, 0), BARK)
const tier = (r, y0, y1) => paint(new THREE.ConeGeometry(r, y1 - y0, 7).translate(0, (y0 + y1) / 2, 0), LEAF)
const PARTS = {
	// Baku's Eldar pines: bare lower trunk, irregular crown
	pine: () => [trunkTo(0.6), blob(0.95, 0.2, 0.05, 0.52, 0), blob(0.72, 0.2, -0.1, 0.7, 0.08), blob(0.42, 0.16, 0.05, 0.84, -0.04)],
	cone: () => [trunkTo(0.25), tier(1, 0.12, 0.55), tier(0.75, 0.36, 0.78), tier(0.48, 0.6, 1)],
	column: () => [trunkTo(0.15, 0.2), paint(new THREE.CylinderGeometry(0.75, 0.9, 0.5, 7).translate(0, 0.32, 0), LEAF), tier(0.78, 0.56, 1)],
	palm: () => {
		const out = [trunkTo(0.86, 0.09)]
		for (let i = 0; i < 9; i++) { // fronds: out and up from the top, tips drooping
			const a = i / 9 * Math.PI * 2, at = (d, y, w) => [Math.cos(a) * d - Math.sin(a) * w, y, Math.sin(a) * d + Math.cos(a) * w]
			const A = at(0, 0.85, 0), B = at(0.5, 0.98, 0.16), C = at(0.5, 0.98, -0.16), D = at(1, 0.8, 0)
			const g = new THREE.BufferGeometry()
			g.setAttribute('position', new THREE.Float32BufferAttribute([A, B, C, C, B, D, A, C, B, C, D, B].flat(), 3))
			g.computeVertexNormals()
			out.push(paint(g, LEAF))
		}
		return out
	},
	broad: () => [trunkTo(0.45), blob(1, 0.34, 0, 0.6, 0), blob(0.62, 0.22, 0.22, 0.78, 0.12), blob(0.6, 0.22, -0.28, 0.7, -0.15)],
	spreading: () => [trunkTo(0.45), blob(0.85, 0.28, 0.15, 0.64, 0.1), blob(0.7, 0.24, -0.3, 0.62, -0.1), blob(0.5, 0.2, 0, 0.8, 0)],
	shrub: () => [blob(0.9, 0.5, 0, 0.48, 0), blob(0.55, 0.35, 0.3, 0.62, 0.2)],
}
const LODS = { pine: [0.95, 0.36, 0.66], cone: [0.85, 0.46, 0.54], column: [0.9, 0.5, 0.5], palm: [0.9, 0.12, 0.88], broad: [1, 0.4, 0.6], spreading: [1, 0.34, 0.64], shrub: [0.95, 0.5, 0.5] }
function formGeometry(form) {
	const g = BufferGeometryUtils.mergeGeometries(PARTS[form](), false)
	g.computeVertexNormals()
	const [r, ry, y] = LODS[form]
	return { near: g, far: paint(new THREE.OctahedronGeometry(1, 0).scale(r, ry, r).translate(0, y, 0), LEAF), farMatrix: new THREE.Matrix4().makeTranslation(0, y, 0).scale(new THREE.Vector3(r, ry, r)) }
}
const UNIT_FAR = paint(new THREE.OctahedronGeometry(1, 0), LEAF)

const hash = n => { const v = Math.sin(n * 12.9898) * 43758.5453; return v - Math.floor(v) }
const AILING = /unsatisf/i

// -> { group, update(camera position), at(camera, rect, x, y): the tree under a screen point, count, trees }
export function buildInventoryTrees(doc, proj, ground, { fit = null, lodDist = 1200, far = 3500, shadowDist = 1500 } = {}) {
	const looks = doc.species.map(speciesLook), byForm = {}, trees = []
	for (const [no, lon, lat, sp, height, trunk, age, cond] of doc.trees) {
		if (!looks[sp] || !Number.isFinite(lon) || !Number.isFinite(lat)) continue
		const condition = doc.conditions[cond]
		const [x, z] = proj(lon, lat), look = looks[sp]
		const t = { no: String(no), x, z, species: doc.species[sp], height: num(height), trunk: num(trunk), age: num(age), condition, look, ...treeSize(look, height, trunk, age) }
		trees.push(t)
	}
	// phone GPS is a few metres off: a trunk on the asphalt moves to the kerb and crowns stop at the walls and
	// 2 m past the kerb (treeFit.mjs). The register says the tree is there, so one further off goes to the nearest
	// free spot within 10 m (its crown trimmed there the same way); failing that it is left out, on the road as
	// inside a building, rather than drawn standing in the lanes.
	let fitted = null
	if (fit) {
		const f = { n: trees.length, x: trees.map(t => t.x), z: trees.map(t => t.z), h: trees.map(t => t.h), r: trees.map(t => t.r) }
		fitted = fit(f)
		Object.assign(fitted, { far: 0, onRoad: 0, inWalls: 0 })
		trees.forEach((t, i) => {
			if (!fitted.drop[i]) { t.x = f.x[i]; t.z = f.z[i]; t.r = Math.min(t.r, f.r[i]); return }
			for (let d = 1; d <= 10; d++) for (let a = 0; a < 16; a++) {
				const x = t.x + Math.cos(a * Math.PI / 8) * d, z = t.z + Math.sin(a * Math.PI / 8) * d
				if (fitted.free(x, z)) { t.x = x; t.z = z; t.r = Math.max(fitted.crown(x, z, t.r), 0.3); fitted.far++; return }
			}
			t.hidden = true
			if (fitted.inWall(t.x, t.z)) fitted.inWalls++; else fitted.onRoad++
		})
		delete fitted.free; delete fitted.inWall; delete fitted.crown // they hold the fit's road and wall grids: only the counts are kept
	}
	const drawn = trees.filter(t => !t.hidden)
	for (const t of drawn) (byForm[t.look.form] ||= []).push(t)
	const material = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.9, flatShading: true, side: THREE.DoubleSide, envMapIntensity: 0.3 })
	const group = new THREE.Group(), sets = [], tileTrees = [], TILE = 500
	const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), v = new THREE.Vector3(), c = new THREE.Color(), up = new THREE.Vector3(0, 1, 0)
	for (const [form, list] of Object.entries(byForm)) {
		const { near, far: lodGeometry, farMatrix } = formGeometry(form)
		const mesh = new THREE.InstancedMesh(near, material, list.length)
		list.forEach((t, i) => {
			const k = hash(t.x + t.z * 1.7)
			mesh.setMatrixAt(i, m.compose(v.set(t.x, 0, t.z), q.setFromAxisAngle(up, k * Math.PI * 2), s.set(t.r, t.h, t.r)))
			// young foliage is lighter and fresher, old darker; an ailing tree goes brown
			const [H, S, L] = t.look.hsl
			if (t.condition && AILING.test(t.condition)) c.setHSL(0.1, 0.35, 0.16)
			else c.setHSL(H + (k - 0.5) * 0.03, S, L * (1.3 - 0.4 * t.mature) * (0.9 + 0.2 * hash(k * 91)))
			mesh.setColorAt(i, c)
		})
		mesh.castShadow = mesh.receiveShadow = true
		// coarse 1: no far blocks per form; the far meshes of all forms are joined below, blocks included
		const set = tileInstances(mesh, { size: TILE, lodGeometry, lodDist, far, shadowDist, coarse: 1 })
		set.farMatrix = farMatrix
		sets.push(set); group.add(set.group)
		// each tile's trees, in the order of its instances (tileInstances keeps the mesh's order)
		const byTile = new Map(), tileKey = (x, z) => Math.floor(x / TILE) + ',' + Math.floor(z / TILE)
		for (const t of list) { const k = tileKey(Math.fround(t.x), Math.fround(t.z)); let a = byTile.get(k); if (!a) byTile.set(k, a = []); a.push(t) }
		for (const t of set.tiles) tileTrees.push([t.near, byTile.get(t.tx + ',' + t.tz)])
	}
	// Far off every form is the same octahedron, only scaled, and a tree is 8 triangles: each tile's far trees,
	// all forms, are baked into plain geometry (matrix, form scale, colour and the ground under the tree), and
	// all tiles are drawn as one batch (batch.mjs: a multi-draw of the tiles whose trees are far and in view).
	// The forms' own far meshes keep their LOD state but no longer draw. In the overview ~57 far draws -> 1.
	const farTiles = new Map()
	for (const st of sets) for (const t of st.tiles) {
		if (!t.lod) continue
		const k = t.tx + ',' + t.tz
		let ft = farTiles.get(k); if (!ft) farTiles.set(k, ft = { srcs: [], tx: t.tx, tz: t.tz, far: false }); ft.srcs.push([t.lod, st.farMatrix])
	}
	const farMat = material.clone() // its own: TERRAIN_OFF (the ground is baked in); the near trees' stays instanced
	farMat.defines = { TERRAIN_OFF: '' }
	const FP = UNIT_FAR.attributes.position.array, FN = UNIT_FAR.attributes.normal.array, FI = UNIT_FAR.index ? UNIT_FAR.index.array : null, FV = FP.length / 3
	const nm = new THREE.Matrix3(), p3 = new THREE.Vector3()
	let farBatch = null
	function bakeFar() {
		if (farBatch) { farBatch.removeFromParent(); farBatch.geometry.dispose() }
		const tiles = []
		for (const ft of farTiles.values()) {
			if (ft.mesh) ft.mesh.removeFromParent()
			let n = 0
			for (const [l] of ft.srcs) for (let i = 0; i < l.count; i++) { l.getMatrixAt(i, m); if (m.elements[0] || m.elements[2]) n++ } // dropped trees (a zero matrix) left out
			const pos = new Float32Array(n * FV * 3), nrm = new Float32Array(n * FV * 3), col = new Float32Array(n * FV * 3)
			const idx = new Uint32Array(n * (FI ? FI.length : FV))
			let j = 0
			for (const [l, fm] of ft.srcs) for (let i = 0; i < l.count; i++) {
				l.getMatrixAt(i, m)
				if (!m.elements[0] && !m.elements[2]) continue
				const gy = ground(m.elements[12], m.elements[14])
				m.multiply(fm); nm.getNormalMatrix(m); l.getColorAt(i, c)
				for (let k = 0; k < FV; k++) {
					const o = (j * FV + k) * 3
					p3.fromArray(FP, k * 3).applyMatrix4(m); pos[o] = p3.x; pos[o + 1] = p3.y + gy; pos[o + 2] = p3.z
					p3.fromArray(FN, k * 3).applyMatrix3(nm).normalize(); nrm[o] = p3.x; nrm[o + 1] = p3.y; nrm[o + 2] = p3.z
					col[o] = c.r; col[o + 1] = c.g; col[o + 2] = c.b
				}
				const base = j * FV, io = j * (FI ? FI.length : FV)
				if (FI) for (let k = 0; k < FI.length; k++) idx[io + k] = base + FI[k]
				else for (let k = 0; k < FV; k++) idx[io + k] = base + k
				j++
			}
			const g = new THREE.BufferGeometry()
			g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3))
			g.setIndex(new THREE.BufferAttribute(idx, 1))
			g.computeBoundingSphere()
			const mesh = new THREE.Mesh(g, farMat)
			mesh.receiveShadow = true; mesh.visible = ft.far; mesh.matrixAutoUpdate = false
			ft.mesh = mesh
			if (n) { group.add(mesh); mesh.updateMatrixWorld(true); tiles.push(mesh) } // a tile whose trees all went draws nothing
		}
		farBatch = batchTiles(tiles)[0] || null
		if (farBatch) farBatch.matrixAutoUpdate = false
	}
	bakeFar()
	function update(cam) {
		const changed = sets.reduce((ch, st) => st.update(cam) || ch, false)
		for (const ft of farTiles.values()) {
			ft.far = ft.srcs.some(([l]) => l.visible)
			for (const [l] of ft.srcs) l.visible = false
			ft.mesh.visible = ft.far
		}
		return changed
	}

	// after fitTreesToHouses edited the tiles: the trees it dropped can't be clicked, trimmed crowns have their new radius
	function refresh() {
		for (const s of sets) s.refresh()
		bakeFar() // without the dropped trees, trimmed crowns at their new size
		for (const [mesh, list] of tileTrees) {
			const e = mesh.instanceMatrix.array
			list.forEach((t, j) => { t.r = Math.hypot(e[j * 16], e[j * 16 + 2]); t.hidden = t.r === 0 })
		}
	}
	// the info card only reaches trees near enough to tell apart
	const C = 50, REACH = 250, cells = new Map(), key = (i, j) => i + ',' + j
	for (const t of drawn) { const k = key(Math.floor(t.x / C), Math.floor(t.z / C)); let a = cells.get(k); if (!a) cells.set(k, a = []); a.push(t) }
	const a = new THREE.Vector3(), b = new THREE.Vector3(), w = new THREE.Vector3()
	function at(camera, rect, cx, cy) {
		let best = null, depth = Infinity
		const p = camera.position, n = Math.ceil(REACH / C), ci = Math.floor(p.x / C), cj = Math.floor(p.z / C)
		for (let i = ci - n; i <= ci + n; i++) for (let j = cj - n; j <= cj + n; j++) for (const t of cells.get(key(i, j)) || []) {
			if (t.hidden) continue
			const g = ground(t.x, t.z), dist = Math.hypot(t.x - p.x, g + t.h / 2 - p.y, t.z - p.z)
			if (dist > REACH || dist >= depth) continue
			a.set(t.x, g, t.z); b.set(t.x, g + t.h, t.z)
			// behind the camera, tested in view space (NDC z means another thing with a reversed depth buffer)
			if (w.copy(a).applyMatrix4(camera.matrixWorldInverse).z >= 0 || w.copy(b).applyMatrix4(camera.matrixWorldInverse).z >= 0) continue
			a.project(camera); b.project(camera)
			const y0 = (1 - a.y) / 2 * rect.height + rect.top, y1 = (1 - b.y) / 2 * rect.height + rect.top, x = (a.x + b.x + 2) / 4 * rect.width + rect.left
			const half = Math.max(t.r * rect.height / (2 * dist * Math.tan(camera.fov * Math.PI / 360)), 5)
			if (Math.abs(cx - x) < half && cy > Math.min(y0, y1) - 3 && cy < Math.max(y0, y1) + 3) { best = t; depth = dist }
		}
		return best
	}
	return { group, trees, fitted, count: trees.length, at, tiles: sets.flatMap(s => s.tiles), refresh, update }
}

// the card's rows: only what the register says
export function treeCard(t) {
	const rows = [['inventory no.', t.no], ['species', [t.species.name, t.species.latin].filter(Boolean).join(' · ')], ['kind', [t.species.kind, t.species.category].filter(Boolean).join(' · ')],
		['height', t.height && t.height + ' m'], ['trunk', t.trunk && t.trunk + ' cm'], ['age', t.age ? t.age + ' years' : 'not recorded'], ['condition', t.condition]]
	return rows.filter(r => r[1])
}
