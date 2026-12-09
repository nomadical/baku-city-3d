// busSim.mjs — turn baku_routes_full.json into live-looking bus positions.
//
// No live feed, no auth. Motion is derived from each route's road geometry
// and its real end-to-end travel time (durationMin). Position is a pure
// function of the wall clock, so every viewer computes the same thing and
// there is no state to keep — the "running in real time" effect for free.
//
//   import { buildNetwork, busesAt } from './busSim.mjs'
//   const net = buildNetwork(JSON.parse(fs.readFileSync('baku_routes_full.json')))
//   const buses = busesAt(net, new Date(), { headwayMin: 8 })
//   // -> [{ id, route, direction, destination, lon, lat, bearing, progress }, ...]

const DEG = Math.PI / 180
const EARTH_R = 6371000 // metres

// metres between two [lon, lat] points
function haversine(a, b) {
	const dLat = (b[1] - a[1]) * DEG
	const dLon = (b[0] - a[0]) * DEG
	const la1 = a[1] * DEG
	const la2 = b[1] * DEG
	const h = Math.sin(dLat / 2) ** 2 + Math.cos(la1) * Math.cos(la2) * Math.sin(dLon / 2) ** 2
	return 2 * EARTH_R * Math.asin(Math.sqrt(h))
}

// compass bearing a -> b, degrees 0..360 (0 = north)
function bearing(a, b) {
	const la1 = a[1] * DEG
	const la2 = b[1] * DEG
	const dLon = (b[0] - a[0]) * DEG
	const y = Math.sin(dLon) * Math.cos(la2)
	const x = Math.cos(la1) * Math.sin(la2) - Math.sin(la1) * Math.cos(la2) * Math.cos(dLon)
	return (Math.atan2(y, x) / DEG + 360) % 360
}

// stable 0..1 hash of a string, used to desynchronise routes from each other
function hash01(s) {
	let h = 2166136261
	for (let i = 0; i < s.length; i++) {
		h ^= s.charCodeAt(i)
		h = Math.imul(h, 16777619)
	}
	return ((h >>> 0) % 100000) / 100000
}

// Fix the source's occasional [lat,lon] swaps. Baku lon≈49.6..50.3, lat≈40.2..40.7;
// the ranges don't overlap, so a swapped point is unambiguous. Returns null if neither
// orientation lands in Baku (a truly bad point, to be dropped).
function normalizePoint(p) {
	const inLon = v => v > 49.4 && v < 50.5
	const inLat = v => v > 40.0 && v < 40.9
	if (inLon(p[0]) && inLat(p[1])) return p
	if (inLon(p[1]) && inLat(p[0])) return [p[1], p[0]]
	return null
}

// Distance (metres) along a polyline of the nearest point to p, or null if the
// nearest approach is farther than `maxOff` m (so a stop on the other direction's
// path is ignored). Uses a local equirectangular projection — fine at city scale.
function projectDistance(pts, cum, p, maxOff = 90) {
	const lat0 = p[1] * DEG
	const kx = Math.cos(lat0) * 111320
	const ky = 110540
	const px = p[0] * kx
	const py = p[1] * ky
	let best = Infinity
	let bestDist = null
	for (let i = 1; i < pts.length; i++) {
		const ax = pts[i - 1][0] * kx, ay = pts[i - 1][1] * ky
		const bx = pts[i][0] * kx, by = pts[i][1] * ky
		const dx = bx - ax, dy = by - ay
		const L2 = dx * dx + dy * dy || 1
		let t = ((px - ax) * dx + (py - ay) * dy) / L2
		t = Math.min(1, Math.max(0, t))
		const cx = ax + dx * t, cy = ay + dy * t
		const off = Math.hypot(px - cx, py - cy)
		if (off < best) {
			best = off
			bestDist = cum[i - 1] + t * (cum[i] - cum[i - 1])
		}
	}
	return best <= maxOff ? bestDist : null
}

