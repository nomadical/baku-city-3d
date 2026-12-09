// Cinematic camera: a looping drone flight over Baku, a chase cam that rides a metro train, and
// 'follow' — the same chase cam locked onto any clicked vehicle (bus, metro or suburban train).
// Any mouse/touch input on the canvas hands control back to the free orbit camera.
import * as THREE from 'three'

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

export function createCinematic({ camera, controls, canvas, proj, onChange, onTarget }) {
	const posCurve = new THREE.CatmullRomCurve3(KEYS.map(k => new THREE.Vector3(...k[0])), true, 'centripetal')
	const lookCurve = new THREE.CatmullRomCurve3(KEYS.map(k => new THREE.Vector3(...k[1])), true, 'centripetal')
	let mode = 'free', droneT = 0, rideId = null
	// follow target: { kind: 'bus' | 'metro' | 'rail', id }; snap = jump there on the next frame
	let target = null, snap = false
	const look = new THREE.Vector3(), wantPos = new THREE.Vector3(), wantLook = new THREE.Vector3()
	let info = ''

	function setMode(m) {
		if (m === mode) return
		mode = m
		controls.enabled = m === 'free'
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
	canvas.addEventListener('pointerdown', () => setMode('free'))
	canvas.addEventListener('wheel', () => setMode('free'), { passive: true })

	function update(dt, trains, fleet = {}) {
		dt = Math.min(dt, 0.1) // no lurch after a stalled frame or a background tab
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
			const [x, z] = proj(t.lon, t.lat)
			const rad = t.bearing * Math.PI / 180
			const dx = Math.sin(rad), dz = -Math.cos(rad)
			wantPos.set(x - dx * 230, 120, z - dz * 230)
			wantLook.set(x + dx * 260, 20, z + dz * 260)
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
			wantPos.set(x - dx * back, up, z - dz * back)
			wantLook.set(x + dx * ahead, 10, z + dz * ahead)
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

	return { update, setMode, seek, follow, get mode() { return mode }, get info() { return info }, get target() { return target }, get current() { return mode === 'follow' ? current : null } }
}
