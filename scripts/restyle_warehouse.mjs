// Restyles the 3D Warehouse models (data/warehouse.json) to sit in the city's flat-coloured look.
// Their facades are mostly photos stretched once over a wall: baked sunlight and shadow, sky in the glass,
// soft detail. Each such photo is redrawn here as a few flat colours of its own (k-means in Lab at up to
// 128 px), with the photo's large-scale light taken out first, so windows, columns and arches keep their
// place and their real colours, and the photographic look goes. A photo that comes out as one colour
// becomes a plain colour (no texture). Kept as they are: tiled library materials (brick, stone, roof tiles,
// carpet patterns: the texture is the material) and cut-outs (railings, fences). The windows in a redrawn
// photo are marked in its alpha (WIN_A), for the page to light at night. Glass painted as a photo of the sky turns into a plain tint, listed in the
// model's `glass` (landmarks.mjs makes it glass).
// Writes the models in place and marks each in warehouse.json with `style: 1`; a marked model is skipped.
// The models' geometry and credits are unchanged (3D Warehouse General Model License).
// Needs @gltf-transform/{core,extensions,functions}, meshoptimizer and sharp resolvable from this file
// (e.g. run a copy from a folder where they are installed):
//   node restyle_warehouse.mjs <repoDir> [name ...]
import fs from 'fs'
import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { prune, dedup, meshopt } from '@gltf-transform/functions'
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer'
import sharp from 'sharp'

const [repo, ...only] = process.argv.slice(2)
const SKIP = new Set(['flame_towers']) // its own LED shader works on its textures
const WIN_A = 204, SIZE = 128, MAX_K = 6, MERGE = 9, APART = 22
await MeshoptDecoder.ready; await MeshoptEncoder.ready
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder })

