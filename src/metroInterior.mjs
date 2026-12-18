// Inside a metro car, for ride mode: the downloaded Baku metro car (ruzgvr96, Sketchfab, CC BY 4.0) in a scene
// of its own. The simulated metro runs underground, so outside the windows is a tunnel whose lamps stream past
// at the ridden train's speed; when the train stands at a station a lit platform with the station's name slides in.
// Drag to look round.
import * as THREE from 'three'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { loadGLB } from './glb.mjs?v=16'
import { terrainMode } from './terrain.mjs?v=7'

const LAMP_GAP = 8, TUNNEL_LEN = 360, PLAT_LEN = 110

function sign(text) {
	const c = document.createElement('canvas'); c.width = 1024; c.height = 160
	const g = c.getContext('2d')
	g.fillStyle = '#1c3f8f'; g.fillRect(0, 0, c.width, c.height)
	g.fillStyle = '#ffffff'; g.font = '600 92px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'
	g.fillText(text, c.width / 2, c.height / 2 + 4)
	const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4
	return t
}

export function createMetroInterior(url, canvas) {
	const scene = new THREE.Scene()
	scene.background = new THREE.Color(0x050608)
	scene.fog = new THREE.Fog(0x050608, 30, 150)
	const camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.05, 400)
	scene.add(new THREE.HemisphereLight(0xfff3df, 0x2a2622, 2.2))
	// the car's ceiling lights, a row along its length (the model's interior is 2.5 m high: lights at the car floor + 2.2)
	for (const z of [-8, -3, 2, 7]) { const l = new THREE.PointLight(0xfff1d6, 14, 9, 1.2); l.position.set(0, 1.05 + 2.2, z); scene.add(l) }

	// the car (an interior: no running gear): its long axis is z (about 21.5 m), its floor raised to platform
	// height, 1.05 m above the rail; travel is towards -z
	const car = new THREE.Group(); scene.add(car)
	const floor = 1.05
	car.position.y = floor
	loadGLB(url).then(m => {
		if (!m) return
		const box = new THREE.Box3().setFromObject(m)
		m.position.y = -box.min.y
		m.traverse(o => {
			if (!o.isMesh) return
			for (const mt of [].concat(o.material)) {
				if (mt.emissive && mt.emissiveIntensity > 1) mt.emissiveIntensity = 1
				// the windows are opaque panes in the model, and as glass they mirror the cabin: leave them out
				// so the tunnel and the platform show through
				if (/glass/.test(mt.name)) o.visible = false
				// a closed box round the whole car sits behind the window openings: never seen from inside
				if (mt.name === 'wall') o.visible = false
			}
		})
		car.add(m)
		terrainMode(car, 'off')
	})

	// tunnel: a ribbed tube, a cable run on each wall, lamps that move
	const tube = new THREE.Mesh(new THREE.CylinderGeometry(2.85, 2.85, TUNNEL_LEN, 28, 1, true).rotateX(Math.PI / 2),
		new THREE.MeshStandardMaterial({ color: 0x1c1b1a, roughness: 1, envMapIntensity: 0.05, side: THREE.BackSide }))
	tube.position.y = 1.6; scene.add(tube)
	const bed = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.3, TUNNEL_LEN), new THREE.MeshStandardMaterial({ color: 0x151412, roughness: 1, envMapIntensity: 0.05 }))
	bed.position.y = -0.15; scene.add(bed)
	for (const sx of [-1, 1]) for (const y of [0.9, 1.15, 1.4]) {
		const cable = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, TUNNEL_LEN), new THREE.MeshStandardMaterial({ color: 0x121212 }))
		cable.position.set(sx * 2.62, y, 0); scene.add(cable)
	}
	const NL = Math.ceil(TUNNEL_LEN / LAMP_GAP) * 2
	const lamps = new THREE.InstancedMesh(new THREE.BoxGeometry(0.16, 0.1, 1.4), new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 2.6, 1.9) }), NL)
	lamps.frustumCulled = false // its bounds would be taken before the lamps are placed
	scene.add(lamps)
	const dummy = new THREE.Object3D()

	// platform: a marble wall with the station's name, a lit edge, on the right side of travel
	const plat = new THREE.Group(); scene.add(plat)
	const platTop = new THREE.Mesh(new THREE.BoxGeometry(6, 1.1, PLAT_LEN), new THREE.MeshStandardMaterial({ color: 0xb9b2a6, roughness: 0.5 }))
	platTop.position.set(4.6, 0.55, 0); plat.add(platTop)
	const edge = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.04, PLAT_LEN), new THREE.MeshBasicMaterial({ color: 0xd9c25a }))
	edge.position.set(1.75, 1.12, 0); plat.add(edge)
	const wall = new THREE.Mesh(new THREE.BoxGeometry(0.4, 6, PLAT_LEN), new THREE.MeshStandardMaterial({ color: 0xe6dfd0, roughness: 0.35 }))
	wall.position.set(7.8, 3, 0); plat.add(wall)
	const ceil = new THREE.Mesh(new THREE.BoxGeometry(8, 0.3, PLAT_LEN), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 1.5, 1.35) }))
	ceil.position.set(4, 5.6, 0); plat.add(ceil)
	const platLight = new THREE.PointLight(0xfff4e2, 0, 40, 1.2); platLight.position.set(3, 4.5, 0); plat.add(platLight)
	const signMat = new THREE.MeshBasicMaterial({ color: 0xffffff })
	for (let z = -PLAT_LEN / 2 + 12; z < PLAT_LEN / 2; z += 22) {
		const s = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 0.66), signMat)
		s.position.set(7.58, 2.6, z); s.rotation.y = -Math.PI / 2; plat.add(s)
	}
	// each station its own: a marble from a small set, a frieze in its line's colour along the wall, and on
	// the pylon stations a row of square marble-clad columns along the platform (picked by the name's hash:
	// a likeness of the variety, not of each station)
	const MARBLES = [0xe6dfd0, 0xd9c7a8, 0xc9b6a8, 0xb9c2b4, 0xe9e6e1, 0xa89382, 0xcfc4b8]
	const wallMat = wall.material, floorMat = platTop.material
	const frieze = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.5, PLAT_LEN), new THREE.MeshStandardMaterial({ color: 0xe8322b, roughness: 0.5 }))
	frieze.position.set(7.57, 4.1, 0); plat.add(frieze)
	const colMat = new THREE.MeshStandardMaterial({ color: 0xe6dfd0, roughness: 0.3 })
	const NC = Math.floor(PLAT_LEN / 9)
	const cols = new THREE.InstancedMesh(new THREE.BoxGeometry(1.1, 4.5, 1.1), colMat, NC)
	for (let i = 0; i < NC; i++) { dummy.position.set(5.2, 1.1 + 2.25, -PLAT_LEN / 2 + 4.5 + i * 9); dummy.updateMatrix(); cols.setMatrixAt(i, dummy.matrix) }
	plat.add(cols)
	function styleStation(name, colour) {
		let h = 0; for (const ch of name) h = (h * 31 + ch.codePointAt(0)) >>> 0
		const m = MARBLES[h % MARBLES.length]
		wallMat.color.setHex(m); colMat.color.setHex(MARBLES[(h >> 3) % MARBLES.length])
		floorMat.color.setHex([0xb9b2a6, 0x8f8a84, 0xa59a8c][(h >> 6) % 3])
		frieze.material.color.set(colour || '#e8322b')
		cols.visible = (h >> 9) % 3 !== 0 // two in three stations here have pylons
	}
	plat.visible = false
	// the city's shaders lift everything onto the terrain: not in here
	terrainMode(scene, 'off')

	// state
	let active = false, last = null, lastId = null, speed = 0, run = 0, wasDwelling = false, platZ = 0, station = ''
	let yaw = -0.5, pitch = -0.05, drag = null
	canvas.addEventListener('pointerdown', e => { if (active) drag = { x: e.clientX, y: e.clientY } })
	addEventListener('pointerup', () => { drag = null })
	addEventListener('pointermove', e => {
		if (!active || !drag) return
		yaw -= (e.clientX - drag.x) * 0.004; pitch = Math.max(-1.2, Math.min(1.2, pitch - (e.clientY - drag.y) * 0.004))
		drag = { x: e.clientX, y: e.clientY }
	})

	function update(dt, train, proj) {
		if (!active || !train) return
		// speed from how far the train moved since the last frame (sim time can run fast: clamp)
		const [x, z] = proj(train.lon, train.lat)
		if (last && lastId === train.id && dt > 0) {
			const v = Math.min(25, Math.hypot(x - last[0], z - last[1]) / dt)
			speed += (v - speed) * Math.min(1, dt * 2)
		} else speed = 0
		last = [x, z]; lastId = train.id
		if (train.dwelling) speed = 0
		run = (run + speed * dt) % LAMP_GAP
		let i = 0
		for (let k = -NL / 4; k < NL / 4; k++) for (const sx of [-1, 1]) {
			dummy.position.set(sx * 2.55, 2.25, k * LAMP_GAP + run); dummy.updateMatrix(); lamps.setMatrixAt(i++, dummy.matrix)
		}
		lamps.instanceMatrix.needsUpdate = true
		// arrive: the platform runs in from ahead and stops alongside; leave: it slides away behind
		if (train.dwelling && !wasDwelling) {
			platZ = -PLAT_LEN * 0.9
			if (station !== train.next) { station = train.next; signMat.map?.dispose(); signMat.map = sign(station); signMat.needsUpdate = true; styleStation(station, train.colour) }
		}
		wasDwelling = train.dwelling
		if (train.dwelling) platZ += (0 - platZ) * Math.min(1, dt * 1.6)
		else platZ += speed * dt
		plat.visible = Math.abs(platZ) < PLAT_LEN * 1.5
		plat.position.z = platZ
		platLight.intensity = plat.visible ? 30 : 0
		// the station is wider than the tunnel: no tube while the platform is alongside
		const inStation = plat.visible && Math.abs(platZ) < PLAT_LEN * 0.6
		tube.visible = lamps.visible = !inStation
		// eye height of a seated passenger, a little off the car's centre line
		camera.position.set(-0.45, floor + 1.2, 2.2)
		camera.rotation.set(pitch, yaw, 0, 'YXZ')
	}
	let envReady = false
	function render(renderer) {
		if (!envReady) { const pm = new THREE.PMREMGenerator(renderer); scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture; pm.dispose(); envReady = true }
		renderer.render(scene, camera)
	}
	function resize(w, h) { camera.aspect = w / h; camera.updateProjectionMatrix() }
	function setActive(b) { active = b; last = null; speed = 0; yaw = -0.5; pitch = -0.05; wasDwelling = false; plat.visible = false }
	return { update, render, resize, setActive, scene, camera, car, get speed() { return speed }, get active() { return active } }
}
