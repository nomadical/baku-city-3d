// Walk mode: first-person on foot, with Half-Life's movement. The constants are HL1's (in its units,
// 1 unit = 1 inch): 320 u/s run, accelerate 10, friction 4, stop speed 100, gravity 800, a 45-unit jump,
// air acceleration capped at 30 u/s of wish speed (so air strafing works), 18-unit steps, ducking to
// a third of the speed, view bob and strafe roll. Shift walks, as in HL; V toggles noclip.
// Fly (F, or mode 'fly'): free flight with inertia and banking, faster the higher you are, Shift to
// boost, Space/E up, Ctrl/C/Q down, mouse wheel sets the cruise speed. Buildings still stop you.
// Collision is against solid prisms (building outlines with heights, the Old City wall, see
// walkColliders), in a 32 m grid.
import * as THREE from 'three'

const U = 0.0254 // metres per Half-Life unit
const HL = {
	maxspeed: 320 * U, walk: 0.3, duck: 1 / 3, accelerate: 10, airaccelerate: 10, aircap: 30 * U,
	friction: 4, stopspeed: 100 * U, gravity: 800 * U, jump: Math.sqrt(2 * 800 * 45) * U,
	radius: 16 * U, hull: 72 * U, duckHull: 36 * U, eye: 64 * U, duckEye: 30 * U, step: 18 * U,
	bob: 0.01, bobcycle: 0.8, bobup: 0.5, rollangle: 2 * Math.PI / 180, rollspeed: 200 * U, noclip: 3,
}
const CELL = 32

function inRing(x, z, P) {
	let c = false
	for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
		const [xi, zi] = P[i], [xj, zj] = P[j]
		if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c
	}
	return c
}
function ringDist(x, z, P) {
	let m = Infinity
	for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
		const [x1, z1] = P[j], [x2, z2] = P[i]
		const dx = x2 - x1, dz = z2 - z1, L2 = dx * dx + dz * dz || 1
		const t = Math.max(0, Math.min(1, ((x - x1) * dx + (z - z1) * dz) / L2))
		m = Math.min(m, Math.hypot(x - x1 - dx * t, z - z1 - dz * t))
	}
	return m
}

