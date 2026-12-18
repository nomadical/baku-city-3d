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

// distance travelled (metres) at `elapsed` seconds into the trip — follows the
// dwell schedule if present, else constant speed. (With signals, see timeline below.)
function distanceAtElapsed(dir, elapsed, durSec) {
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

// --- traffic lights and queues ---------------------------------------------------------------
// With signals attached, a trip's motion is a timeline of [ts, ds] breakpoints, fixed by its
// departure. At a red light a bus stops behind the buses that reached the same approach earlier in
// that red (QUEUE_GAP m apart) and pulls away LAUNCH s after the one in front. Timelines are built
// lazily, event by event, and memoised per trip; the queue order uses the other trips' own
// timelines, so every bus agrees on it and the whole thing stays a pure function of the clock.
const QUEUE_GAP = 15, LAUNCH = 1.5

const mod = (a, n) => ((a % n) + n) % n
const MAX_DEPTH = 60

// s after departure to reach event `ei`'s line, obeying the lights, ignoring queues
function baseArrival(s, ei) {
	const { v, dwell, events, cycle, green } = s.dir.plan
	if (!s.base) {
		s.base = new Float64Array(events.length)
		let t = 0, pos = 0
		events.forEach((e, i) => {
			t += (e.d - pos) / v; pos = e.d
			s.base[i] = t
			if (e.phase == null) t += dwell
			else { const c = mod(s.dep + t + e.phase, cycle); if (c >= green) t += cycle - c }
		})
	}
	return s.base[ei]
}

function trip(network, dir, dep, key) {
	let s = network.memo.get(key)
	if (!s) {
		s = { dir, dep, key, ts: [0], ds: [0], ks: [0], t: 0, pos: 0, rest: true, ei: 0, arr: new Float64Array(dir.plan.events.length).fill(NaN), busy: false }
		network.memo.set(key, s)
	}
	return s
}

// absolute time trip `s` reaches the stop line of event `ei` (before any queueing there)
function arrivalAt(network, s, ei) {
	if (!Number.isNaN(s.arr[ei])) return s.arr[ei]
	// asked for while being built, or too deep a chain of trips waiting on trips: estimate from
	// the lights alone (only the order of rare far-back pairs can disagree)
	if (s.busy || network.depth > MAX_DEPTH) { network.estimates++; return s.dep + baseArrival(s, ei) }
	network.depth++
	advance(network, s, ei)
	network.depth--
	return s.arr[ei]
}

// build trip `s` up to and including the line arrival of event `upto` (all events if omitted)
function advance(network, s, upto = Infinity) {
	const { v, dwell, events, cycle, green } = s.dir.plan
	const D = brakeDist(v)
	s.busy = true
	while (s.ei < events.length) {
		const e = events[s.ei]
		if (e.phase == null) {
			if (s.ei > upto) break
			moveTo(s, e.d, v, D)
			const wait = Math.max(2, dwell - 2 * D / v) // braking and pulling away come out of the dwell
			s.ts.push(s.t + wait); s.ds.push(s.pos); s.ks.push(0)
			s.t += wait
			s.ei++
			continue
		}
		if (Number.isNaN(s.arr[s.ei])) s.arr[s.ei] = s.dep + s.t + timeTo(s, e.d - s.pos, v, D)
		if (s.ei >= upto && upto !== Infinity) break
		const line = s.arr[s.ei]
		const c = mod(line + e.phase, cycle)
		if (c >= green) { // red or amber: brake to the back of the queue
			const redStart = line - (c - green)
			const ahead = queuedAhead(network, e.ap, redStart, line, s)
			moveTo(s, Math.max(s.pos, e.d - ahead * QUEUE_GAP), v, D)
			const go = Math.max(s.t, redStart + cycle - green + ahead * LAUNCH - s.dep)
			s.ts.push(go); s.ds.push(s.pos); s.ks.push(0)
			s.t = go
		}
		s.ei++
	}
	if (s.ei >= events.length && s.ds[s.ds.length - 1] !== s.dir.total) moveTo(s, s.dir.total, v, D)
	s.busy = false
}

// braking distance at a gentle 1.2 m/s² (also used to pull away)
const brakeDist = v => Math.min(90, Math.max(8, v * v / 2.4))

// time to cover `L` m from where trip `s` is, driving through (pulling away first if at rest)
function timeTo(s, L, v, D) {
	if (!s.rest) return L / v
	return L >= D ? (L + D) / v : (2 * D / v) * Math.sqrt(L / D)
}

// drive trip `s` to `target` and stop there: pull away if at rest, cruise, brake. Segment kinds:
// 0 constant speed, 1 braking (ends at rest), 2 pulling away (starts from rest).
function moveTo(s, target, v, D) {
	const L = target - s.pos
	if (L <= 0) { s.rest = true; return }
	// a short hop from rest never reaches cruising speed: peak where braking has to begin
	const vp = s.rest && L < 2 * D ? v * Math.sqrt(L / (2 * D)) : v
	const a = s.rest ? Math.min(D, L / 2) : 0, b = s.rest ? a : Math.min(D, L)
	const seg = (len, dt, k) => { if (len <= 0) return; s.pos += len; s.t += dt; s.ts.push(s.t); s.ds.push(s.pos); s.ks.push(k) }
	seg(a, 2 * a / vp, 2)
	seg(L - a - b, (L - a - b) / v, 0)
	seg(b, 2 * b / vp, 1)
	s.pos = target
	s.rest = true
}

// trips on approach `ap` that reach its stop line in [t0, line of `self`), ties broken by key
function queuedAhead(network, ap, t0, t1, self) {
	let n = 0
	for (const p of network.passages.get(ap)) {
		const { route, di, dir, ei } = p
		const h = network.ctx.headway(route) * 60
		const ph = (route.phase + di / route.dirs.length) * h
		const kMin = Math.ceil((t0 - p.maxOff - ph) / h), kMax = Math.floor((t1 - p.minOff - ph) / h)
		for (let k = kMin; k <= kMax; k++) {
			const key = route.number + ':' + dir.direction + ':' + k
			if (key === self.key) continue
			const dep = k * h + ph
			if (network.ctx.keep && !network.ctx.keep(route, dep, k)) continue
			const other = trip(network, dir, dep, key)
			// lights alone (less 10 s for braking moved out of dwells) never beat the queued arrival: skip trips that cannot be ahead
			if (Number.isNaN(other.arr[ei]) && dep + baseArrival(other, ei) - 10 >= t1) continue
			const arr = arrivalAt(network, other, ei)
			if (arr >= t0 && (arr < t1 || (arr === t1 && key < self.key))) n++
		}
	}
	return n
}

function timeline(network, dir, dep, key) {
	const s = trip(network, dir, dep, key)
	if (s.ei < dir.plan.events.length || s.ds[s.ds.length - 1] !== dir.total) advance(network, s)
	return s
}

function distanceOnTimeline({ ts, ds, ks }, elapsed) {
	if (elapsed >= ts[ts.length - 1]) return ds[ds.length - 1]
	let lo = 1, hi = ts.length - 1
	while (lo < hi) { const mid = (lo + hi) >> 1; if (ts[mid] < elapsed) lo = mid + 1; else hi = mid }
	const dt = ts[lo] - ts[lo - 1]
	if (dt <= 0) return ds[lo]
	const u = Math.max(0, (elapsed - ts[lo - 1]) / dt)
	const f = ks[lo] === 1 ? 1 - (1 - u) * (1 - u) : ks[lo] === 2 ? u * u : u
	return ds[lo - 1] + (ds[lo] - ds[lo - 1]) * f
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
	let lights = 0, nextId = 0
	network.passages = new Map()
	network.memo = new Map()
	network.depth = 0
	network.estimates = 0
	for (const route of network.routes) route.dirs.forEach((dir, di) => {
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
						if (best.id == null) best.id = nextId++
						if (d > 0 && d < dir.total - 1) sigs.push({ d, phase: best.phase, ap: best.id })
					}
		}
		lights += sigs.length // no lights still gets a plan: braking and pulling away at the stops
		const stops = dir.stopDists || []
		let dwell = dwellSec
		let moving = route.durSec - stops.length * dwell - sigs.length * expWait
		if (moving < route.durSec * 0.45) {
			dwell = Math.max(0, (route.durSec * 0.55 - sigs.length * expWait) / (stops.length || 1))
			moving = Math.max(route.durSec * 0.45, route.durSec - stops.length * dwell - sigs.length * expWait)
		}
		const events = [...stops.map(d => ({ d })), ...sigs].sort((a, b) => a.d - b.d)
		const v = dir.total / moving
		dir.plan = { v, dwell, events, cycle, green }
		// earliest and latest arrival (s after departure) at each stop line, for the queue search
		let nStops = 0, nSigs = 0
		events.forEach((e, ei) => {
			if (e.phase == null) { nStops++; return }
			const minOff = e.d / v + nStops * dwell
			if (!network.passages.has(e.ap)) network.passages.set(e.ap, [])
			network.passages.get(e.ap).push({ route, di, dir, ei, minOff, maxOff: minOff + nSigs * (cycle - green + 12) + 1 })
			nSigs++
		})
	})
	return lights
}

