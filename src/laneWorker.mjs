// Bus lanes off the main thread: busSim.attachLanes is ~2-3 s of the start-up, and needs only data, so it runs
// here while the page builds the streets, trees and the rest. The page sends the roads with their widths
// worked out (streets.mjs needs three.js, which a worker can't import by name) and the projection;
// the routes are read again here (the page's request has just filled the cache). The answer: per route
// direction, in buildNetwork's order, its lane (flat lon, lat), laneD and under, for the page's own network.
import { buildNetwork, attachLanes } from './busSim.mjs?v=17'
import { junctionAsphalt } from './gores.mjs?v=4'

const json = url => fetch(url).then(r => r.ok ? r.json() : Promise.reject(new Error(url + ' ' + r.status)))

self.onmessage = async ({ data: m }) => {
	try {
		const routes = await json(m.routesUrl).catch(() => json(m.routesFallback)).catch(() => ({ routes: [] }))
		const net = buildNetwork(routes)
		const proj = (lon, lat) => [(lon - m.LON0) * m.KX, -(lat - m.LAT0) * m.KY]
		const hw = r => r.hw, lo = r => r.lo
		const areas = junctionAsphalt(m.roads.filter(r => r.p.length > 1 && !r.elevated), proj, hw, m.minor, lo)
		const ratio = attachLanes(net, [...m.roads.map(r => ({ p: r.p, hw: r.hw, lo: r.lo })), ...m.minor.map(w => ({ p: w.p, hw: 2.2 }))], proj, { tunnels: m.tunnels, areas })
		const dirs = [], transfer = []
		for (const route of net.routes) for (const dir of route.dirs) {
			if (!dir.lane) { dirs.push(null); continue }
			const lane = new Float64Array(dir.lane.length * 2), laneD = Float64Array.from(dir.laneD)
			dir.lane.forEach(([lon, lat], i) => { lane[i * 2] = lon; lane[i * 2 + 1] = lat })
			dirs.push({ id: route.id, n: dir.pts.length, lane, laneD, under: dir.under || null })
			transfer.push(lane.buffer, laneD.buffer)
		}
		self.postMessage({ ratio, dirs }, transfer)
	} catch (e) {
		self.postMessage({ error: String(e?.stack || e) })
	}
}
