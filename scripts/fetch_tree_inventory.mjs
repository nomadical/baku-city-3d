// The Greenery Inventory register (agac.az, Ministry of Ecology and Natural Resources / IDEA) for the
// rendered city: every registered tree's position in one request, then each tree's record (species, height,
// trunk, age, condition), from the centre outwards. The server allows 120 requests a minute; this keeps to
// ~100, so the ~71k records take about 12 hours. Safe to stop and rerun: it carries on where it left off.
// Cached in raw/agac/ (points.json, details.jsonl); build_tree_inventory.mjs turns that into data/.
// Usage: node scripts/fetch_tree_inventory.mjs [--points]   (--points: refresh the positions first)
import fs from 'node:fs'

const API = 'https://api-yias-reis.etsn.az/api', DIR = 'raw/agac', GAP = 600
const BOX = { lon0: 49.745, lon1: 50.026, lat0: 40.323, lat1: 40.545 } // build_trees.mjs: the rendered city
const CENTRE = [49.8367, 40.3708]
const HEAD = { Accept: 'application/json', 'Accept-Language': 'en', 'User-Agent': 'tree-inventory-fetch/1.0' }
const sleep = ms => new Promise(r => setTimeout(r, ms))
fs.mkdirSync(DIR, { recursive: true })

const PTS = DIR + '/points.json', OUT = DIR + '/details.jsonl'
if (!fs.existsSync(PTS) || process.argv.includes('--points')) {
	const res = await fetch(API + '/map-points?inventory_type=yasilliqlar', { headers: { 'User-Agent': HEAD['User-Agent'] } })
	if (!res.ok) throw new Error('map-points: ' + res.status)
	const seen = new Map(); let total = 0, done = false
	for (const line of (await res.text()).split('\n')) {
		if (line.startsWith('event: done')) done = true
		if (!line.startsWith('data:')) continue
		for (const f of JSON.parse(line.slice(5)).features || []) {
			total++
			const [lon, lat] = f.geometry.coordinates
			if (f.type === 'greenery' && lon >= BOX.lon0 && lon <= BOX.lon1 && lat >= BOX.lat0 && lat <= BOX.lat1) seen.set(f.properties.ic, [f.properties.ic, lon, lat])
		}
	}
	if (!done) throw new Error('map-points: the stream was cut short')
	const d = p => Math.hypot((p[1] - CENTRE[0]) * 0.762, p[2] - CENTRE[1])
	fs.writeFileSync(PTS, JSON.stringify([...seen.values()].sort((a, b) => d(a) - d(b))))
	console.log(`${total} points, ${seen.size} in the city`)
}

const points = JSON.parse(fs.readFileSync(PTS)), have = new Set()
if (fs.existsSync(OUT)) for (const l of fs.readFileSync(OUT, 'utf8').split('\n')) try { have.add(JSON.parse(l).no) } catch { /* a line cut off by a stop */ }
const todo = points.filter(p => !have.has(p[0]))
console.log(`${have.size} records cached, ${todo.length} to fetch`)
if (fs.existsSync(OUT) && have.size) fs.appendFileSync(OUT, '\n')
let n = 0, fails = 0
for (const [no] of todo) {
	const t0 = Date.now()
	for (let tries = 0; ; tries++) {
		let res = null, body = null
		try { res = await fetch(`${API}/detail/${encodeURIComponent(no)}?inventory_type=greenery`, { headers: HEAD, signal: AbortSignal.timeout(30000) }); if (res.ok) body = await res.json() } catch { /* network: retried below */ }
		if (body) {
			const s = body.specifications || {}
			fs.appendFileSync(OUT, JSON.stringify({ no, kind: body.metaData?.title, name: body.name?.head, latin: body.name?.body, category: body.categories?.[0]?.name, status: body.status?.name, height: s.height, trunk: s.trunk_diameter, age: s.age, condition: s.health_status, monument: body.is_natural_monument || undefined, checked: body.dates?.last_check_date }) + '\n')
			fails = 0
			break
		}
		if (res?.status === 404) { fs.appendFileSync(OUT, JSON.stringify({ no, gone: true }) + '\n'); break }
		if (res && [401, 403].includes(res.status)) throw new Error(`refused (${res.status}): stopping`)
		if (++fails > 20) throw new Error('20 failures in a row: stopping, rerun later')
		await sleep(Math.max(Number(res?.headers.get('retry-after')) * 1000 || 0, Math.min(5000 * 2 ** tries, 300000)))
	}
	if (++n % 500 === 0) console.log(`${have.size + n} / ${points.length}`)
	await sleep(Math.max(GAP - (Date.now() - t0), 0))
}
console.log('done')