// Build a piecewise time->distance schedule that halts at each stop for `dwellSec`.
// The dwell is absorbed into durSec (moving speed rises to compensate), so the
// bus still completes the route in exactly durSec and headway logic is unchanged.
function buildSchedule(dir, durSec, dwellSec) {
	const stops = dir.stopDists
	if (!stops || !stops.length || dwellSec <= 0) return null
	const D = dir.total
	const n = stops.length
	let dwell = dwellSec
	let moving = durSec - n * dwell
	// if stops would eat the whole trip, cap total dwell at 55% of it
	if (moving < durSec * 0.45) {
		dwell = (durSec * 0.55) / n
		moving = durSec - n * dwell
	}
	const v = D / moving // metres per second while moving
	const ts = [0]
	const ds = [0]
	let t = 0
	let prev = 0
	for (const sd of stops) {
		t += (sd - prev) / v
		ts.push(t); ds.push(sd) // arrive at stop
		t += dwell
		ts.push(t); ds.push(sd) // depart after dwelling
		prev = sd
	}
	t += (D - prev) / v
	ts.push(t); ds.push(D)
	return { ts, ds }
}

// Precompute per-direction cumulative distance so a fraction [0,1] maps to a point.
export function buildNetwork(data, { urbanKmh = 18, dwellSec = 12 } = {}) {
	const routes = []
	for (const r of data.routes || []) {
		const dirs = []
		for (const d of r.directions || []) {
			const pts = (d.geometry || []).map(normalizePoint).filter(Boolean)
			if (pts.length < 2) continue
			const cum = [0]
			for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + haversine(pts[i - 1], pts[i]))
			const total = cum[cum.length - 1]
			if (total <= 0) continue
			// The source's per-stop distance field is broken (it repeats the route total),
			// so locate each stop by projecting its coordinates onto this direction's path.
			let stopDists = []
			for (const s of r.stops || []) {
				if (s.direction !== d.direction || s.lon == null) continue
				const dAlong = projectDistance(pts, cum, [s.lon, s.lat])
				if (dAlong != null && dAlong > 30 && dAlong < total - 30) stopDists.push(dAlong)
			}
			stopDists.sort((a, b) => a - b)
			// merge stops closer than 40 m (duplicates / both-platform entries)
			stopDists = stopDists.filter((d, i) => i === 0 || d - stopDists[i - 1] > 40)
			dirs.push({ direction: d.direction, destination: d.destination, pts, cum, total, stopDists })
		}
		if (!dirs.length) continue
		// real travel time if present, else derive from length at an urban average
		let durSec = (r.durationMin || 0) * 60
		if (!durSec) {
			const km = r.lengthKm || dirs[0].total / 1000
			durSec = (km / urbanKmh) * 3600
		}
		for (const dir of dirs) dir.sched = buildSchedule(dir, durSec, dwellSec)
		routes.push({ id: r.id, number: r.number, from: r.from, to: r.to, durSec, dirs, phase: hash01(String(r.number)) })
	}
	return { routes }
}

// distance travelled (metres) at `elapsed` seconds into a trip that departed at epoch `depSec`.
// Without signals it follows the dwell schedule; with them it walks the stops and stop lines in
// order, waiting out each red (or amber) light it reaches. The lights are a pure function of the
// clock too, so every viewer still sees the same buses.
function distanceAtElapsed(dir, elapsed, durSec, depSec) {
	if (dir.plan) return walkPlan(dir, elapsed, depSec)
	const s = dir.sched
	if (!s) return (elapsed / durSec) * dir.total
	const { ts, ds } = s
	if (elapsed <= 0) return 0
	if (elapsed >= ts[ts.length - 1]) return ds[ds.length - 1]
	let lo = 1
	let hi = ts.length - 1
	while (lo < hi) {
		const mid = (lo + hi) >> 1
		if (ts[mid] < elapsed) lo = mid + 1
		else hi = mid
	}
	const i = lo
	const dt = ts[i] - ts[i - 1] || 1
	const t = (elapsed - ts[i - 1]) / dt
	return ds[i - 1] + (ds[i] - ds[i - 1]) * t
}

function walkPlan(dir, elapsed, depSec) {
	const { v, dwell, events, cycle, green } = dir.plan
	let t = 0, pos = 0
	for (const e of events) {
		const dt = (e.d - pos) / v
		if (t + dt >= elapsed) return pos + (elapsed - t) * v
		t += dt; pos = e.d
		let wait = dwell
		if (e.phase != null) {
			const c = (((depSec + t + e.phase) % cycle) + cycle) % cycle
			wait = c < green ? 0 : cycle - c
		}
		if (t + wait >= elapsed) return pos
		t += wait
	}
	return Math.min(dir.total, pos + (elapsed - t) * v)
}

