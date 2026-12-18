// Baku Funicular (data/landmarks.json funicular): Martyrs' Lane down to Bahram Gur, 455 m. The track
// follows the ground (smoothed), dives into the short tunnel under the hill near the top, and splits
// into the passing loop halfway, where the two counterbalanced cars meet. Simulated service on the
// virtual clock: a departure from both ends every 10 minutes, 4 minutes down (or up), Tuesday to
// Sunday 10:00-13:00 and 14:00-20:00 (funicular.az); out of hours the cars wait at the stations.
import * as THREE from 'three'
import { terrainMode } from './terrain.mjs?v=7'
import { bakuSeconds } from './metroSim.mjs?v=6'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

const HEADWAY = 600, TRIP = 240, HOURS = [[10, 13], [14, 20]]

// a car's track: points with distance s and height y (rail level)
function track(ring, proj, ground, tunnel) {
	const P = ring.map(([lon, lat]) => proj(lon, lat)), pts = []
	let s = 0
	for (let i = 0; i < P.length; i++) {
		if (i) s += Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1])
		pts.push({ x: P[i][0], z: P[i][1], s })
	}
	// resample every 2 m; height = ground smoothed over ~30 m, never under it outside the tunnel; in the
	// tunnel a straight run between the portals
	const L = s, out = []
	for (let d = 0, j = 0; d <= L + 1e-6; d = Math.min(L, d + 2) + (d >= L ? 1 : 0)) {
		while (j + 1 < pts.length - 1 && pts[j + 1].s < d) j++
		const a = pts[j], b = pts[j + 1], t = (d - a.s) / (b.s - a.s || 1)
		out.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, s: d })
		if (d >= L) break
	}
	const g = out.map(p => ground(p.x, p.z))
	for (let i = 0; i < out.length; i++) {
		let m = 0, n = 0
		for (let k = Math.max(0, i - 7); k <= Math.min(out.length - 1, i + 7); k++) { m += g[k]; n++ }
		out[i].y = Math.max(m / n, g[i]) + 0.4
	}
	const at = d => out[Math.min(out.length - 1, Math.round(d / 2))]
	const [t0, t1] = tunnel, y0 = at(t0).y, y1 = at(t1).y
	for (const p of out) if (p.s > t0 && p.s < t1) { p.y = y0 + (y1 - y0) * (p.s - t0) / (t1 - t0); p.tunnel = true }
	return { pts: out, L }
}

function pointAt(T, d) {
	const P = T.pts, i = Math.max(0, Math.min(P.length - 2, Math.floor(d / 2)))
	const a = P[i], b = P[i + 1], t = Math.max(0, Math.min(1, (d - a.s) / (b.s - a.s || 1)))
	return [a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t, b.x - a.x, b.y - a.y, b.z - a.z]
}

// rails, sleeper bed and the piers where the track stands over the ground; tunnel parts left out
function trackMesh(tracks, ground) {
	const pos = [], col = []
	const BED = [0.42, 0.41, 0.39], RAIL = [0.3, 0.3, 0.32], PIER = [0.62, 0.6, 0.56]
	const quad = (a, b, c, d, k) => { for (const p of [a, b, c, a, c, d]) { pos.push(...p); col.push(...k) } }
	const box = (a, b, w, y0, y1, k) => {
		// a strip from a to b, half width w, between heights y0 and y1 (relative to the rail line)
		const dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz) || 1, nx = -dz / l * w, nz = dx / l * w
		const A = [a.x + nx, a.z + nz], B = [b.x + nx, b.z + nz], C = [b.x - nx, b.z - nz], D = [a.x - nx, a.z - nz]
		quad([D[0], a.y + y1, D[1]], [C[0], b.y + y1, C[1]], [B[0], b.y + y1, B[1]], [A[0], a.y + y1, A[1]], k)
		quad([A[0], a.y + y0, A[1]], [A[0], a.y + y1, A[1]], [B[0], b.y + y1, B[1]], [B[0], b.y + y0, B[1]], k)
		quad([C[0], b.y + y0, C[1]], [C[0], b.y + y1, C[1]], [D[0], a.y + y1, D[1]], [D[0], a.y + y0, D[1]], k)
	}
	const done = []
	for (const T of tracks) {
		const P = T.pts
		for (let i = 0; i + 1 < P.length; i++) {
			const a = P[i], b = P[i + 1]
			if (a.tunnel || b.tunnel) continue
			// shared stretches once
			const mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2
			if (done.some(q => Math.hypot(q[0] - mx, q[1] - mz) < 0.5)) continue
			done.push([mx, mz])
			box(a, b, 1.3, -0.5, -0.1, BED)
			for (const off of [-0.6, 0.6]) {
				const dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz) || 1, ox = -dz / l * off, oz = dx / l * off
				box({ x: a.x + ox, y: a.y, z: a.z + oz }, { x: b.x + ox, y: b.y, z: b.z + oz }, 0.05, -0.1, 0.06, RAIL)
			}
			// a pier every 6 m where the track is more than a metre over the ground
			if (i % 3 === 0) {
				const g = ground(a.x, a.z)
				if (a.y - g > 1.2) box({ x: a.x, y: g, z: a.z }, { x: a.x + (b.x - a.x) * 0.15, y: g, z: a.z + (b.z - a.z) * 0.15 }, 0.5, -0.5, a.y - g - 0.5, PIER)
			}
		}
	}
	const geo = new THREE.BufferGeometry()
	geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
	geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
	geo.computeVertexNormals()
	const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide }))
	m.receiveShadow = true; m.castShadow = true
	return m
}