// --- lanes: where on the street a bus drives ---
// Route polylines follow street centre lines (AYNA's geometry runs close to OSM's, but sparser). A bus
// keeps to the kerb lane on its right: every few metres along the route the parallel carriageway it runs
// along is looked up (carriageways: [{ p: [[lon, lat]...], hw }], hw = drawn half width), and the bus
// centre goes lo (the kerb lane's middle; default hw - laneW / 2) right of that carriageway's centre line.
// dir.lane is that offset polyline, flat (lon0, lat0, lon1, lat1, ...: an array a point costs four times
// as much), dir.laneD the route distance of each of its points: distances along
// (signals, stops, elevation, trails) stay the route's.
// tunnels: [{ p }] centre lines of drivable tunnels; route stretches running along one go to dir.under
// ([[d0, d1]...]) and buses there get bus.under = true (the renderer hides them, like the metro).
// areas: [[[x, z]...]] extra drawn asphalt (projected polygons: the fork gores). Turns: wherever the bus
// footprint (12 x 2.55 m) would leave the drawn asphalt, a few reshapings of the lane around the turn
// are tried (swing wide, cut the corner, over a short or long stretch) and the one that keeps the
// footprint on the asphalt best is kept: tight ramps, left turns through a junction, terminal loops.
export function attachLanes(network, carriageways, proj, { laneW = 3.4, near = 12, step = 8, fallback = 1.7, tunnels = [], areas = [], fitTurns = true } = {}) {
	const CELL = 40, grid = new Map(), tgrid = new Map()
	const put = (g, s, pad) => {
		for (let gx = Math.floor((Math.min(s.ax, s.ax + s.ux * s.l) - pad) / CELL); gx <= Math.floor((Math.max(s.ax, s.ax + s.ux * s.l) + pad) / CELL); gx++)
			for (let gz = Math.floor((Math.min(s.az, s.az + s.uz * s.l) - pad) / CELL); gz <= Math.floor((Math.max(s.az, s.az + s.uz * s.l) + pad) / CELL); gz++) {
				const k = gx * 100003 + gz
				if (!g.has(k)) g.set(k, [])
				g.get(k).push(s)
			}
	}
	for (const c of tunnels) {
		const P = c.p.map(([lon, lat]) => proj(lon, lat))
		for (let i = 1; i < P.length; i++) {
			const [ax, az] = P[i - 1], [bx, bz] = P[i], l = Math.hypot(bx - ax, bz - az)
			if (l > 0.01) put(tgrid, { ax, az, ux: (bx - ax) / l, uz: (bz - az) / l, l }, 6)
		}
	}
	// distance from (x, z) to the nearest segment parallel to (ux, uz) in grid g, up to `max`
	function nearestAlong(g, x, z, ux, uz, max) {
		let bd = max
		for (const s of g.get(Math.floor(x / CELL) * 100003 + Math.floor(z / CELL)) || []) {
			if (Math.abs(s.ux * ux + s.uz * uz) < 0.8) continue
			const t = Math.max(0, Math.min(s.l, (x - s.ax) * s.ux + (z - s.az) * s.uz))
			bd = Math.min(bd, Math.hypot(x - s.ax - s.ux * t, z - s.az - s.uz * t))
		}
		return bd
	}
	for (const c of carriageways) {
		const P = c.p.map(([lon, lat]) => proj(lon, lat))
		for (let i = 1; i < P.length; i++) {
			const [ax, az] = P[i - 1], [bx, bz] = P[i], l = Math.hypot(bx - ax, bz - az)
			if (l < 0.01) continue
			put(grid, { ax, az, ux: (bx - ax) / l, uz: (bz - az) / l, l, hw: c.hw, lo: c.lo }, near)
		}
	}
	// offset (m, right of the route) that puts a bus at (x, z) heading (ux, uz) into its kerb lane, or null
	function laneOffset(x, z, ux, uz) {
		let best = null, bd = near
		for (const s of grid.get(Math.floor(x / CELL) * 100003 + Math.floor(z / CELL)) || []) {
			if (Math.abs(s.ux * ux + s.uz * uz) < 0.9) continue // crossing street
			const t = Math.max(0, Math.min(s.l, (x - s.ax) * s.ux + (z - s.az) * s.uz))
			const px = s.ax + s.ux * t, pz = s.az + s.uz * t, d = Math.hypot(x - px, z - pz)
			if (d >= bd) continue
			bd = d
			// route point's position right of the carriageway centre (right of travel = (-uz, ux))
			best = (s.lo ?? Math.max(0, s.hw - laneW / 2)) - ((x - px) * -uz + (z - pz) * ux)
		}
		return best
	}
	// lon/lat per projected metre near the city (proj is linear enough over a few metres)
	const o = network.routes[0]?.dirs[0]?.pts[0]
	if (!o) return 0
	const p0 = proj(o[0], o[1]), sx = (proj(o[0] + 1e-3, o[1])[0] - p0[0]) / 1e-3, sz = (proj(o[0], o[1] + 1e-3)[1] - p0[1]) / 1e-3
	// drawn asphalt: how far (m) a point lies outside it (0 = on it)
	const agrid = new Map()
	for (const G of areas) {
		let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity
		for (const [x, z] of G) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z) }
		for (let gx = Math.floor(x0 / CELL); gx <= Math.floor(x1 / CELL); gx++) for (let gz = Math.floor(z0 / CELL); gz <= Math.floor(z1 / CELL); gz++) {
			const k = gx * 100003 + gz
			if (!agrid.has(k)) agrid.set(k, [])
			agrid.get(k).push(G)
		}
	}
	function inPoly(x, z, P) {
		let c = false
		for (let i = 0, j = P.length - 1; i < P.length; j = i++)
			if ((P[i][1] > z) !== (P[j][1] > z) && x < (P[j][0] - P[i][0]) * (z - P[i][1]) / (P[j][1] - P[i][1]) + P[i][0]) c = !c
		return c
	}
	function offAsphalt(x, z) {
		const k = Math.floor(x / CELL) * 100003 + Math.floor(z / CELL)
		let b = near
		for (const s of grid.get(k) || []) {
			const t = Math.max(0, Math.min(s.l, (x - s.ax) * s.ux + (z - s.az) * s.uz))
			b = Math.min(b, Math.hypot(x - s.ax - s.ux * t, z - s.az - s.uz * t) - s.hw)
			if (b <= 0) return 0
		}
		for (const G of agrid.get(k) || []) if (inPoly(x, z, G)) return 0
		return b
	}
	// bus footprint corners and side midpoints (half length 6, half width 1.27)
	const FOOT = [[6, 1.27], [6, -1.27], [-6, 1.27], [-6, -1.27], [0, 1.27], [0, -1.27]]
	function fitTurnsXZ(XZ, D) {
		const n = XZ.length, total = D[n - 1]
		// position at distance d; calls come close together, so the segment search walks from the last one
		let seg = 1
		const at = d => {
			d = Math.min(Math.max(d, 0), total)
			while (seg < n - 1 && D[seg] < d) seg++
			while (seg > 1 && D[seg - 1] > d) seg--
			const t = (d - D[seg - 1]) / (D[seg] - D[seg - 1] || 1), a = XZ[seg - 1], b = XZ[seg]
			return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
		}
		const unit = (a, b) => { const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1; return [dx / l, dz / l] }
		// turns (and the kinks where the kerb-lane offset changes at a junction): the heading changes by
		// more than 25 deg over 12 m. Each gets a working stretch reaching well into the straights around it.
		const zones = []
		for (let d = 6; d < total - 6; d += 2) {
			const a = at(d - 6), c = at(d), b = at(d + 6), u = unit(a, c), v = unit(c, b)
			if (u[0] * v[0] + u[1] * v[1] > 0.906) continue
			const z = zones[zones.length - 1], lo = d - 26, hi = d + 26
			if (z && lo <= z.hi) { z.hi = hi; z.t1 = d }
			else zones.push({ lo, hi, t0: d, t1: d })
		}
		if (!zones.length) return { XZ, laneD: D }
		const G = [-5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5].map(k => Math.exp(-((k * 1.2) ** 2) / (2 * 2.5 ** 2))), GS = G.reduce((a, b) => a + b)
		G.forEach((g, k) => G[k] = g / GS) // gaussian, sigma 2.5 m, samples 1.2 m apart
		const edits = []
		for (const z of zones) {
			const lo = Math.max(0, z.lo), hi = Math.min(total, z.hi), apex = (z.t0 + z.t1) / 2, span = (z.t1 - z.t0) / 2
			// smoothed: a bus follows a curve through the turn, not the polyline's corners and offset kinks;
			// eased in from the raw path over the stretch's first and last 8 m so the ends meet it exactly
			// the stretch as points 1 m apart (index j at d = lo + j), smoothed: a bus follows a curve through
			// the turn, not the polyline's corners and offset kinks; eased in from the raw path over the
			// stretch's first and last 8 m so its ends meet it exactly
			const N = Math.floor(hi - lo), SM = new Array(N + 1)
			for (let j = 0; j <= N; j++) {
				const d = lo + j, c = at(d), e = Math.min(1, j / 8, (N - j) / 8)
				let x = 0, y = 0
				for (let k = 0; k < G.length; k++) { const p = at(d + (k - 5) * 1.2); x += p[0] * G[k]; y += p[1] * G[k] }
				SM[j] = [c[0] + (x - c[0]) * e, c[1] + (y - c[1]) * e]
			}
			// footprint overhang at point j of a stretch (heading: the chord between the axles), checked every 2 m
			const overhang = (P, j, cap) => {
				const c = P[j], [ux, uz] = unit(P[j - AXLE_HALF], P[j + AXLE_HALF])
				let w = 0
				for (const [a, b] of FOOT) { w = Math.max(w, offAsphalt(c[0] + ux * a - uz * b, c[1] + uz * a + ux * b)); if (w > cap) return w }
				return w
			}
			const J = []
			for (let j = 6; j <= N - 6; j += 2) J.push(j)
			const own = J.map(j => overhang(SM, j, Infinity))
			let pos = SM
			const base = own.reduce((a, b) => Math.max(a, b), 0)
			if (base > 0.3) {
				// shift sideways (right of travel for A > 0) by A times a smooth bump of half width W around the apex
				const NRM = SM.map((_, j) => { const [ux, uz] = unit(SM[Math.max(0, j - AXLE_HALF)], SM[Math.min(N, j + AXLE_HALF)]); return [-uz, ux] })
				const ja = apex - lo
				let bestScore = base
				for (const W of [span + 8, span + 14, span + 20]) for (const A of [-3, -2, -1, 1, 2, 3]) {
					if (ja - W < 8 || ja + W > N - 8) continue
					const cand = SM.map((c, j) => {
						const r = Math.abs(j - ja)
						if (r >= W) return c
						const w = A * 0.5 * (1 + Math.cos(Math.PI * r / W))
						return [c[0] + NRM[j][0] * w, c[1] + NRM[j][1] * w]
					})
					// the path only moves within W of the apex (headings within W + 3): elsewhere it keeps its own overhang
					let score = 0.04 * Math.abs(A)
					for (let q = 0; q < J.length && score < bestScore; q++)
						score = Math.max(score, Math.abs(J[q] - ja) < W + AXLE_HALF ? overhang(cand, J[q], bestScore) + 0.04 * Math.abs(A) : own[q] + 0.04 * Math.abs(A))
					if (score < bestScore - 0.1) { bestScore = score; pos = cand }
				}
			}
			edits.push({ d0: lo, d1: lo + N, pts: pos })
		}
		// rebuild: original points outside the stretches, 1 m samples inside them
		const outXZ = [], outD = []
		let e = 0
		for (let i = 0; i < n; i++) {
			while (e < edits.length && edits[e].d1 < D[i]) {
				const ed = edits[e++]
				if (!ed.done) ed.pts.forEach((p, j) => { const d = ed.d0 + j; if (!outD.length || d > outD[outD.length - 1]) { outXZ.push(p); outD.push(d) } })
				ed.done = true
			}
			const ed = edits[e]
			if (ed && D[i] >= ed.d0) {
				if (!ed.done) { ed.pts.forEach((p, j) => { const d = ed.d0 + j; if (!outD.length || d > outD[outD.length - 1]) { outXZ.push(p); outD.push(d) } }); ed.done = true }
				continue
			}
			if (outD.length && D[i] <= outD[outD.length - 1]) continue
			outXZ.push(XZ[i]); outD.push(D[i])
		}
		return { XZ: outXZ, laneD: outD }
	}
	let matched = 0, total = 0
	for (const route of network.routes) for (const dir of route.dirs) {
		const P = dir.pts.map(p => proj(p[0], p[1])), n = P.length
		// lane points: every route vertex (where the offset lines of its two segments meet) and every
		// `step` metres in between; each looks up its own offset, so the lane follows a road that curves
		// under a long straight route segment
		const pts = [] // { x, z, d, n1, n2, o1, o2 } n = right normals of the segments before / after
		let prevU = [1, 0]
		const U = []
		for (let i = 1; i < n; i++) {
			const [ax, az] = P[i - 1], [bx, bz] = P[i], l = Math.hypot(bx - ax, bz - az)
			U[i] = l > 0.01 ? [(bx - ax) / l, (bz - az) / l] : prevU
			prevU = U[i]
		}
		U[0] = U[1]; U[n] = U[n - 1]
		const off = (x, z, u) => { total++; const v = laneOffset(x, z, u[0], u[1]); if (v != null) matched++; return v }
		for (let i = 0; i < n; i++) {
			const [x, z] = P[i], u1 = U[Math.max(i, 1)], u2 = U[Math.min(i + 1, n - 1)]
			// offsets just before / after the vertex, along each segment
			const o1 = off(x - u1[0], z - u1[1], u1), o2 = off(x + u2[0], z + u2[1], u2)
			pts.push({ x, z, d: dir.cum[i], u1, u2, o1, o2 })
			if (i === n - 1) break
			const [bx, bz] = P[i + 1], l = dir.cum[i + 1] - dir.cum[i], k = Math.floor(l / step)
			for (let j = 1; j < k; j++) {
				const f = j / k, px = x + (bx - x) * f, pz = z + (bz - z) * f, v = off(px, pz, u2)
				pts.push({ x: px, z: pz, d: dir.cum[i] + l * f, u1: u2, u2, o1: v, o2: v })
			}
		}
		// unmatched (inside junctions, unmapped links): the nearest matched value along the route
		const V = pts.flatMap(p => [p.o1, p.o2]), m = V.length, prev = new Array(m), next = new Array(m)
		for (let q = 0, at = -1; q < m; q++) { if (V[q] != null) at = q; prev[q] = at }
		for (let q = m - 1, at = -1; q >= 0; q--) { if (V[q] != null) at = q; next[q] = at }
		const fill = V.map((v, q) => v != null ? v
			: prev[q] < 0 ? (next[q] < 0 ? fallback : V[next[q]])
			: next[q] < 0 || q - prev[q] <= next[q] - q ? V[prev[q]] : V[next[q]])
		pts.forEach((p, i) => { p.o1 = fill[2 * i]; p.o2 = fill[2 * i + 1] })
		// underground: closer to a parallel tunnel centre line than to any surface carriageway
		if (tgrid.size) {
			const under = pts.map(q => { const u = q.u2; return nearestAlong(tgrid, q.x, q.z, u[0], u[1], 4) < Math.min(4, nearestAlong(grid, q.x, q.z, u[0], u[1], 4)) })
			const iv = []
			for (let i = 0; i < pts.length; i++) {
				if (!under[i]) continue
				let j = i
				while (j + 1 < pts.length && under[j + 1]) j++
				// from midway to the previous point to midway to the next one
				const d0 = i > 0 ? (pts[i - 1].d + pts[i].d) / 2 : pts[i].d, d1 = j + 1 < pts.length ? (pts[j].d + pts[j + 1].d) / 2 : pts[j].d
				if (d1 - d0 >= 12) iv.push([d0, d1])
				i = j
			}
			if (iv.length) dir.under = iv
		}
		let XZ = [], laneD = []
		for (const p of pts) {
			const n1x = -p.u1[1], n1z = p.u1[0], n2x = -p.u2[1], n2z = p.u2[0], o1 = p.o1, o2 = p.o2
			let dx = (n1x * o1 + n2x * o2) / 2, dz = (n1z * o1 + n2z * o2) / 2
			const det = n1x * n2z - n1z * n2x
			if (Math.abs(det) > 0.05) {
				const mx = (o1 * n2z - n1z * o2) / det, mz = (n1x * o2 - o1 * n2x) / det
				if (Math.hypot(mx, mz) < 2 * Math.max(Math.abs(o1), Math.abs(o2)) + 1) { dx = mx; dz = mz }
			}
			XZ.push([p.x + dx, p.z + dz])
			laneD.push(p.d)
		}
		if (fitTurns) ({ XZ, laneD } = fitTurnsXZ(XZ, laneD))
		const lane = dir.lane = new Float64Array(XZ.length * 2)
		XZ.forEach(([x, z], j) => { lane[j * 2] = o[0] + (x - p0[0]) / sx; lane[j * 2 + 1] = o[1] + (z - p0[1]) / sz })
		dir.laneD = Float64Array.from(laneD)
	}
	return total ? matched / total : 0
}

