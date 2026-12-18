// The streets off the main thread: their near and far geometry (streetsCore.streetArrays) is ~4 s of the
// start-up and needs only data, so it is built here from the first moment, while the page builds the rest.
// The roads and the Old City wall are read here (the page reads them too: the second request comes from
// the cache), the bridges' profiles worked out again (elevationCore). Then, once the page has sent the
// terrain, both versions are draped here too (drapeCore: what terrain.drapeFine does on the page).
// Messages in: { roadsUrl, detailUrl, LON0, LAT0, KX, KY, far }, then { terrain: { on, grid, data, tol, farTol } }.
// The answer: { near, far, draped }, each version { asphalt, pave } typed arrays for streets.streetMeshes,
// or { error }.
import { fetchJSON } from './packed.mjs?v=1'
import { streetArrays } from './streetsCore.mjs?v=1'
import { elevationProfiles } from './elevationCore.mjs?v=1'
import { makeGround } from './groundSample.mjs?v=1'
import { curvature, tessellateArrays } from './drapeCore.mjs?v=1'

const buffers = a => [a.pos.buffer, a.idx.buffer, ...Object.values(a.attrs).map(([x]) => x.buffer)]
let gotTerrain
const terrain = new Promise(res => { gotTerrain = res })

// one ribbon set split where the ground curves, in place
function drape(a, t, tol) {
	const plain = { attributes: { position: { array: a.pos, itemSize: 3 }, ...Object.fromEntries(Object.entries(a.attrs).map(([n, [arr, s]]) => [n, { array: arr, itemSize: s }])) }, index: a.idx }
	const r = tessellateArrays(plain, null, t.ground, t.grid, t.K, tol, 2, false)
	if (!r) return
	a.pos = r.attributes.position.array; a.idx = r.index
	for (const n of Object.keys(a.attrs)) a.attrs[n] = [r.attributes[n].array, a.attrs[n][1]]
}

self.onmessage = async ({ data: m }) => {
	if (m.terrain) { gotTerrain(m.terrain); return }
	try {
		const [doc, detail] = await Promise.all([
			fetchJSON(m.roadsUrl),
			fetch(m.detailUrl).then(r => r.ok ? r.json() : {}).catch(() => ({})),
		])
		if (!doc) throw new Error('roads failed to load')
		const w = (detail.walls || []).find(w => w.k === 'fortress')
		if (w) doc.oldCity = [...w.p, w.p[0]]
		const proj = (lon, lat) => [(lon - m.LON0) * m.KX, -(lat - m.LAT0) * m.KY]
		const elev = elevationProfiles(doc, proj)
		const near = streetArrays(doc, proj, elev), far = m.far ? streetArrays(doc, proj, elev, { far: true }) : null
		const t = await terrain
		if (t.on) {
			const T = { grid: t.grid, ground: makeGround(t.grid, t.data), K: curvature(t) }
			for (const a of [near.asphalt, near.pave]) drape(a, T, t.tol)
			if (far) for (const a of [far.asphalt, far.pave]) drape(a, T, t.farTol)
		}
		self.postMessage({ near, far, draped: !!t.on }, [...buffers(near.asphalt), ...buffers(near.pave), ...(far ? [...buffers(far.asphalt), ...buffers(far.pave)] : [])])
	} catch (e) {
		self.postMessage({ error: String(e && e.stack || e) })
	}
}
