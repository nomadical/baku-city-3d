// Baku Metro timetable simulation on real OSM track geometry.
// Trains are simulated (fixed headways, dwell, eased acceleration), not a live feed.
// A line may override headway, phase, cruise (m/s), dwell (s) and service ([start, end] s) —
// the suburban rail lines in data/rail.json do.

const LAT0 = 40.375
const KX = Math.cos(LAT0 * Math.PI / 180) * 111320, KY = 110540

// headway (s) per pattern, by OSM relation id; peak-ish values from published intervals
const HEADWAY = { 456668: 240, 7680413: 600, 456667: 270, 7664611: 600, 22283230: 480 }
const CRUISE = 16      // m/s (~58 km/h) between stations
const ACCEL_PAD = 18   // s added per hop for acceleration + braking
const DWELL = 25       // s at each station
const SERVICE = [6 * 3600, 25 * 3600] // 06:00 to 01:00 Baku time

function buildPattern(line, reverse) {
	const pts = reverse ? line.path.slice().reverse() : line.path
	const cum = [0]
	for (let i = 1; i < pts.length; i++) {
		const dx = (pts[i][0] - pts[i - 1][0]) * KX, dy = (pts[i][1] - pts[i - 1][1]) * KY
		cum.push(cum[i - 1] + Math.hypot(dx, dy))
	}
	const L = cum[cum.length - 1]
	const stops = line.stops.map(s => ({ at: reverse ? L - s.at : s.at, name: s.name })).sort((a, b) => a.at - b.at)
	const stopAt = stops.map(s => s.at)
	// schedule: for each hop, depart time, arrive time, from/to distance
	const hops = []
	const cruise = line.cruise || CRUISE, dwell = line.dwell ?? DWELL
	let t = 0
	for (let i = 1; i < stopAt.length; i++) {
		const d = stopAt[i] - stopAt[i - 1]
		const dur = d / cruise + ACCEL_PAD
		hops.push({ t0: t, t1: t + dur, d0: stopAt[i - 1], d1: stopAt[i], from: stops[i - 1].name, to: stops[i].name })
		t += dur + dwell
	}
	return { line, pts, cum, hops, T: t - dwell, dwell, service: line.service || SERVICE, terminus: stops[stops.length - 1].name }
}

export function buildMetro(doc) {
	const patterns = []
	for (const line of doc.lines) {
		if (line.stops.length < 2) continue
		const h = line.headway || HEADWAY[line.id] || 360
		const ph = line.phase || 0
		patterns.push({ ...buildPattern(line, false), h, phase: ph })
		patterns.push({ ...buildPattern(line, true), h, phase: (ph + h / 2) % h })
	}
	return { patterns }
}

export function pointAt(p, d) {
	const { pts, cum } = p
	let lo = 0, hi = cum.length - 1
	while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cum[m] <= d) lo = m; else hi = m }
	const seg = cum[hi] - cum[lo] || 1
	const t = Math.min(Math.max((d - cum[lo]) / seg, 0), 1)
	const a = pts[lo], b = pts[hi]
	return {
		lon: a[0] + (b[0] - a[0]) * t,
		lat: a[1] + (b[1] - a[1]) * t,
		bearing: Math.atan2((b[0] - a[0]) * KX, (b[1] - a[1]) * KY) * 180 / Math.PI
	}
}

const ease = x => x * x * (3 - 2 * x)

// seconds since local (Asia/Baku, UTC+4, no DST) midnight
export function bakuSeconds(date) {
	return ((date.getTime() / 1000 + 4 * 3600) % 86400 + 86400) % 86400
}

export function trainsAt(net, date) {
	const s0 = bakuSeconds(date)
	const out = []
	net.patterns.forEach((p, pi) => {
		const [open, close] = p.service
		const s = s0 < open ? s0 + 86400 : s0
		const since = s - open - p.phase
		const endBy = close - open
		// trains dispatched at k*h, still running if 0 <= since - k*h < T
		const kMax = Math.floor(since / p.h)
		for (let k = kMax; k >= 0; k--) {
			const tt = since - k * p.h
			if (tt >= p.T) break
			if (k * p.h > endBy) continue
			let d, moving = false
			const hop = p.hops.find(h => tt < h.t1 + p.dwell)
			if (!hop) continue
			if (tt < hop.t0) d = hop.d0
			else if (tt <= hop.t1) { d = hop.d0 + (hop.d1 - hop.d0) * ease((tt - hop.t0) / (hop.t1 - hop.t0)); moving = true }
			else d = hop.d1
			out.push({
				...pointAt(p, d), colour: p.line.colour, ref: p.line.ref, moving, id: pi + ':' + k,
				next: tt < hop.t0 ? hop.from : hop.to, dwelling: !moving, terminus: p.terminus,
				dist: d, path: p // metres along the pattern's track, for trails
			})
		}
	})
	return out
}