// is distance d along a direction inside one of its tunnels?
export function underground(dir, d) {
	const iv = dir.under
	if (!iv) return false
	let lo = 0, hi = iv.length - 1
	while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (iv[mid][0] <= d) lo = mid; else hi = mid - 1 }
	return iv[lo][0] <= d && d < iv[lo][1]
}

// point on a direction's lane (or its centre line without lanes) at distance d along the route
function laneAt(dir, d) {
	const D = dir.laneD || dir.cum, last = D.length - 1
	d = Math.min(Math.max(d, 0), dir.total)
	let lo = 1, hi = last
	while (lo < hi) { const mid = (lo + hi) >> 1; if (D[mid] < d) lo = mid + 1; else hi = mid }
	const t = (d - D[lo - 1]) / (D[lo] - D[lo - 1] || 1)
	if (dir.lane) { const L = dir.lane, a = lo * 2 - 2; return [L[a] + (L[a + 2] - L[a]) * t, L[a + 1] + (L[a + 3] - L[a + 1]) * t] }
	const a = dir.pts[lo - 1], b = dir.pts[lo]
	return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
}
// heading of a bus centred at d on its lane: along the chord between its axles, so it swings through
// corners instead of snapping to each segment's bearing
const AXLE_HALF = 3
function laneBearing(dir, d) {
	return bearing(laneAt(dir, d - AXLE_HALF), laneAt(dir, d + AXLE_HALF))
}
// position + heading at distance d (for tests and tools): on the lane when `lanes`, else the centre line
export function pointAt(dir, d, lanes = true) {
	if (lanes && dir.lane) { const [lon, lat] = laneAt(dir, d); return { lon, lat, bearing: laneBearing(dir, d) } }
	return positionAlong(dir, d / dir.total)
}