// ground(x, z): terrain height (terrain.mjs); collider bottoms/tops are in the same world heights
export function createWalk({ camera, canvas, colliders: getColliders, onHelp, onMode, ground = () => 0 }) {
	// spatial grid of collider indices, built the first time walk or fly starts: getColliders() may be
	// expensive (every building in the city) and most visits never leave the map
	let colliders = null, grid = null
	function ensureGrid() {
		if (grid) return
		colliders = typeof getColliders === 'function' ? getColliders() : getColliders
		grid = new Map()
		colliders.forEach((c, i) => {
			let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity
			for (const [x, z] of c.P) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z) }
			for (let gx = Math.floor(x0 / CELL); gx <= Math.floor(x1 / CELL); gx++)
				for (let gz = Math.floor(z0 / CELL); gz <= Math.floor(z1 / CELL); gz++) {
					const k = gx + ',' + gz
					if (!grid.has(k)) grid.set(k, [])
					grid.get(k).push(i)
				}
		})
	}
	const near = (x, z) => {
		const out = new Set()
		for (let gx = Math.floor((x - 1) / CELL); gx <= Math.floor((x + 1) / CELL); gx++)
			for (let gz = Math.floor((z - 1) / CELL); gz <= Math.floor((z + 1) / CELL); gz++)
				for (const i of grid.get(gx + ',' + gz) || []) out.add(i)
		return out
	}
	// does a circle of radius r at (x, z) overlap the collider's footprint (courtyards are open)?
	const overlaps = (c, x, z, r) => {
		const inside = inRing(x, z, c.P) && !c.holes.some(h => inRing(x, z, h) && ringDist(x, z, h) >= r)
		return inside || ringDist(x, z, c.P) < r
	}
	// highest top under the walker's footprint that is at or below `maxY` (roofs, kerbs), else the ground
	function floorAt(x, z, maxY) {
		let f = ground(x, z)
		for (const i of near(x, z)) {
			const c = colliders[i]
			if (c.top <= maxY + 1e-3 && c.top > f && overlaps(c, x, z, HL.radius * 0.5)) f = c.top
		}
		return f
	}
	// blocked at (x, z) for a body from y to y + h? Obstacles no higher than a step above y don't block.
	function blocked(x, z, y, h) {
		for (const i of near(x, z)) {
			const c = colliders[i]
			if (c.top <= y + HL.step || c.bottom >= y + h) continue
			if (overlaps(c, x, z, HL.radius)) return true
		}
		return false
	}

	const pos = new THREE.Vector3(), vel = new THREE.Vector3()
	let yaw = 0, pitch = 0, onGround = false, ducked = false, eye = HL.eye, noclip = false
	// engaged: mouse captured, or (where the browser refuses pointer lock) drag-to-look after a click
	let active = false, locked = false, dragLook = false, jumpHeld = false, bobTime = 0, roll = 0
	const engaged = () => locked || dragLook
	const keys = new Set()
	// flight: cruise speed (m/s at low altitude), smoothed turn rate for banking
	let flying = false, flySpeed = 25, turnRate = 0, lastYaw = 0

	function enter(from, lookTo, fly = false) {
		ensureGrid()
		active = true
		flying = fly
		if (fly) {
			// take off from where the camera is, looking where it looked
			const d = new THREE.Vector3().subVectors(lookTo, from)
			pos.set(from.x, Math.max(from.y - 1, ground(from.x, from.z) + 2), from.z)
			vel.set(0, 0, 0)
			yaw = Math.atan2(-d.x, -d.z); lastYaw = yaw
			pitch = Math.max(-0.5, Math.min(0.5, Math.atan2(d.y, Math.hypot(d.x, d.z)))) // start near level, even from a top-down map
			ducked = false; noclip = false
			camera.fov = 74; camera.near = 0.05; camera.updateProjectionMatrix()
			onHelp?.(!engaged())
			return
		}
		// start on the ground under where the camera was looking, at the nearest free spot
		let x = lookTo.x, z = lookTo.z
		outer: for (let r = 0; r < 200; r += 2)
			for (let a = 0; a < Math.PI * 2; a += r ? 2 / r : 7) {
				const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r
				if (!blocked(px, pz, ground(px, pz), HL.hull)) { x = px; z = pz; break outer }
			}
		pos.set(x, ground(x, z), z)
		vel.set(0, 0, 0)
		const d = new THREE.Vector3().subVectors(lookTo, from)
		yaw = Math.atan2(-d.x, -d.z)
		// facing a wall? turn to the most open direction, the nearest to the view on a tie
		const free = ang => { let r = 0; while (r < 40 && !blocked(x - Math.sin(ang) * (r + 1), z - Math.cos(ang) * (r + 1), pos.y, HL.hull)) r += 1; return r }
		if (free(yaw) < 15) {
			let best = yaw, bestR = -1
			for (let k = 0; k < 24; k++) {
				const ang = yaw + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * Math.PI / 12
				const r = free(ang)
				if (r > bestR + 2) { bestR = r; best = ang }
			}
			yaw = best
		}
		pitch = 0
		ducked = false; eye = HL.eye; noclip = false
		camera.fov = 74; camera.near = 0.05; camera.updateProjectionMatrix() // HL's 90° at 4:3
		onHelp?.(!engaged())
	}
	// switch between walking and flying in place: landing just means falling to the ground
	function setFlying(f) {
		flying = f
		if (!f) { onGround = false; vel.set(0, Math.min(vel.y, 0), 0); noclip = false }
		lastYaw = yaw
		onHelp?.(!engaged())
	}
	function exit() {
		active = false
		dragLook = false
		keys.clear()
		if (document.pointerLockElement === canvas) document.exitPointerLock()
		camera.fov = 55; camera.near = 1; camera.updateProjectionMatrix()
		camera.rotation.z = 0
		onHelp?.(null)
	}
	canvas.addEventListener('click', () => {
		if (!active || engaged()) return
		const fallback = () => { dragLook = true; onHelp?.(false) }
		try { const r = canvas.requestPointerLock(); if (r && r.catch) r.catch(fallback) } catch { fallback() }
	})
	document.addEventListener('pointerlockchange', () => {
		locked = document.pointerLockElement === canvas
		if (!locked) keys.clear()
		if (active && !dragLook) onHelp?.(!locked)
	})
	document.addEventListener('pointerlockerror', () => { if (active) { dragLook = true; onHelp?.(false) } })
	document.addEventListener('mousemove', e => {
		if (!locked && !(dragLook && e.buttons)) return
		yaw -= e.movementX * 0.0022
		pitch = Math.max(-1.55, Math.min(1.55, pitch - e.movementY * 0.0022))
	})
	const GAME = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyE', 'KeyQ', 'Space', 'ShiftLeft', 'ShiftRight', 'ControlLeft', 'ControlRight', 'KeyC', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'])
	addEventListener('keydown', e => {
		if (!active || !engaged()) return
		if (e.code === 'Escape' && dragLook) { dragLook = false; keys.clear(); onHelp?.(true); return }
		if (GAME.has(e.code)) { keys.add(e.code); e.preventDefault() }
		if (e.code === 'KeyV' && !e.repeat && !flying) { noclip = !noclip; vel.set(0, 0, 0) }
		if (e.code === 'KeyF' && !e.repeat) onMode?.(flying ? 'walk' : 'fly')
	})
	canvas.addEventListener('wheel', e => {
		if (!active || !flying) return
		flySpeed = Math.max(3, Math.min(400, flySpeed * (e.deltaY < 0 ? 1.25 : 0.8)))
		e.preventDefault()
	}, { passive: false })
	addEventListener('keyup', e => keys.delete(e.code))

	function accelerate(wish, wishspeed, accel, dt, cap = Infinity) {
		const cur = vel.x * wish.x + vel.z * wish.z
		const add = Math.min(wishspeed, cap) - cur
		if (add <= 0) return
		const a = Math.min(accel * dt * wishspeed, add)
		vel.x += a * wish.x; vel.z += a * wish.z
	}

	function update(dt) {
		if (!active) return
		dt = Math.min(dt, 0.05)
		const fwd = (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0)
		const side = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0)
		const fx = -Math.sin(yaw), fz = -Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw)

		if (flying) {
			// faster the higher you fly, so crossing the city from altitude doesn't take minutes
			const boost = keys.has('ShiftLeft') || keys.has('ShiftRight') ? 4 : 1
			const max = flySpeed * Math.min(12, Math.max(1, (pos.y - ground(pos.x, pos.z)) / 80)) * boost
			const up = (keys.has('Space') || keys.has('KeyE') ? 1 : 0) - (keys.has('ControlLeft') || keys.has('ControlRight') || keys.has('KeyC') || keys.has('KeyQ') ? 1 : 0)
			const cp = Math.cos(pitch), spn = Math.sin(pitch)
			let wx = fx * cp * fwd + rx * side, wy = spn * fwd + up, wz = fz * cp * fwd + rz * side
			const wl = Math.hypot(wx, wy, wz)
			if (wl > 1) { wx /= wl; wy /= wl; wz /= wl }
			const k = 1 - Math.exp(-dt * 2.5) // inertia: ease towards the wished velocity
			vel.x += (wx * max - vel.x) * k; vel.y += (wy * max - vel.y) * k; vel.z += (wz * max - vel.z) * k
			const steps = Math.max(1, Math.ceil(vel.length() * dt / 1.5))
			for (let s = 0; s < steps; s++) {
				const dx = vel.x * dt / steps, dz = vel.z * dt / steps
				const ny = Math.max(ground(pos.x, pos.z) + 0.5, pos.y + vel.y * dt / steps)
				if (!blocked(pos.x + dx, pos.z + dz, ny, 2)) { pos.x += dx; pos.z += dz; pos.y = ny }
				else if (!blocked(pos.x, pos.z, ny, 2)) { pos.y = ny; vel.x *= 0.5; vel.z *= 0.5 } // slide up/down the face
				else if (!blocked(pos.x + dx, pos.z, pos.y, 2)) { pos.x += dx; vel.z = 0 }
				else if (!blocked(pos.x, pos.z + dz, pos.y, 2)) { pos.z += dz; vel.x = 0 }
				else vel.set(0, 0, 0)
			}
			if (pos.y <= ground(pos.x, pos.z) + 0.5) vel.y = Math.max(vel.y, 0)
			// bank into turns
			let dy = yaw - lastYaw; lastYaw = yaw
			dy = Math.atan2(Math.sin(dy), Math.cos(dy))
			turnRate += (dy / Math.max(dt, 1e-3) - turnRate) * Math.min(1, dt * 6)
			const bankTo = Math.max(-0.45, Math.min(0.45, turnRate * 0.18 * Math.min(1, vel.length() / 15)))
			roll += (bankTo - roll) * Math.min(1, dt * 4)
			camera.position.set(pos.x, pos.y + 1, pos.z)
			camera.rotation.order = 'YXZ'
			camera.rotation.set(pitch, yaw, roll)
			return
		}

		if (noclip) {
			// fly where you look, three times run speed
			const sp = HL.maxspeed * HL.noclip
			const cp = Math.cos(pitch), sp2 = Math.sin(pitch)
			const up = (keys.has('Space') ? 1 : 0) - (keys.has('ControlLeft') || keys.has('ControlRight') || keys.has('KeyC') ? 1 : 0)
			pos.x += (fx * cp * fwd + rx * side) * sp * dt
			pos.z += (fz * cp * fwd + rz * side) * sp * dt
			pos.y = Math.max(ground(pos.x, pos.z), pos.y + (sp2 * fwd + up) * sp * dt)
			onGround = false
		} else {
			// duck: Ctrl or C; can't stand up under something
			const wantDuck = keys.has('ControlLeft') || keys.has('ControlRight') || keys.has('KeyC')
			if (wantDuck) ducked = true
			else if (ducked && !blocked(pos.x, pos.z, pos.y, HL.hull)) ducked = false
			const hull = ducked ? HL.duckHull : HL.hull

			// wish direction and speed
			let wx = fx * fwd + rx * side, wz = fz * fwd + rz * side
			const wl = Math.hypot(wx, wz)
			let wishspeed = 0
			if (wl > 0) {
				wx /= wl; wz /= wl
				wishspeed = HL.maxspeed * (keys.has('ShiftLeft') || keys.has('ShiftRight') ? HL.walk : 1) * (ducked ? HL.duck : 1)
			}
			const wish = { x: wx, z: wz }

			// jump needs a fresh press, as in HL
			const jump = keys.has('Space')
			if (onGround && jump && !jumpHeld) { vel.y = HL.jump; onGround = false }
			jumpHeld = jump

			if (onGround) {
				const sp = Math.hypot(vel.x, vel.z)
				if (sp > 0.001) {
					const control = sp < HL.stopspeed ? HL.stopspeed : sp
					const k = Math.max(sp - control * HL.friction * dt, 0) / sp
					vel.x *= k; vel.z *= k
				}
				accelerate(wish, wishspeed, HL.accelerate, dt)
			} else {
				accelerate(wish, wishspeed, HL.airaccelerate, dt, HL.aircap)
				vel.y -= HL.gravity * dt
			}

			// move in small steps; slide along whatever blocks
			const steps = Math.max(1, Math.ceil(Math.hypot(vel.x, vel.z) * dt / 0.2))
			for (let s = 0; s < steps; s++) {
				const dx = vel.x * dt / steps, dz = vel.z * dt / steps
				if (!blocked(pos.x + dx, pos.z + dz, pos.y, hull)) { pos.x += dx; pos.z += dz }
				else if (!blocked(pos.x + dx, pos.z, pos.y, hull)) { pos.x += dx; vel.z = 0 }
				else if (!blocked(pos.x, pos.z + dz, pos.y, hull)) { pos.z += dz; vel.x = 0 }
				else { vel.x = 0; vel.z = 0 }
			}
			// vertical: land on the floor (ground, a roof, a kerb you stepped onto), bump heads on ceilings
			const floor = floorAt(pos.x, pos.z, pos.y + HL.step)
			let ny = pos.y + vel.y * dt
			if (vel.y > 0 && blocked(pos.x, pos.z, ny, hull)) { ny = pos.y; vel.y = 0 }
			if (ny <= floor) { ny = floor; vel.y = 0; onGround = true }
			else if (onGround && pos.y - floor <= HL.step && vel.y <= 0) { ny = floor; vel.y = 0 } // walk down kerbs
			else onGround = false
			pos.y = ny
		}

		// view: eye height eases when ducking; HL's bob and strafe roll
		eye += ((ducked && !noclip ? HL.duckEye : HL.eye) - eye) * Math.min(1, dt * 10)
		const speed = Math.hypot(vel.x, vel.z)
		bobTime += dt
		let cyc = (bobTime % HL.bobcycle) / HL.bobcycle
		cyc = cyc < HL.bobup ? Math.PI * cyc / HL.bobup : Math.PI + Math.PI * (cyc - HL.bobup) / (1 - HL.bobup)
		let bob = (onGround && !noclip ? speed / U : 0) * HL.bob
		bob = Math.max(-7, Math.min(4, bob * 0.3 + bob * 0.7 * Math.sin(cyc))) * U
		const sideSpeed = vel.x * rx + vel.z * rz
		const want = noclip ? 0 : Math.sign(sideSpeed) * (Math.abs(sideSpeed) < HL.rollspeed ? Math.abs(sideSpeed) * HL.rollangle / HL.rollspeed : HL.rollangle)
		roll += (want - roll) * Math.min(1, dt * 12)
		camera.position.set(pos.x, pos.y + eye + bob, pos.z)
		camera.rotation.order = 'YXZ'
		camera.rotation.set(pitch, yaw, -roll)
	}

	// a point ahead of the walker, to hand the view to the orbit camera
	function ahead(v) {
		if (flying) { const d = Math.max(60, (pos.y - ground(pos.x, pos.z)) * 1.5), x = pos.x - Math.sin(yaw) * d, z = pos.z - Math.cos(yaw) * d; return v.set(x, ground(x, z), z) }
		return v.set(pos.x - Math.sin(yaw) * 40, pos.y, pos.z - Math.cos(yaw) * 40)
	}

	// colliders changed (houses that load late): rebuild the grid now if walking, else on the next enter
	function resetColliders() { grid = null; if (active) ensureGrid() }
	return { enter, exit, update, ahead, resetColliders, setFlying, get flying() { return flying }, get altitude() { return pos.y - ground(pos.x, pos.z) }, get flySpeed() { return flySpeed }, get active() { return active }, get locked() { return engaged() }, get noclip() { return noclip }, get speed() { return flying ? vel.length() : Math.hypot(vel.x, vel.z) } }
}