// Make buses obey traffic lights. `nodes`: Map of signal node key "lon,lat" -> [{ d: [dx, dz]
// unit direction of travel in projected space, phase, back: m from the node to the stop line }];
// green while (clock + phase) mod cycle < green. Rebuilds each direction's plan: the expected red
// wait is taken out of the moving time, so trips still last about durSec.
export function attachSignals(network, nodes, proj, { cycle = 60, green = 27, busHalf = 7, dwellSec = 12 } = {}) {
	const expWait = ((cycle - green) ** 2) / (2 * cycle) // mean wait for a uniformly timed arrival
	// signals in a 25 m grid; a path picks up each one it passes within 8 m of (the AYNA geometry
	// does not share OSM's nodes, so match by distance, not by key)
	const CELL = 25, NEAR = 8, grid = new Map()
	for (const [k, app] of nodes) {
		const [x, z] = proj(...k.split(',').map(Number))
		const g = Math.floor(x / CELL) + ',' + Math.floor(z / CELL)
		if (!grid.has(g)) grid.set(g, [])
		grid.get(g).push({ x, z, app })
	}
	let lights = 0
	for (const route of network.routes) for (const dir of route.dirs) {
		const sigs = [], P = dir.pts.map(p => proj(p[0], p[1])), seen = new Map()
		for (let i = 1; i < P.length; i++) {
			const [ax, az] = P[i - 1], [bx, bz] = P[i]
			const dx = bx - ax, dz = bz - az, l = Math.hypot(dx, dz)
			if (l < 0.01) continue
			const ux = dx / l, uz = dz / l
			for (let gx = Math.floor((Math.min(ax, bx) - NEAR) / CELL); gx <= Math.floor((Math.max(ax, bx) + NEAR) / CELL); gx++)
				for (let gz = Math.floor((Math.min(az, bz) - NEAR) / CELL); gz <= Math.floor((Math.max(az, bz) + NEAR) / CELL); gz++)
					for (const n of grid.get(gx + ',' + gz) || []) {
						const t = Math.max(0, Math.min(l, (n.x - ax) * ux + (n.z - az) * uz))
						if (Math.hypot(ax + ux * t - n.x, az + uz * t - n.z) > NEAR) continue
						const along = dir.cum[i - 1] + (t / l) * (dir.cum[i] - dir.cum[i - 1])
						if (along - (seen.get(n) ?? -1e9) < 40) continue // same node from the next segment
						seen.set(n, along)
						let best = null, bestDot = 0.7
						for (const a of n.app) {
							const dot = a.d[0] * ux + a.d[1] * uz
							if (dot > bestDot) { bestDot = dot; best = a }
						}
						if (!best) continue
						const d = along - best.back - busHalf
						if (d > 0 && d < dir.total - 1) sigs.push({ d, phase: best.phase })
					}
		}
		if (!sigs.length) continue
		lights += sigs.length
		const stops = dir.stopDists || []
		let dwell = dwellSec
		let moving = route.durSec - stops.length * dwell - sigs.length * expWait
		if (moving < route.durSec * 0.45) {
			dwell = Math.max(0, (route.durSec * 0.55 - sigs.length * expWait) / (stops.length || 1))
			moving = Math.max(route.durSec * 0.45, route.durSec - stops.length * dwell - sigs.length * expWait)
		}
		const events = [...stops.map(d => ({ d })), ...sigs].sort((a, b) => a.d - b.d)
		dir.plan = { v: dir.total / moving, dwell, events, cycle, green }
	}
	return lights
}

// position + heading at fraction `frac` along one direction's polyline
function positionAlong(dir, frac) {
	const target = Math.min(1, Math.max(0, frac)) * dir.total
	const { cum, pts } = dir
	let lo = 1
	let hi = cum.length - 1
	while (lo < hi) {
		const mid = (lo + hi) >> 1
		if (cum[mid] < target) lo = mid + 1
		else hi = mid
	}
	const i = lo
	const segLen = cum[i] - cum[i - 1] || 1
	const t = (target - cum[i - 1]) / segLen
	const a = pts[i - 1]
	const b = pts[i]
	return { lon: a[0] + (b[0] - a[0]) * t, lat: a[1] + (b[1] - a[1]) * t, bearing: bearing(a, b) }
}