// heading of each segment of a direction's polyline (segment i ends at point i), computed once
function segBearing(dir, i) {
	const B = dir._bear || (dir._bear = new Float64Array(dir.pts.length).fill(NaN))
	return Number.isNaN(B[i]) ? (B[i] = bearing(dir.pts[i - 1], dir.pts[i])) : B[i]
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

// keep(route, dep, k) for trip k of one direction, memoised: it is asked for every live trip every frame
function kept(keep, route, dir, headway, dep, k) {
	if (!keep) return true
	if (dir._keepH !== headway || dir._keep.size > 4000) { dir._keep = new Map(); dir._keepH = headway }
	let v = dir._keep.get(k)
	if (v === undefined) dir._keep.set(k, v = !!keep(route, dep, k))
	return v
}

const RING = 128
// what a live trip keeps between frames: its id, the bus object handed out (updated in place each frame)
// and where it was on its timeline and polyline last time (time mostly moves forward a little)
function liveTrip(route, dir, k) {
	const T = dir._live || (dir._live = new Map())
	let c = T.get(k)
	if (!c) {
		if (T.size > 600) T.clear() // after a scrub: drop trips long gone
		const id = `${route.number}:${dir.direction}:${k}`
		c = { key: id, ti: 1, seg: 1, bus: { id, route: route.number, direction: dir.direction, destination: dir.destination, lon: 0, lat: 0, bearing: 0, progress: 0, dist: 0, path: dir } }
		T.set(k, c)
	}
	return c
}

// distanceOnTimeline, starting the search where this trip was last frame
function distanceOnTimelineAt(s, elapsed, c) {
	const { ts, ds, ks } = s
	if (elapsed >= ts[ts.length - 1]) return ds[ds.length - 1]
	let i = Math.min(Math.max(c.ti, 1), ts.length - 1)
	if (ts[i - 1] >= elapsed || ts[i] < elapsed) { // moved off its interval: walk a step or two, else search
		while (i < ts.length - 1 && ts[i] < elapsed && i - c.ti < 4) i++
		while (i > 1 && ts[i - 1] >= elapsed && c.ti - i < 4) i--
		if (ts[i - 1] >= elapsed || ts[i] < elapsed) {
			let lo = 1, hi = ts.length - 1
			while (lo < hi) { const mid = (lo + hi) >> 1; if (ts[mid] < elapsed) lo = mid + 1; else hi = mid }
			i = lo
		}
	}
	c.ti = i
	const dt = ts[i] - ts[i - 1]
	if (dt <= 0) return ds[i]
	const u = Math.max(0, (elapsed - ts[i - 1]) / dt)
	const f = ks[i] === 1 ? 1 - (1 - u) * (1 - u) : ks[i] === 2 ? u * u : u
	return ds[i - 1] + (ds[i] - ds[i - 1]) * f
}

// the segment i of a lane (D: distance at each point) holding distance d, the first i >= 1 with D[i] >= d
// (else the last), as laneAt's search finds it: walked from a nearby segment, searched when far
function laneSeg(D, d, i) {
	const last = D.length - 1
	i = Math.min(Math.max(i | 0, 1), last)
	let steps = 0
	while (i < last && D[i] < d && steps++ < 12) i++
	while (i > 1 && D[i - 1] >= d && steps++ < 12) i--
	if ((i < last && D[i] < d) || (i > 1 && D[i - 1] >= d)) {
		let lo = 1, hi = last
		while (lo < hi) { const mid = (lo + hi) >> 1; if (D[mid] < d) lo = mid + 1; else hi = mid }
		i = lo
	}
	return i
}

// positionAlong into the trip's bus, starting from last frame's segment
function placeAlong(dir, frac, c) {
	const target = Math.min(1, Math.max(0, frac)) * dir.total
	if (dir.lane) {
		// laneAt and laneBearing, without their searches and arrays: the bus and its axles' points are a
		// segment or two from where they were last frame; the heading over 6 m is the flat-map one
		const D = dir.laneD || dir.cum, P = dir.lane, tot = dir.total, bus = c.bus
		const i = c.lseg = laneSeg(D, target, c.lseg)
		let t = (target - D[i - 1]) / (D[i] - D[i - 1] || 1), k = i * 2 - 2
		bus.lon = P[k] + (P[k + 2] - P[k]) * t; bus.lat = P[k + 1] + (P[k + 3] - P[k + 1]) * t
		const da = Math.max(target - AXLE_HALF, 0), db = Math.min(target + AXLE_HALF, tot)
		const ia = laneSeg(D, da, i), ib = laneSeg(D, db, i)
		t = (da - D[ia - 1]) / (D[ia] - D[ia - 1] || 1); k = ia * 2 - 2
		const ax = P[k] + (P[k + 2] - P[k]) * t, ay = P[k + 1] + (P[k + 3] - P[k + 1]) * t
		t = (db - D[ib - 1]) / (D[ib] - D[ib - 1] || 1); k = ib * 2 - 2
		const bx = P[k] + (P[k + 2] - P[k]) * t, by = P[k + 1] + (P[k + 3] - P[k + 1]) * t
		bus.bearing = (Math.atan2((bx - ax) * Math.cos(ay * DEG), by - ay) / DEG + 360) % 360
		return bus
	}
	const { cum, pts } = dir, last = cum.length - 1
	let i = Math.min(Math.max(c.seg, 1), last)
	// the binary search's segment: first i >= 1 with cum[i] >= target
	if (!(cum[i] >= target && (i === 1 || cum[i - 1] < target))) {
		let steps = 0
		while (i < last && cum[i] < target && steps++ < 8) i++
		while (i > 1 && cum[i - 1] >= target && steps++ < 8) i--
		if (!(cum[i] >= target && (i === 1 || cum[i - 1] < target)) && !(i === last && cum[i] < target)) {
			let lo = 1, hi = last
			while (lo < hi) { const mid = (lo + hi) >> 1; if (cum[mid] < target) lo = mid + 1; else hi = mid }
			i = lo
		}
	}
	c.seg = i
	const bus = c.bus
	const t = (target - cum[i - 1]) / (cum[i] - cum[i - 1] || 1), a = pts[i - 1], b = pts[i]
	bus.lon = a[0] + (b[0] - a[0]) * t; bus.lat = a[1] + (b[1] - a[1]) * t; bus.bearing = segBearing(dir, i)
	return bus
}

// the trips of a direction that may run between departures kMin and kMax (the timetable's keep applied), oldest
// first: rebuilt only when that window moves (a departure, a retirement, a scrub) or the headway changes. The slots
// live in a small ring by k (a direction has far fewer live trips than its size), so a trip keeps its state
// from one window to the next
function tripWindow(route, dir, keep, headway, phase, kMin, kMax) {
	const ring = dir._ring || (dir._ring = new Array(RING)), trips = []
	for (let k = kMin; k <= kMax; k++) {
		let slot = ring[k & (RING - 1)]
		if (!slot || slot.k !== k || slot.headway !== headway) ring[k & (RING - 1)] = slot = { k, headway, keep: kept(keep, route, dir, headway, k * headway + phase, k), c: null, bus: null, ask: 0, wake: 0 }
		if (slot.keep) trips.push(slot)
	}
	return { kMin, kMax, headway, trips }
}

// Active buses on one route at epoch seconds `nowSec`, appended to `out`.
// Buses depart every `headway` seconds; a bus lives for the route's durSec.
// keep(route, departureSec, k): optional filter applied per trip at departure, so thinning the
// timetable never removes a bus mid-route.
// The bus objects are the trip's own, updated in place each call (same id, same object).
// lazy(bus): optional; says whether this bus may stay as it was last frame (off screen or far, say), and for how
// long: v > 0 (or true) leaves it unchanged now and asks again after v calls (1 for true); v <= 0 (or false) moves
// it now and asks again after -v calls (at least the next). A bus left as it was is handed out unchanged, and
// catches up (distance, progress, position, heading) when next moved. A change of `wake` ends every wait early.
// frame: counts the calls (busesAt's); wake: as above, any value.
export function busesForRoute(route, nowSec, headwayMin, keep, out = [], lazy = null, frame = 0, wake = 0) {
	const headway = headwayMin * 60, dirs = route.dirs
	for (let di = 0; di < dirs.length; di++) {
		const dir = dirs[di]
		// offset each direction, plus a per-route phase, so nothing departs in lockstep
		const phase = (route.phase + di / dirs.length) * headway
		// a bus held at red lights may run past durSec: give it slack, and retire it at the terminus
		const life = dir.plan ? route.durSec * 1.2 : route.durSec
		const kMin = Math.ceil((nowSec - phase - life) / headway)
		const kMax = Math.floor((nowSec - phase) / headway)
		let W = dir._win
		if (!W || W.kMin !== kMin || W.kMax !== kMax || W.headway !== headway) W = dir._win = tripWindow(route, dir, keep, headway, phase, kMin, kMax)
		const trips = W.trips
		for (let j = 0; j < trips.length; j++) {
			const slot = trips[j], k = slot.k
			const dep = k * headway + phase, elapsed = nowSec - dep
			if (elapsed < 0 || elapsed >= life) continue
			// a trip left waiting touches only its slot (bus, ask, wake there): most trips wait most frames
			if (lazy && frame < slot.ask && slot.wake === wake) { out.push(slot.bus); continue }
			const c = slot.c || (slot.c = liveTrip(route, dir, k))
			if (c.placed && lazy) {
				const v = lazy(c.bus), n = v === true ? 1 : v === false ? 0 : v
				slot.wake = wake; slot.bus = c.bus
				if (n > 0) { slot.ask = frame + n; out.push(c.bus); continue }
				slot.ask = frame + Math.max(1, -n)
			}
			let dist
			if (dir.plan) {
				// a finished timeline does not change: kept on the trip, it saves the lookup and the check each frame
				let s = c.s
				if (!s || c.dep !== dep) { s = timeline(route.network, dir, dep, c.key); if (s.ei >= dir.plan.events.length && s.ds[s.ds.length - 1] === dir.total) { c.s = s; c.dep = dep } }
				dist = distanceOnTimelineAt(s, elapsed, c)
			} else dist = distanceAtElapsed(dir, elapsed, route.durSec)
			if (dir.plan && elapsed >= route.durSec && dist >= dir.total) continue
			const frac = dist / dir.total
			const bus = placeAlong(dir, frac, c)
			c.placed = true
			bus.progress = frac
			bus.dist = dist // metres along `path`; with path, lets a renderer draw the road behind the bus
			bus.under = dir.under ? underground(dir, dist) : false // in a tunnel (attachLanes)
			out.push(bus)
		}
	}
	return out
}

// All active buses across the network at `date`.
// opts.headwayMin: number, or (route) => number for per-route frequency; opts.lazy, opts.wake: see busesForRoute.
export function busesAt(network, date = new Date(), opts = {}) {
	const nowSec = date.getTime() / 1000
	const hw = opts.headwayMin ?? 10
	if (network.memo) {
		network.ctx = { headway: typeof hw === 'function' ? hw : () => hw, keep: opts.keep }
		for (const r of network.routes) r.network = network
		if (network.memo.size > 40000) { // forget trips long finished (or far ahead, after a scrub)
			for (const [k, m] of network.memo) if (Math.abs(m.dep - nowSec) > 4 * 3600) network.memo.delete(k)
			if (network.memo.size > 40000) network.memo.clear()
		}
		// build new trips oldest first: the ones ahead at each light are then already known, which
		// keeps the chains of trips waiting on trips short (and the queue order consistent). Once per
		// virtual second is enough: a trip departing in between is built on first sight by busesForRoute.
		const todo = [], sec = Math.floor(nowSec)
		if (network.scanAt !== sec) for (const route of network.routes) {
			const h = network.ctx.headway(route) * 60
			route.dirs.forEach((dir, di) => {
				if (!dir.plan) return
				const ph = (route.phase + di / route.dirs.length) * h
				for (let k = Math.ceil((nowSec - ph - route.durSec * 1.2) / h); k <= Math.floor((nowSec - ph) / h); k++) {
					const key = `${route.number}:${dir.direction}:${k}`, m = network.memo.get(key)
					if (m && m.ei >= dir.plan.events.length) continue
					const dep = k * h + ph
					if (!kept(opts.keep, route, dir, h, dep, k)) continue
					todo.push({ dir, dep, key })
				}
			})
		}
		network.scanAt = sec
		todo.sort((a, b) => a.dep - b.dep)
		for (const t of todo) timeline(network, t.dir, t.dep, t.key)
	}
	const all = [], frame = network.frame = (network.frame || 0) + 1
	for (const r of network.routes) {
		const headwayMin = typeof hw === 'function' ? hw(r) : hw
		busesForRoute(r, nowSec, headwayMin, opts.keep, all, opts.lazy, frame, opts.wake ?? 0)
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
