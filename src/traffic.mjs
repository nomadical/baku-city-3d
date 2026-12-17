// Moving traffic: private cars and taxis on the OSM road network around the camera. Each car keeps to a
// lane on its side of the road (traffic keeps right), follows the car ahead, waits at red lights
// (signals.mjs phases, the same clock the buses obey) and at the end of a way turns onto a connected one,
// preferring roads of its own rank or bigger. Main roads carry most of them, residential streets few, and
// fewer still at night (a daily curve). Cars live within RADIUS of the camera: one that falls behind is
// placed again ahead. Headlights and tail lights at night. Models are the parked cars' (parkedCars.mjs);
// Baku's taxis are the purple London-style cabs and others, so some cars are purple.
import * as THREE from 'three'
import { carGeometry, carMaterial } from './parkedCars.mjs?v=4'
import { lanesOf, travelHwOf } from './streets.mjs?v=23'
import { CYCLE, GREEN, AMBER } from './signals.mjs?v=14'

const SPEED = [20, 14, 11, 7.5] // m/s cruising, by rank (motorway/trunk, primary, secondary/tertiary, residential)
const DENSITY = [2.6, 1.9, 0.85, 0.1] // cars per lane per 100 m at the busiest hour, by rank
const TURN_W = [8, 6, 3, 0.7] // weight of turning onto a road of this rank
const GAP = 7.5, HALF = 2.3, ACC = 2.2, DEC = 4.5
// share of the busiest hour's traffic, by hour of the day (Baku time)
const DAY = [0.12, 0.08, 0.05, 0.04, 0.05, 0.12, 0.35, 0.75, 1.0, 0.9, 0.75, 0.72, 0.75, 0.75, 0.72, 0.78, 0.88, 1.0, 1.0, 0.9, 0.72, 0.55, 0.38, 0.22]
const PAINT = [[0xeeeeec, 26], [0xb9bcc0, 17], [0x7b7f85, 11], [0x16181b, 20], [0x1f2d4a, 8], [0x7a1414, 5], [0xb7a88c, 4], [0x5b2a86, 9]]
const PAINT_SUM = PAINT.reduce((a, p) => a + p[1], 0)
const mod = (a, n) => ((a % n) + n) % n