// colour maths: sRGB <-> CIE Lab (D65)
const s2l = c => (c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
const l2s = c => Math.round(255 * Math.max(0, Math.min(1, c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055)))
function lab(r, g, b) {
	const R = s2l(r), G = s2l(g), B = s2l(b), f = t => t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116
	const x = f((0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047), y = f(0.2126 * R + 0.7152 * G + 0.0722 * B), z = f((0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883)
	return [116 * y - 16, 500 * (x - y), 200 * (y - z)]
}
function unlab([L, a, b]) {
	const fy = (L + 16) / 116, fx = fy + a / 500, fz = fy - b / 200, inv = t => t ** 3 > 0.008856 ? t ** 3 : (t - 16 / 116) / 7.787
	const X = inv(fx) * 0.95047, Y = inv(fy), Z = inv(fz) * 1.08883
	return [3.2406 * X - 1.5372 * Y - 0.4986 * Z, -0.9689 * X + 1.8758 * Y + 0.0415 * Z, 0.0557 * X - 0.204 * Y + 1.057 * Z].map(l2s)
}
const d2 = (p, q) => (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2

// a photo as a few flat colours: { raw (RGBA), W, H, colours (sRGB), share, lab }
async function posterize(buf) {
	const md = await sharp(buf).metadata()
	const W = Math.min(SIZE, md.width), H = Math.min(SIZE, md.height)
	const { data } = await sharp(buf).ensureAlpha().resize(W, H, { fit: 'fill' }).median(3).raw().toBuffer({ resolveWithObject: true })
	const n = W * H, P = new Array(n)
	for (let i = 0; i < n; i++) P[i] = lab(data[i * 4], data[i * 4 + 1], data[i * 4 + 2])
	// the photo's light (sun on one side, shade at the foot, a bright sky in the glass): the lightness's
	// trend over a fifth of the picture (a box blur) taken out, its mean kept
	const r = Math.max(2, Math.round(Math.min(W, H) / 5)), T = new Float32Array(n), B = new Float32Array(n)
	for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let s = 0, c = 0; for (let k = -r; k <= r; k++) { const xx = x + k; if (xx >= 0 && xx < W) { s += P[y * W + xx][0]; c++ } } T[y * W + x] = s / c }
	for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let s = 0, c = 0; for (let k = -r; k <= r; k++) { const yy = y + k; if (yy >= 0 && yy < H) { s += T[yy * W + x]; c++ } } B[y * W + x] = s / c }
	let mean = 0; for (let i = 0; i < n; i++) mean += P[i][0]; mean /= n
	for (let i = 0; i < n; i++) P[i][0] = Math.max(0, Math.min(100, P[i][0] - B[i] + mean))
	// k-means, seeded from the median lightness and then the farthest points; clusters closer than MERGE join
	const C = [[...P].sort((p, q) => p[0] - q[0])[n >> 1].slice()]
	while (C.length < MAX_K) {
		let best = 0, bi = 0
		for (let i = 0; i < n; i++) { let d = Infinity; for (const c of C) d = Math.min(d, d2(P[i], c)); if (d > best) { best = d; bi = i } }
		if (best < MERGE * MERGE) break
		C.push(P[bi].slice())
	}
	const lbl = new Int32Array(n)
	const assign = () => { for (let i = 0; i < n; i++) { let b = 0, bd = Infinity; for (let k = 0; k < C.length; k++) { const d = d2(P[i], C[k]); if (d < bd) { bd = d; b = k } } lbl[i] = b } }
	for (let it = 0; it < 12; it++) {
		assign()
		const S = C.map(() => [0, 0, 0, 0])
		for (let i = 0; i < n; i++) { const s = S[lbl[i]]; s[0] += P[i][0]; s[1] += P[i][1]; s[2] += P[i][2]; s[3]++ }
		for (let k = 0; k < C.length; k++) if (S[k][3]) C[k] = [S[k][0] / S[k][3], S[k][1] / S[k][3], S[k][2] / S[k][3]]
		for (let a = 0; a < C.length; a++) for (let b = a + 1; b < C.length; b++) if (d2(C[a], C[b]) < MERGE * MERGE) {
			const wa = S[a][3], wb = S[b][3]
			C[a] = C[a].map((v, j) => (v * wa + C[b][j] * wb) / Math.max(wa + wb, 1)); S[a][3] = wa + wb
			C.splice(b, 1); S.splice(b, 1); b--
		}
	}
	assign()
	// shades close to the wall's own (weathering, uneven light) join the wall: what stays is what reads as a
	// different thing from afar (windows, doors, dark or white trim)
	{
		const cnt = C.map(() => 0); for (let i = 0; i < n; i++) cnt[lbl[i]]++
		const wall = cnt.indexOf(Math.max(...cnt)), to = C.map((c, k) => k === wall || d2(c, C[wall]) >= APART * APART ? k : wall)
		for (let i = 0; i < n; i++) lbl[i] = to[lbl[i]]
	}
	// specks (a cluster's lone pixels) take their neighbours' majority
	for (let pass = 0; pass < 3; pass++) for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
		const i = y * W + x, cnt = new Map()
		for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { if (!dx && !dy) continue; const xx = x + dx, yy = y + dy; if (xx >= 0 && yy >= 0 && xx < W && yy < H) { const l = lbl[yy * W + xx]; cnt.set(l, (cnt.get(l) || 0) + 1) } }
		if ((cnt.get(lbl[i]) || 0) < 2) { let bl = lbl[i], bc = 0; for (const [l, c] of cnt) if (c > bc) { bc = c; bl = l } lbl[i] = bl }
	}
	const share = C.map(() => 0); for (let i = 0; i < n; i++) share[lbl[i]] += 1 / n
	// the windows: a colour well darker than the wall, or glass (bluish and not light); the wall itself only
	// when it is glass (a curtain wall). Marked with alpha WIN_A, which the page lights at night (glb.mjs cityLike)
	const wall = share.indexOf(Math.max(...share))
	const glassy = c => c[2] < -6 && c[0] < 60
	const win = C.map((c, k) => k === wall ? glassy(c) && c[0] < 50 : (c[0] < C[wall][0] - 12 && c[0] < 62) || glassy(c))
	const rgb = C.map(unlab), raw = Buffer.alloc(n * 4)
	for (let i = 0; i < n; i++) { const c = rgb[lbl[i]]; raw[i * 4] = c[0]; raw[i * 4 + 1] = c[1]; raw[i * 4 + 2] = c[2]; raw[i * 4 + 3] = data[i * 4 + 3] === 255 && win[lbl[i]] ? WIN_A : data[i * 4 + 3] }
	return { raw, W, H, colours: rgb, share, lab: C, win }
}

// per material: area (m², in the model's own units: metres), uv extent, the texture's alpha
function survey(root) {
	const out = new Map()
	for (const node of root.listNodes()) {
		const mesh = node.getMesh(); if (!mesh) continue
		const M = node.getWorldMatrix(), tw = v => [M[0] * v[0] + M[4] * v[1] + M[8] * v[2] + M[12], M[1] * v[0] + M[5] * v[1] + M[9] * v[2] + M[13], M[2] * v[0] + M[6] * v[1] + M[10] * v[2] + M[14]]
		for (const p of mesh.listPrimitives()) {
			const mat = p.getMaterial(); if (!mat) continue
			let e = out.get(mat); if (!e) out.set(mat, e = { area: 0, uv: [Infinity, Infinity, -Infinity, -Infinity] })
			const P = p.getAttribute('POSITION'), UV = p.getAttribute('TEXCOORD_0'), ix = p.getIndices(), n = ix ? ix.getCount() : P.getCount()
			const a = [0, 0, 0], b = [0, 0, 0], c = [0, 0, 0]
			for (let t = 0; t + 2 < n; t += 3) {
				const [i, j, k] = [0, 1, 2].map(q => ix ? ix.getScalar(t + q) : t + q)
				const A = tw(P.getElement(i, a)), B = tw(P.getElement(j, b)), Cc = tw(P.getElement(k, c))
				const u = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], w = [Cc[0] - A[0], Cc[1] - A[1], Cc[2] - A[2]]
				e.area += Math.hypot(u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]) / 2
			}
			if (UV) { const q = [0, 0]; for (let i = 0; i < UV.getCount(); i++) { UV.getElement(i, q); e.uv[0] = Math.min(e.uv[0], q[0]); e.uv[1] = Math.min(e.uv[1], q[1]); e.uv[2] = Math.max(e.uv[2], q[0]); e.uv[3] = Math.max(e.uv[3], q[1]) } }
		}
	}
	return out
}

