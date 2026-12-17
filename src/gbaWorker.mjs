// The GlobalBuildingAtlas houses, fetched, parsed and built into tiles off the page's main thread:
// ~175k footprints take the page ~0.8 s to build, a freeze just after the city first draws.
// Messages in: { fetch: url } (start downloading at once), then { proj, terrain, pitched } (build).
// Message out: buildGbaTiles' { houses, near, far } with every array transferred, or null if the file failed.
import { buildGbaTiles } from './gbaCore.mjs?v=5'
import { fetchGba } from './packed.mjs?v=1'
import { makeGround } from './groundSample.mjs?v=1'
import { makePalette, Rgb } from './palette.mjs?v=5'

let doc = null
onmessage = async ({ data: m }) => {
	if (m.fetch) { doc = fetchGba(m.fetch); return } // the binary file, or the JSON (packed.mjs)
	const d = await doc
	if (!d) { postMessage(null); return }
	const { KX, KY, LON0, LAT0 } = m.proj
	const proj = (lon, lat) => [(lon - LON0) * KX, -(lat - LAT0) * KY] // as the page's
	const ground = m.terrain ? makeGround(m.terrain.grid, m.terrain.data) : () => 0
	const r = buildGbaTiles(d, proj, ground, makePalette(Rgb), m.pitched)
	const transfer = [r.houses.h, r.houses.start, r.houses.xz, r.houses.base, r.houses.foot].map(a => a.buffer)
	for (const t of [...r.near, ...r.far]) {
		if (t.index) transfer.push(t.index.buffer)
		for (const [, a] of t.attributes) transfer.push(a.array.buffer)
	}
	postMessage(r, transfer)
}
