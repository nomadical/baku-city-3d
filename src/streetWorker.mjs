// The streets off the main thread: their near and far geometry (streetsCore.streetArrays) is ~4 s of the
// start-up and needs only data, so it is built here from the first moment, while the page builds the rest.
// The roads and the Old City wall are read here (the page reads them too: the second request comes from
// the cache), the bridges' profiles worked out again (elevationCore). The answer: { near, far }, each
// { asphalt, pave } typed arrays for streets.streetMeshes, or { error }.
import { fetchJSON } from './packed.mjs?v=1'
import { streetArrays } from './streetsCore.mjs?v=1'
import { elevationProfiles } from './elevationCore.mjs?v=1'

const buffers = a => [a.pos.buffer, a.idx.buffer, ...Object.values(a.attrs).map(([x]) => x.buffer)]

self.onmessage = async ({ data: m }) => {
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
		self.postMessage({ near, far }, [...buffers(near.asphalt), ...buffers(near.pave), ...(far ? [...buffers(far.asphalt), ...buffers(far.pave)] : [])])
	} catch (e) {
		self.postMessage({ error: String(e && e.stack || e) })
	}
}