export function buildTraffic(roadsDoc, proj, { elev = null, signalNodes = null, ground = () => 0, capacity = 1600, radius = 1400 } = {}) {
	// ---- the network ----
	const ways = [], ends = new Map()
	const keyOf = p => p[0] + ',' + p[1]
	for (const r of roadsDoc.roads) {
		if (r.n || r.p.length < 2) continue
		const P = r.p.map(([lon, lat]) => proj(lon, lat)), cum = [0]
		for (let i = 1; i < P.length; i++) cum.push(cum[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]))
		const L = cum.at(-1)
		if (L < 2) continue
		const lanes = lanesOf(r), hw = travelHwOf(r), lw = 2 * hw / lanes
		const w = { r, P, cum, L, k: r.k, one: !!r.o, E: elev?.of(r) || null, lw, hw, per: r.o ? lanes : Math.max(1, Math.floor(lanes / 2)), stops: [[], []], a: keyOf(r.p[0]), b: keyOf(r.p.at(-1)) }
		// signals on this way: the stop line for each direction of travel that has an approach there
		if (signalNodes) r.p.forEach((p, i) => {
			const app = signalNodes.get(keyOf(p))
			if (!app) return
			for (const dir of [0, 1]) {
				if (dir === 1 && w.one) continue
				// travel direction arriving at the node
				const from = dir ? P[Math.min(i + 1, P.length - 1)] : P[Math.max(i - 1, 0)]
				let dx = P[i][0] - from[0], dz = P[i][1] - from[1]; const l = Math.hypot(dx, dz)
				if (l < 0.1) continue
				dx /= l; dz /= l
				let best = null, bd = 0.7
				for (const a of app) { const d = a.d[0] * dx + a.d[1] * dz; if (d > bd) { bd = d; best = a } }
				if (!best) continue
				const s = (dir ? L - cum[i] : cum[i]) - best.back // distance along travel to the stop line
				if (s > 0) w.stops[dir].push({ s, phase: best.phase })
			}
		})
		for (const st of w.stops) st.sort((a, b) => a.s - b.s)
		const id = ways.length
		ways.push(w)
		for (const [key, end] of [[w.a, 0], [w.b, 1]]) { let a = ends.get(key); if (!a) ends.set(key, a = []); a.push({ id, end }) }
	}
	// ways in 300 m cells, to spawn near the camera
	const CELL = 300, cells = new Map()
	ways.forEach((w, id) => {
		const seen = new Set()
		for (const [x, z] of w.P) { const c = Math.floor(x / CELL) + ',' + Math.floor(z / CELL); if (!seen.has(c)) { seen.add(c); let a = cells.get(c); if (!a) cells.set(c, a = []); a.push(id) } }
	})

	// position along a way: s metres in direction dir (0 forward along the OSM line, 1 backward), lane offset right
	const tmp = { x: 0, z: 0, dx: 0, dz: 0, h: 0 }
	function place(w, dir, s, off) {
		const u = dir ? w.L - s : s
		let i = 1
		while (i < w.cum.length - 1 && w.cum[i] < u) i++
		const a = w.P[i - 1], b = w.P[i], l = w.cum[i] - w.cum[i - 1] || 1, t = Math.min(Math.max((u - w.cum[i - 1]) / l, 0), 1)
		let dx = (b[0] - a[0]) / l, dz = (b[1] - a[1]) / l
		if (dir) { dx = -dx; dz = -dz }
		tmp.x = a[0] + (b[0] - a[0]) * t - dz * off; tmp.z = a[1] + (b[1] - a[1]) * t + dx * off
		tmp.dx = dx; tmp.dz = dz; tmp.h = w.E ? w.E.h(u) : 0
		return tmp
	}
	const laneOff = (w, lane) => w.one ? -w.hw + (lane + 0.5) * w.lw : (lane + 0.5) * w.lw

	// ---- the cars ----
	const cars = []
	let seed = 7
	const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
	for (let i = 0; i < capacity; i++) {
		let r = rnd() * PAINT_SUM, col = PAINT[0][0]
		for (const [c, wt] of PAINT) { if ((r -= wt) < 0) { col = c; break } }
		const kind = col === 0x5b2a86 ? 1 : rnd() < 0.5 ? 0 : rnd() < 0.55 ? 1 : 2
		cars.push({ on: false, w: 0, dir: 0, s: 0, lane: 0, v: 0, vmax: 0, kind, col, k: 0, slot: -1 })
	}
	let pool = [], poolAt = null
	function refreshPool(cx, cz) {
		const out = [], r = Math.ceil(radius / CELL), gx = Math.floor(cx / CELL), gz = Math.floor(cz / CELL), seen = new Set()
		// only ways that come within reach (the cells' corners lie beyond it): else, out over the bay with roads only
		// in the corners, every spawn misses and is tried again for every idle car, every frame
		const R2 = radius * radius
		for (let i = gx - r; i <= gx + r; i++) for (let j = gz - r; j <= gz + r; j++) for (const id of cells.get(i + ',' + j) || []) {
			if (seen.has(id)) continue
			seen.add(id)
			if (ways[id].P.some(([x, z]) => (x - cx) ** 2 + (z - cz) ** 2 < R2)) out.push(id)
		}
		// weight: expected cars on it
		let sum = 0
		pool = out.map(id => { const w = ways[id], m = w.L * (w.one ? w.per : 2 * w.per) * DENSITY[w.k] / 100; sum += m; return { id, cum: sum } })
		pool.total = sum
		poolAt = [cx, cz]
	}
	function spawn(c, cx, cz, ahead = null) {
		if (!pool.length) return false // no roads within reach (out over the sea, or far off the map)
		for (let tries = 0; tries < 12; tries++) {
			const t = rnd() * pool.total
			let lo = 0, hi = pool.length - 1
			while (lo < hi) { const m = (lo + hi) >> 1; if (pool[m].cum < t) lo = m + 1; else hi = m }
			const w = ways[pool[lo].id], dir = w.one ? 0 : rnd() < 0.5 ? 0 : 1, s = rnd() * w.L
			const p = place(w, dir, s, 0), d = Math.hypot(p.x - cx, p.z - cz)
			if (d > radius) continue
			if (ahead && (p.x - cx) * ahead[0] + (p.z - cz) * ahead[1] < 0 && rnd() < 0.7) continue // rather in front of the camera
			Object.assign(c, { on: true, w: pool[lo].id, dir, s, lane: Math.floor(rnd() * w.per), k: w.k })
			c.vmax = SPEED[w.k] * (0.85 + 0.3 * rnd()); c.v = c.vmax * 0.8
			return true
		}
		return false
	}
	// at the end of its way: onto a connected one (not straight back unless it is a dead end)
	function turn(c) {
		const w = ways[c.w], key = c.dir ? w.a : w.b
		const opts = [], tot = []
		let sum = 0
		for (const o of ends.get(key) || []) {
			if (o.id === c.w) continue
			const nw = ways[o.id], dir = o.end === 0 ? 0 : 1
			if (dir === 1 && nw.one) continue // would drive against a one-way street
			const wt = TURN_W[nw.k] * (nw.k <= c.k + 1 ? 1 : 0.3)
			sum += wt; opts.push([o.id, dir]); tot.push(sum)
		}
		if (!opts.length) return false
		const t = rnd() * sum, i = tot.findIndex(x => x >= t)
		const [id, dir] = opts[i], nw = ways[id]
		c.s -= w.L; c.w = id; c.dir = dir; c.k = nw.k; c.lane = Math.min(c.lane, nw.per - 1)
		c.vmax = SPEED[nw.k] * (0.85 + 0.3 * rnd())
		return true
	}

	// ---- drawing ----
	const group = new THREE.Group()
	group.name = 'traffic'
	const material = carMaterial()
	const meshes = [0, 1, 2].map(k => {
		const m = new THREE.InstancedMesh(carGeometry(k), material, capacity)
		m.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
		m.count = 0; m.frustumCulled = false; m.castShadow = true; m.receiveShadow = true
		group.add(m)
		return m
	})
	// lamps: two heads, two tails per car, as additive points
	const lp = new Float32Array(capacity * 4 * 3), lc = new Float32Array(capacity * 4 * 3)
	const lg = new THREE.BufferGeometry()
	lg.setAttribute('position', new THREE.BufferAttribute(lp, 3).setUsage(THREE.DynamicDrawUsage))
	lg.setAttribute('color', new THREE.BufferAttribute(lc, 3).setUsage(THREE.DynamicDrawUsage))
	const lampMat = new THREE.ShaderMaterial({
		uniforms: { uNight: { value: 0 }, uScale: { value: 400 } },
		vertexShader: `
			#include <common>
			#include <logdepthbuf_pars_vertex>
			attribute vec3 color; varying vec3 vCol; uniform float uScale;
			void main() {
				vCol = color;
				vec4 mv = modelViewMatrix * vec4(position, 1.0);
				gl_Position = projectionMatrix * mv;
				gl_PointSize = max(1.6 * uScale / -mv.z, 1.4);
				#include <logdepthbuf_vertex>
			}`,
		fragmentShader: `
			#include <common>
			#include <logdepthbuf_pars_fragment>
			uniform float uNight; varying vec3 vCol;
			void main() {
				#include <logdepthbuf_fragment>
				float d = length(gl_PointCoord - 0.5) * 2.0;
				float a = smoothstep(1.0, 0.0, d); a *= a;
				gl_FragColor = vec4(vCol * (a * 1.2 + smoothstep(0.3, 0.0, d) * 2.0) * uNight, 1.0);
			}`,
		transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
	})
	const lamps = new THREE.Points(lg, lampMat)
	lamps.frustumCulled = false; lamps.renderOrder = 2
	group.add(lamps)

	const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v3 = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), up = new THREE.Vector3(0, 1, 0), colr = new THREE.Color()
	const lanesBuf = new Map()
	let lastFwd = [0, 1]

	function update(dt, { cam, sig, hour, night, viewportHeight, fwd }) {
		dt = Math.min(Math.max(dt, 0), 0.25)
		const cx = cam.x, cz = cam.z
		if (!poolAt || Math.hypot(cx - poolAt[0], cz - poolAt[1]) > CELL) refreshPool(cx, cz)
		if (fwd) lastFwd = fwd
		// how many cars the hour and the network around the camera call for
		const h0 = Math.floor(mod(hour, 24)), f = mod(hour, 1)
		const share = DAY[h0] + (DAY[(h0 + 1) % 24] - DAY[h0]) * f
		const want = Math.min(capacity, Math.round(pool.total * share * (cam.y > 600 ? 0.5 : 1)))
		let active = 0, misses = 0
		for (const c of cars) if (c.on) active++
		for (const c of cars) {
			// a few misses and the rest wait for the next frame (a long way only partly within reach misses often)
			if (active < want && !c.on) { if (misses < 24) { if (spawn(c, cx, cz)) active++; else misses++ } }
			else if (active > want && c.on && rnd() < 0.02) { c.on = false; active-- }
		}
		// order each lane, then move: follow the car ahead, stop at red lights
		lanesBuf.clear()
		for (const c of cars) {
			if (!c.on) continue
			const k = c.w * 16 + c.dir * 8 + c.lane
			let a = lanesBuf.get(k); if (!a) lanesBuf.set(k, a = []); a.push(c)
		}
		for (const a of lanesBuf.values()) {
			a.sort((x, y) => y.s - x.s) // front first
			for (let i = 0; i < a.length; i++) {
				const c = a[i], w = ways[c.w]
				let limit = Infinity // distance free ahead
				if (i > 0) limit = a[i - 1].s - c.s - GAP
				for (const st of w.stops[c.dir]) {
					if (st.s < c.s - 0.5) continue
					const ph = mod(sig + st.phase, CYCLE)
					if (ph >= GREEN + AMBER || (ph >= GREEN && st.s - c.s > c.v * c.v / (2 * DEC))) limit = Math.min(limit, st.s - c.s - HALF)
					break
				}
				// speed for the free distance (stopping distance), easing up and down
				const vfree = limit === Infinity ? c.vmax : Math.max(0, Math.sqrt(2 * DEC * Math.max(limit, 0)))
				const target = Math.min(c.vmax, vfree)
				c.v = target > c.v ? Math.min(target, c.v + ACC * dt) : Math.max(target, c.v - DEC * 2 * dt)
				c.s += Math.min(c.v * dt, Math.max(limit, 0) + 0.01)
			}
		}
		// ends of ways, and cars left far behind
		for (const c of cars) {
			if (!c.on) continue
			let guard = 0
			while (c.on && c.s > ways[c.w].L && guard++ < 4) if (!turn(c)) c.on = false
			if (!c.on) { spawn(c, cx, cz, lastFwd); continue }
			const p = place(ways[c.w], c.dir, c.s, 0)
			if (Math.hypot(p.x - cx, p.z - cz) > radius * 1.15) { if (!spawn(c, cx, cz, lastFwd)) c.on = false }
		}
		// draw
		const n = [0, 0, 0]
		let nl = 0
		for (const c of cars) {
			if (!c.on) continue
			const w = ways[c.w], p = place(w, c.dir, c.s, laneOff(w, c.lane))
			const mesh = meshes[c.kind], j = n[c.kind]++
			const y = 0.3 + p.h
			mesh.setMatrixAt(j, m4.compose(v3.set(p.x, y, p.z), q.setFromAxisAngle(up, Math.atan2(p.dx, p.dz)), one))
			mesh.setColorAt(j, colr.setHex(c.col))
			if (night > 0.02) {
				const g = ground(p.x, p.z) + y + 0.72, rx = p.dz * 0.62, rz = -p.dx * 0.62
				const braking = c.v < c.vmax * 0.5 ? 1.6 : 1
				for (const [along, s, cr, cg, cb] of [[2.2, 1, 1.7, 1.55, 1.25], [2.2, -1, 1.7, 1.55, 1.25], [-2.2, 1, 1.1 * braking, 0.06, 0.03], [-2.2, -1, 1.1 * braking, 0.06, 0.03]]) {
					lp[nl * 3] = p.x + p.dx * along + rx * s; lp[nl * 3 + 1] = g; lp[nl * 3 + 2] = p.z + p.dz * along + rz * s
					lc[nl * 3] = cr; lc[nl * 3 + 1] = cg; lc[nl * 3 + 2] = cb; nl++
				}
			}
		}
		meshes.forEach((m, k) => { m.count = n[k]; m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true })
		lg.setDrawRange(0, nl)
		lg.attributes.position.needsUpdate = true; lg.attributes.color.needsUpdate = true
		lampMat.uniforms.uNight.value = night; lampMat.uniforms.uScale.value = viewportHeight / 2
		lamps.visible = night > 0.02
		return n[0] + n[1] + n[2]
	}
	return { group, update, get count() { return cars.reduce((a, c) => a + c.on, 0) } }
}