// a car: a body stepped like a staircase so its floors stay level on the slope, white with a glazed band
// (lit at night), on a dark undercarriage. Built along +z, floor at y = 0.
function carModel(uNight, slope) {
	const g = new THREE.Group()
	const body = new THREE.MeshStandardMaterial({ color: 0xeeeeea, roughness: 0.4, metalness: 0.2 })
	const glass = new THREE.MeshStandardMaterial({ color: 0x223040, roughness: 0.15, metalness: 0.5, emissive: 0xffd9a0, emissiveIntensity: 0 })
	glass.onBeforeCompile = sh => { sh.uniforms.uNight = uNight; sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uNight;').replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance = vec3(1.0, 0.85, 0.6) * uNight * 0.9;') }
	const under = new THREE.MeshStandardMaterial({ color: 0x2a2c30, roughness: 0.7 })
	const LEN = 12, STEPS = 4, seg = LEN / STEPS
	// the boxes joined per material: three draws a car (and three in the shadow pass) instead of thirteen
	const parts = new Map([[body, []], [glass, []], [under, []]])
	const box = (w, h, d, mat, x, y, z, rx = 0) => { const b = new THREE.BoxGeometry(w, h, d); if (rx) b.rotateX(rx); parts.get(mat).push(b.translate(x, y, z)) }
	for (let k = 0; k < STEPS; k++) {
		// each compartment's floor level: the car faces downhill (+z), so the track falls slope * z along
		// it; the compartments step down with it
		const z = -LEN / 2 + seg * (k + 0.5), dy = -slope * z
		box(2.6, 1.0, seg - 0.05, body, 0, dy + 0.5, z)
		box(2.62, 1.2, seg - 0.25, glass, 0, dy + 1.6, z)
		box(2.6, 0.35, seg - 0.05, body, 0, dy + 2.37, z)
	}
	box(2.2, 0.5, LEN - 0.6, under, 0, -0.25, 0, Math.atan(slope))
	for (const [mat, list] of parts) {
		const m = new THREE.Mesh(mergeGeometries(list, false), mat)
		m.castShadow = m.receiveShadow = true
		g.add(m)
		for (const b of list) b.dispose()
	}
	return g
}

const open = date => {
	const d = new Date(date.getTime() + 4 * 3600 * 1000).getUTCDay() // Baku: UTC+4
	return d !== 1
}

export function buildFunicular(spec, proj, ground, uNight) {
	const group = new THREE.Group()
	const tracks = [track(spec.a, proj, ground, spec.tunnel), track(spec.b, proj, ground, spec.tunnel)]
	group.add(trackMesh(tracks, ground))
	// average gradient, for the cars' stepped compartments
	const T = tracks[0], slope = Math.abs(T.pts.at(-1).y - T.pts[0].y) / T.L
	const cars = tracks.map(() => { const c = carModel(uNight, slope); group.add(c); return c })
	terrainMode(group, 'off')
	const fwd = new THREE.Vector3()
	return {
		group,
		// date: the virtual clock. Car 0 leaves the top on even departures, car 1 the bottom; they swap ends.
		update(date) {
			const sec = bakuSeconds(date)
			let k = 0, t = 0 // departure number of the day, progress 0..1
			const h = sec / 3600, inHours = open(date) && HOURS.some(([a, b]) => h >= a && h < b)
			if (inHours) {
				k = Math.floor(sec / HEADWAY); t = Math.min(1, (sec - k * HEADWAY) / TRIP)
			} else {
				// parked where the last trip of the day (or of the morning) left them
				const last = HOURS.filter(([, b]) => h >= b).at(-1)
				k = last ? last[1] * 3600 / HEADWAY - 1 : 0; t = last ? 1 : 0
			}
			// ease in and out (about 2.5 m/s at full speed)
			const e = t * t * (3 - 2 * t)
			tracks.forEach((T, i) => {
				const down = (k + i) % 2 === 0
				const d = (down ? e : 1 - e) * (T.L - 8) + 4
				const [x, y, z, dx, , dz] = pointAt(T, d)
				const c = cars[i]
				c.position.set(x, y + 0.6, z)
				// face downhill along the track, level (the compartments step with the slope)
				fwd.set(dx, 0, dz).normalize()
				c.rotation.set(0, Math.atan2(fwd.x, fwd.z), 0)
			})
		},
	}
}