// Active buses on one route at epoch seconds `nowSec`.
// Buses depart every `headway` seconds; a bus lives for the route's durSec.
// keep(route, departureSec, k): optional filter applied per trip at departure, so thinning the
// timetable never removes a bus mid-route.
export function busesForRoute(route, nowSec, headwayMin, keep) {
	const headway = headwayMin * 60
	const out = []
	route.dirs.forEach((dir, di) => {
		// offset each direction, plus a per-route phase, so nothing departs in lockstep
		const phase = (route.phase + di / route.dirs.length) * headway
		// a bus held at red lights may run past durSec: give it slack, and retire it at the terminus
		const life = dir.plan ? route.durSec * 1.2 : route.durSec
		const kMin = Math.ceil((nowSec - phase - life) / headway)
		const kMax = Math.floor((nowSec - phase) / headway)
		for (let k = kMin; k <= kMax; k++) {
			const elapsed = nowSec - (k * headway + phase)
			if (elapsed < 0 || elapsed >= life) continue
			if (keep && !keep(route, k * headway + phase, k)) continue
			const dist = distanceAtElapsed(dir, elapsed, route.durSec, k * headway + phase)
			if (dir.plan && elapsed >= route.durSec && dist >= dir.total) continue
			const frac = dist / dir.total
			const p = positionAlong(dir, frac)
			out.push({
				id: `${route.number}:${dir.direction}:${k}`,
				route: route.number,
				direction: dir.direction,
				destination: dir.destination,
				lon: p.lon,
				lat: p.lat,
				bearing: p.bearing,
				progress: frac,
				dist, // metres along `path`; with path, lets a renderer draw the road behind the bus
				path: dir
			})
		}
	})
	return out
}

// All active buses across the network at `date`.
// opts.headwayMin: number, or (route) => number for per-route frequency.
export function busesAt(network, date = new Date(), opts = {}) {
	const nowSec = date.getTime() / 1000
	const hw = opts.headwayMin ?? 10
	const all = []
	for (const r of network.routes) {
		const headwayMin = typeof hw === 'function' ? hw(r) : hw
		const buses = busesForRoute(r, nowSec, headwayMin, opts.keep)
		for (const b of buses) all.push(b)
	}
	return all
}

// --- demo / self-test: `node busSim.mjs path/to/baku_routes_full.json` ---
if (typeof process !== 'undefined' && process.argv?.[1] && import.meta.url === `file://${process.argv[1]}`) {
	const fs = await import('node:fs')
	const path = process.argv[2] || new URL('./baku_routes_full.json', import.meta.url).pathname
	const net = buildNetwork(JSON.parse(fs.readFileSync(path, 'utf8')))
	const now = new Date()
	const buses = busesAt(net, now, { headwayMin: 8 })

	const lons = buses.map(b => b.lon)
	const lats = buses.map(b => b.lat)
	// greater-Baku extent (west to Sumqayit, south into Qaradağ)
	const inBaku = buses.every(b => b.lon > 49.3 && b.lon < 50.5 && b.lat > 39.9 && b.lat < 40.7)
	console.log(`routes with geometry: ${net.routes.length}`)
	console.log(`active buses @ ${now.toISOString()} (8-min headway): ${buses.length}`)
	console.log(`bbox lon ${Math.min(...lons).toFixed(3)}..${Math.max(...lons).toFixed(3)}  lat ${Math.min(...lats).toFixed(3)}..${Math.max(...lats).toFixed(3)}  — all inside Baku: ${inBaku}`)
	console.log('sample:')
	for (const b of buses.slice(0, 5)) {
		console.log(`  #${b.route} dir${b.direction} -> ${b.destination}  @ ${b.lat.toFixed(5)},${b.lon.toFixed(5)}  hdg ${b.bearing.toFixed(0)}°  ${(b.progress * 100).toFixed(0)}% along`)
	}

	// prove motion: same bus id, 30s later, should have moved
	const later = busesAt(net, new Date(now.getTime() + 30000), { headwayMin: 8 })
	const byId = new Map(later.map(b => [b.id, b]))
	const moved = buses.find(b => byId.has(b.id) && haversine([b.lon, b.lat], [byId.get(b.id).lon, byId.get(b.id).lat]) > 1)
	if (moved) {
		const m = byId.get(moved.id)
		const d = haversine([moved.lon, moved.lat], [m.lon, m.lat])
		console.log(`motion check: bus ${moved.id} moved ${d.toFixed(1)} m in 30 s (${(d / 30 * 3.6).toFixed(1)} km/h)`)
	}
}
