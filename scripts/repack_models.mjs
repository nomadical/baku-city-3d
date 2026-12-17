// Repacks the downloaded models (data/models/wh_*.glb) smaller for the wire, without changing what the
// page draws: each texture goes to the size the page's texture arrays would scale it to anyway (glb.mjs
// atlasModel: the power of two at or below its larger side, 64 to 512 px) and is re-encoded as WebP; the
// geometry gets meshopt's 'high' level (filtered normals and texture coordinates). The Flame Towers keep
// their textures (they are not put in arrays). Writes in place; only a file that got smaller is replaced.
// Needs @gltf-transform/{core,extensions,functions}, meshoptimizer and sharp resolvable from this file
// (e.g. run a copy from a folder where they are installed):
//   node repack_models.mjs <repoDir> [name ...]
import fs from 'fs'
import path from 'path'
import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { meshopt } from '@gltf-transform/functions'
import { MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer'
import sharp from 'sharp'

const [repo, ...only] = process.argv.slice(2)
await MeshoptEncoder.ready; await MeshoptDecoder.ready
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder })
const dir = path.join(repo, 'data/models')
const KEEP_TEXTURES = new Set(['wh_flame_towers.glb'])
const pow2 = n => [512, 256, 128, 64].find(s => s <= n) ?? 64

let before = 0, after = 0
for (const f of fs.readdirSync(dir).filter(f => /^wh_.*\.glb$/.test(f)).sort()) {
	if (only.length && !only.some(n => f.includes(n))) continue
	const file = path.join(dir, f), old = fs.statSync(file).size
	const doc = await io.read(file)
	if (!KEEP_TEXTURES.has(f)) for (const t of doc.getRoot().listTextures()) {
		const img = t.getImage(); if (!img) continue
		const meta = await sharp(img).metadata()
		const S = pow2(Math.max(meta.width, meta.height))
		// each side to a power of two no larger than S (the page squares it into the array layer anyway)
		const w = Math.min(S, pow2(meta.width)), h = Math.min(S, pow2(meta.height))
		const out = await sharp(img).resize(w, h, { fit: 'fill' }).webp({ quality: 80, alphaQuality: 90, effort: 6 }).toBuffer()
		t.setImage(out).setMimeType('image/webp')
	}
	await doc.transform(meshopt({ encoder: MeshoptEncoder, level: 'high' }))
	const buf = await io.writeBinary(doc)
	before += old
	if (buf.length < old) { fs.writeFileSync(file, buf); after += buf.length } else after += old
	console.log(f.padEnd(48), (old / 1024).toFixed(0).padStart(6), '->', (Math.min(old, buf.length) / 1024).toFixed(0).padStart(6), 'KB')
}
console.log(`total ${(before / 1e6).toFixed(1)} -> ${(after / 1e6).toFixed(1)} MB`)
