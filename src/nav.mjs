// Map controls in the style of a web map: compass (turns with the view, click for north up), zoom in
// and out, rotate, tilt between 3D and straight down, reset view, fullscreen, and a scale bar.
// They drive the orbit camera with short eased moves; any other camera mode hands over to it first.
import * as THREE from 'three'

export function createNav({ camera, controls, cine, home, els }) {
	const off = new THREE.Vector3(), sph = new THREE.Spherical()
	let goal = null // { theta, phi, radius, target? }
	const T = new THREE.Vector3(), U = new THREE.Vector3()

	function current() {
		off.subVectors(camera.position, controls.target)
		sph.setFromVector3(off)
		return { theta: sph.theta, phi: sph.phi, radius: sph.radius }
	}
	function move(change) {
		if (cine.mode !== 'free') cine.setMode('free')
		const c = goal || current()
		goal = { ...c, ...change(c) }
	}
	controls.addEventListener('start', () => { goal = null }) // the user grabbed the map

	const zoom = f => move(c => ({ radius: Math.max(15, Math.min(30000, c.radius * f)) }))
	const rotate = a => move(c => ({ theta: c.theta + a }))
	const north = () => move(c => ({ theta: Math.round(c.theta / (Math.PI * 2)) * Math.PI * 2 }))
	const tilt = () => move(c => ({ phi: c.phi > 0.2 ? 0.0001 : 0.95 }))
	const reset = () => move(() => {
		off.subVectors(home.position, home.target); sph.setFromVector3(off)
		return { theta: sph.theta, phi: sph.phi, radius: sph.radius, target: home.target.clone() }
	})
	function fullscreen() {
		if (document.fullscreenElement) document.exitFullscreen()
		else document.documentElement.requestFullscreen?.()
	}

	els.zoomIn.addEventListener('click', () => zoom(0.5))
	els.zoomOut.addEventListener('click', () => zoom(2))
	els.rotL.addEventListener('click', () => rotate(-Math.PI / 4))
	els.rotR.addEventListener('click', () => rotate(Math.PI / 4))
	els.compass.addEventListener('click', north)
	els.tilt.addEventListener('click', tilt)
	els.home.addEventListener('click', reset)
	els.full.addEventListener('click', fullscreen)
	document.addEventListener('fullscreenchange', () => els.full.setAttribute('aria-pressed', String(!!document.fullscreenElement)))

	function update(dt) {
		if (goal && cine.mode === 'free') {
			const k = 1 - Math.exp(-dt * 7)
			const c = current()
			let dth = goal.theta - c.theta
			dth = Math.atan2(Math.sin(dth), Math.cos(dth))
			const theta = c.theta + dth * k, phi = c.phi + (goal.phi - c.phi) * k
			const radius = Math.exp(Math.log(c.radius) + (Math.log(goal.radius) - Math.log(c.radius)) * k)
			if (goal.target) controls.target.lerp(goal.target, k)
			sph.set(radius, Math.max(0.0001, phi), theta)
			camera.position.copy(controls.target).add(off.setFromSpherical(sph))
			camera.lookAt(controls.target)
			const done = Math.abs(dth) < 1e-3 && Math.abs(goal.phi - phi) < 1e-3 && Math.abs(goal.radius / radius - 1) < 1e-3 &&
				(!goal.target || controls.target.distanceTo(goal.target) < 0.5)
			if (done) goal = null
		} else if (cine.mode !== 'free') goal = null

		// compass needle: north on screen. Heading from the camera's view direction, any mode.
		// looking straight down the view direction has no heading: use the screen's up direction then
		camera.getWorldDirection(T)
		U.set(0, 1, 0).applyQuaternion(camera.quaternion)
		const w = Math.abs(T.y)
		const heading = Math.atan2(T.x + U.x * w, -(T.z + U.z * w)) // 0 looking north, + turning east
		els.needle.style.transform = `rotate(${-heading}rad)`
		const top = cine.mode === 'free' && current().phi < 0.2
		els.tilt.textContent = top ? '3D' : '2D'
		els.tilt.title = top ? 'tilt to 3D (G)' : 'look straight down (G)'

		// scale bar: metres per pixel at the orbit target (only meaningful on the map)
		if (cine.mode === 'free') {
			const d = camera.position.distanceTo(controls.target)
			const mpp = 2 * d * Math.tan(camera.fov * Math.PI / 360) / innerHeight
			const raw = mpp * 90, p10 = Math.pow(10, Math.floor(Math.log10(raw)))
			const nice = [1, 2, 5, 10].map(m => m * p10).filter(v => v <= raw).pop() || p10
			els.scaleBar.style.width = (nice / mpp).toFixed(0) + 'px'
			els.scaleTxt.textContent = nice >= 1000 ? nice / 1000 + ' km' : nice + ' m'
			els.scale.hidden = false
		} else els.scale.hidden = true
	}

	return { update, zoom, rotate, north, tilt, reset, fullscreen }
}
