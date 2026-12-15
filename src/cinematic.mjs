// Cinematic camera: a looping drone flight over Baku, a chase cam that rides a metro train,
// 'follow' — the same chase cam locked onto any clicked vehicle (bus, metro or suburban train),
// 'sight' — fly to a landmark and circle it slowly, and 'walk' — first person on foot (walk.mjs).
// Any mouse/touch input on the canvas hands control back to the free orbit camera, except in walk.
import * as THREE from 'three'
import { SIGHTS } from './sights.mjs?v=4'

// [camera position, look-at] keyframes in scene metres (x east, z south, y up).
// Bay -> Flame Towers -> Old City -> boulevard -> White City -> high over the city -> back over the bay.
const KEYS = [
	[[1600, 420, 5200], [-400, 60, 1300]],
	[[-300, 300, 3600], [-1966, 120, 1752]],
	[[-1350, 210, 2500], [-1966, 130, 1752]],
	[[-2650, 240, 2250], [-1966, 120, 1752]],
	[[-2600, 320, 900], [-900, 40, 700]],
	[[-1500, 230, 1650], [400, 40, 200]],
	[[300, 230, 1450], [2200, 40, -300]],
	[[2400, 520, 2300], [800, 30, -600]],
	[[3200, 1150, 3600], [-600, 0, 400]],
]
const DRONE_SECONDS = 150