const GLASSY = /glass|translucent|reflect|mirror|стекл|şüş|sky/i
const wh = JSON.parse(fs.readFileSync(`${repo}/data/warehouse.json`, 'utf8'))
const tally = { posterized: 0, plain: 0, glass: 0, tiled: 0, cutout: 0, blend: 0 }
for (const w of wh.models) {
	if (w.style || SKIP.has(w.name) || (only.length && !only.includes(w.name))) continue
	const file = `${repo}/${w.file}`, before = fs.statSync(file).size
	const doc = await io.read(file), root = doc.getRoot(), info = survey(root)
	const glass = new Set(w.glass || []), done = new Map() // a texture shared by materials is redrawn once
	for (const [mat, e] of info) {
		const tex = mat.getBaseColorTexture(); if (!tex) continue
		const img = Buffer.from(tex.getImage()), st = await sharp(img).stats()
		const alpha = st.channels[3] ? st.channels[3].mean : 255
		const span = Math.max(e.uv[2] - e.uv[0], e.uv[3] - e.uv[1])
		if (alpha < 250) { tally.cutout++; continue }
		// glass drawn as a photo of the sky: a plain tint (its mean, a little darker: the sky in it was the light)
		if (GLASSY.test(mat.getName())) {
			const f = mat.getBaseColorFactor(), m = st.channels.slice(0, 3).map(c => s2l(c.mean) * 0.8)
			mat.setBaseColorTexture(null).setBaseColorFactor([f[0] * m[0], f[1] * m[1], f[2] * m[2], f[3]])
			glass.add(mat.getName()); tally.glass++; continue
		}
		if (span > 1.5) { tally.tiled++; continue }
		let p = done.get(tex)
		if (!p) done.set(tex, p = await posterize(img))
		const top = Math.max(...p.share)
		if ((top > 0.97 || p.colours.length === 1) && !p.win[p.share.indexOf(top)]) { // one colour: no texture
			const c = p.colours[p.share.indexOf(top)].map(s2l), f = mat.getBaseColorFactor()
			mat.setBaseColorTexture(null).setBaseColorFactor([f[0] * c[0], f[1] * c[1], f[2] * c[2], f[3]])
			tally.plain++; continue
		}
		if (mat.getAlphaMode() === 'BLEND') { tally.blend++; continue } // a see-through material would show its windows through
		if (!p.png) p.png = await sharp(p.raw, { raw: { width: p.W, height: p.H, channels: 4 } }).webp({ lossless: true }).toBuffer()
		tex.setImage(p.png).setMimeType('image/webp')
		tally.posterized++
	}
	await doc.transform(prune(), dedup(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }))
	await io.write(file, doc)
	w.style = 1
	if (glass.size) w.glass = [...glass]
	console.log(w.name, (before / 1024).toFixed(0), '->', (fs.statSync(file).size / 1024).toFixed(0), 'KB')
}
fs.writeFileSync(`${repo}/data/warehouse.json`, JSON.stringify(wh))
console.log(tally)