// ground(x, z): terrain height (terrain.mjs); every height above is relative to it
export function createCinematic({ camera, controls, canvas, proj, walk, onChange, onTarget, onSight, ground = () => 0 }) {
	const lift = ([x, y, z]) => new THREE.Vector3(x, y + ground(x, z), z)
	const posCurve = new THREE.CatmullRomCurve3(KEYS.map(k => lift(k[0])), true, 'centripetal')
	const lookCurve = new THREE.CatmullRomCurve3(KEYS.map(k => lift(k[1])), true, 'centripetal')
	let mode = 'free', droneT = 0, rideId = null, riding = null, inside = false
	// follow target: { kind: 'bus' | 'metro' | 'rail', id }; snap = jump there on the next frame
	let target = null, snap = false
	const look = new THREE.Vector3(), wantPos = new THREE.Vector3(), wantLook = new THREE.Vector3()
	let info = ''

	// sightseeing: current stop, orbit angle, and the flight there
	let sight = null, sightAng = 0, flight = null
	const focus = new THREE.Vector3(), goal = new THREE.Vector3()
	const ease = t => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2

	const firstPerson = x => x === 'walk' || x === 'fly'
	function setMode(m) {
		if (m === mode) return
		// walk <-> fly: same body, take off or drop to the ground where you are
		if (firstPerson(mode) && firstPerson(m)) { mode = m; walk.setFlying(m === 'fly'); info = ''; onChange?.(mode); return }
		if (firstPerson(mode)) {
			const flew = walk.flying
			walk.ahead(look)
			walk.exit()
			// from the street, step back up to an overview; from the air, stay put
			if (!flew) camera.position.set(look.x + 60, 45 + ground(look.x + 60, look.z + 60), look.z + 60)
		}
		const prev = mode
		mode = m
		controls.enabled = m === 'free'
		if (firstPerson(m)) walk.enter(camera.position.clone(), (prev === 'free' ? controls.target : look).clone(), m === 'fly')
		if (m !== 'sight') sight = null
		if (m === 'free') {
			// hand the current view to OrbitControls so there is no jump
			controls.target.copy(look)
			controls.update()
		}
		if (m === 'drone') {
			// start the loop at the keyframe nearest the current camera so the cut is short
			let best = 0, bd = Infinity
			for (let i = 0; i < 200; i++) { const d = posCurve.getPoint(i / 200).distanceTo(camera.position); if (d < bd) { bd = d; best = i / 200 } }
			droneT = best
			look.copy(controls.target)
		}
		if (m === 'ride') { rideId = null; look.copy(controls.target) }
		if (m !== 'follow') target = null
		info = ''
		onChange?.(mode)
	}
	function follow(t, { jump = false } = {}) {
		target = { kind: t.kind, id: t.id }
		snap = jump
		if (mode !== 'follow') { mode = 'follow'; controls.enabled = false; look.copy(controls.target); info = ''; onChange?.(mode) }
	}
	// same trip if it still runs; else the next vehicle on the same route and direction, then the same route
	function resolve(fleet) {
		const list = fleet[target.kind] || []
		let v = list.find(x => x.id === target.id)
		if (v) return { v, swapped: false }
		const group = x => target.kind === 'bus' ? x.route + ':' + x.direction : x.id.split(':')[0]
		const [a, b] = target.id.split(':')
		const want = target.kind === 'bus' ? a + ':' + b : a
		v = list.find(x => group(x) === want) || (target.kind === 'bus' ? list.find(x => x.route === a) : null)
		return v ? { v, swapped: true } : null
	}
	// fly to a sight (index or id) and circle it
	function visit(which) {
		const i = typeof which === 'number' ? ((which % SIGHTS.length) + SIGHTS.length) % SIGHTS.length : SIGHTS.findIndex(s => s.id === which)
		if (i < 0) return
		if (mode !== 'sight') { look.copy(mode === 'free' ? controls.target : look); setMode('sight') }
		sight = { ...SIGHTS[i], index: i }
		const [x, z] = proj(...sight.at)
		focus.set(x, sight.y + ground(x, z), z)
		// arrive from the side the camera is on, so the flight is short and the turn small
		sightAng = Math.atan2(camera.position.z - z, camera.position.x - x)
		const dist = camera.position.distanceTo(focus)
		flight = { t: 0, dur: Math.min(6, Math.max(2, dist / 900)), from: camera.position.clone(), fromLook: look.clone(), lift: Math.min(dist * 0.25, 700) }
		info = `${sight.name} · ${sight.note}`
		onSight?.(sight)
	}
	const nextSight = d => visit(sight ? sight.index + d : 0)
	// inside a metro car, dragging looks round the car (metroInterior.mjs) and does not hand back the camera
	canvas.addEventListener('pointerdown', () => { if (!firstPerson(mode) && !inside) setMode('free') })
	canvas.addEventListener('wheel', () => { if (!firstPerson(mode) && !inside) setMode('free') }, { passive: true })

	function update(dt, trains, fleet = {}) {
		dt = Math.min(dt, 0.1) // no lurch after a stalled frame or a background tab
		if (firstPerson(mode)) { walk.update(dt); return }
		if (mode === 'sight' && sight) {
			sightAng += dt * Math.PI * 2 / 120 // a slow lap every two minutes
			goal.set(focus.x + Math.cos(sightAng) * sight.r, focus.y + sight.up, focus.z + Math.sin(sightAng) * sight.r)
			if (flight) {
				flight.t += dt / flight.dur
				const p = ease(Math.min(flight.t, 1))
				camera.position.lerpVectors(flight.from, goal, p)
				camera.position.y += Math.sin(Math.PI * p) * flight.lift
				look.lerpVectors(flight.fromLook, focus, ease(Math.min(flight.t * 1.25, 1)))
				if (flight.t >= 1) flight = null
			} else {
				camera.position.copy(goal)
				look.copy(focus)
			}
			camera.lookAt(look)
			return
		}
		if (mode === 'drone') {
			droneT = (droneT + dt / DRONE_SECONDS) % 1
			wantPos.copy(posCurve.getPoint(droneT))
			wantLook.copy(lookCurve.getPoint(droneT))
			const k = 1 - Math.exp(-dt * 2.5)
			camera.position.lerp(wantPos, k)
			look.lerp(wantLook, k)
			camera.lookAt(look)
		} else if (mode === 'ride') {
			let t = trains.find(x => x.id === rideId)
			if (!t) {
				// pick a moving Red line train in the centre first, any moving train otherwise
				const moving = trains.filter(x => x.moving)
				t = moving.find(x => x.ref === '1') || moving[0] || trains[0]
				if (!t) return
				rideId = t.id
			}
			riding = t
			const [x, z] = proj(t.lon, t.lat)
			const rad = t.bearing * Math.PI / 180
			const dx = Math.sin(rad), dz = -Math.cos(rad)
			const g = ground(x, z)
			wantPos.set(x - dx * 230, 120 + g, z - dz * 230)
			wantLook.set(x + dx * 260, 20 + g, z + dz * 260)
			const k = 1 - Math.exp(-dt * 1.8)
			camera.position.lerp(wantPos, k)
			look.lerp(wantLook, 1 - Math.exp(-dt * 1.2))
			camera.lookAt(look)
			info = describe('metro', t)
		} else if (mode === 'follow' && target) {
			const r = resolve(fleet)
			if (!r) { info = 'trip ended, nothing running on this route right now'; return }
			const v = r.v
			if (r.swapped || v.id !== target.id) { target.id = v.id; onTarget?.({ kind: target.kind, id: v.id }, r.swapped) }
			const [x, z] = proj(v.lon, v.lat)
			const rad = v.bearing * Math.PI / 180
			const dx = Math.sin(rad), dz = -Math.cos(rad)
			// buses are small and on streets: a lower, closer chase than trains
			const [back, up, ahead] = target.kind === 'bus' ? [110, 55, 160] : [230, 120, 260]
			const g = ground(x, z)
			wantPos.set(x - dx * back, up + g, z - dz * back)
			wantLook.set(x + dx * ahead, 10 + g, z + dz * ahead)
			if (snap) { camera.position.copy(wantPos); look.copy(wantLook); snap = false }
			camera.position.lerp(wantPos, 1 - Math.exp(-dt * 1.8))
			look.lerp(wantLook, 1 - Math.exp(-dt * 1.2))
			camera.lookAt(look)
			info = describe(target.kind, v)
			current = v
		}
	}

	let current = null
	function describe(kind, v) {
		if (kind === 'bus') return `Bus ${v.route} → ${v.destination.split(' - ').pop()} · ${Math.round(v.progress * 100)}% of the way`
		const line = kind === 'rail' ? `Suburban ${v.ref}` : (v.ref === '1' ? 'Red' : v.ref === '2' ? 'Green' : v.ref === '2B' ? 'Green shuttle' : 'Purple') + ' line'
		return `${line} to ${v.terminus} · ${v.dwelling ? 'at' : 'next'} ${v.next}`
	}

	// jump to a point of the flight (0..1); handy for recording a specific shot
	function seek(t) { droneT = ((t % 1) + 1) % 1; camera.position.copy(posCurve.getPoint(droneT)); look.copy(lookCurve.getPoint(droneT)) }

	return { update, setMode, seek, follow, visit, nextSight, sights: SIGHTS, get sight() { return sight }, get mode() { return mode }, get info() { return info }, get target() { return target }, get current() { return mode === 'follow' ? current : null }, get riding() { return mode === 'ride' ? riding : null }, set inside(b) { inside = b }, get inside() { return inside } }
}
