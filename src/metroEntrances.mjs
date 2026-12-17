// Metro entrances at street level (data/metro_entrances.json, scripts/build_metro_entrances.mjs): where the
// simulated trains stop, the city shows the way down. Underpass stairs: the flight sunk into the pavement
// behind a low granite parapet on three sides, a glass canopy on steel posts over it, lit below at night.
// Pavilion doors: a red M on the wall over the door (not on a downloaded station model, which has its own signs). Every entrance has an M totem, its sign box lit at night.
import * as THREE from 'three'
import * as BufferGeometryUtils from 'three/addons/utils/BufferGeometryUtils.js'
import { terrainMode } from './terrain.mjs?v=7'

const FLIGHT = 6, HALF_W = 1.2, PARAPET = 0.95, CANOPY_Y = 2.9

function mTexture() {
	const c = document.createElement('canvas'); c.width = c.height = 256
	const g = c.getContext('2d')
	g.fillStyle = '#f4f2ee'; g.beginPath(); g.roundRect(8, 8, 240, 240, 28); g.fill()
	g.fillStyle = '#d8232a'; g.font = '900 200px system-ui, Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'
	g.fillText('M', 128, 140)
	const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4
	return t
}
// the flight seen from above: treads getting darker towards the bottom, a lit landing at the far end
function stairTexture() {
	const c = document.createElement('canvas'); c.width = 64; c.height = 256
	const g = c.getContext('2d')
	for (let i = 0; i < 20; i++) {
		const y = i * 12.8, k = 1 - i / 22
		g.fillStyle = `rgb(${110 * k | 0},${104 * k | 0},${98 * k | 0})`; g.fillRect(0, y, 64, 12.8)
		g.fillStyle = `rgb(${50 * k | 0},${47 * k | 0},${44 * k | 0})`; g.fillRect(0, y + 10, 64, 2.8) // the riser's shadow
	}
	g.fillStyle = '#3a3a3a'; g.fillRect(0, 0, 5, 256); g.fillRect(59, 0, 5, 256) // handrail sides
	const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace
	return t
}

// a box in entrance space (x right, y up, z along the flight), moved to the world
function box(w, h, d, x, y, z, M) {
	const g = new THREE.BoxGeometry(w, h, d).translate(x, y, z)
	g.deleteAttribute('uv')
	return g.applyMatrix4(M)
}

export function buildMetroEntrances(doc, proj, ground, uNight) {
	const group = new THREE.Group()
	const stone = [], steel = [], glass = [], holes = [], signs = []
	const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1)
	for (const e of doc.entrances) {
		const [x, z] = proj(e.lon, e.lat)
		const fx = Math.sin(e.a), fz = Math.cos(e.a)
		if (e.k === 'stair') {
			// stand the whole entrance on the ground at the flight's middle
			const y = ground(x + fx * FLIGHT / 2, z + fz * FLIGHT / 2)
			M.compose(new THREE.Vector3(x, y, z), Q.setFromAxisAngle(up, e.a), one)
			// parapets: both sides and the far end; the near end stays open
			for (const s of [-1, 1]) stone.push(box(0.24, PARAPET, FLIGHT + 0.24, s * (HALF_W + 0.12), PARAPET / 2, FLIGHT / 2, M))
			stone.push(box(HALF_W * 2 + 0.48, PARAPET, 0.24, 0, PARAPET / 2, FLIGHT + 0.12, M))
			// coping on top of the parapets, a touch wider and lighter in the shader's eye: just steel-dark caps
			for (const s of [-1, 1]) steel.push(box(0.3, 0.05, FLIGHT + 0.3, s * (HALF_W + 0.12), PARAPET + 0.025, FLIGHT / 2, M))
			// canopy: four posts and a glass roof with a steel rim
			for (const s of [-1, 1]) for (const zz of [0.15, FLIGHT + 0.05]) steel.push(box(0.09, CANOPY_Y - PARAPET, 0.09, s * (HALF_W + 0.12), (CANOPY_Y + PARAPET) / 2, zz, M))
			steel.push(box(HALF_W * 2 + 0.9, 0.08, 0.1, 0, CANOPY_Y, -0.2, M), box(HALF_W * 2 + 0.9, 0.08, 0.1, 0, CANOPY_Y, FLIGHT + 0.4, M))
			for (const s of [-1, 1]) steel.push(box(0.1, 0.08, FLIGHT + 0.7, s * (HALF_W + 0.45), CANOPY_Y, FLIGHT / 2 + 0.1, M))
			glass.push(box(HALF_W * 2 + 0.8, 0.03, FLIGHT + 0.5, 0, CANOPY_Y + 0.05, FLIGHT / 2 + 0.1, M))
			// the opening: the flight drawn on a plane 0.3 m up (the drawn pavement stands a little above ground(); the parapet hides the lift)
			const hole = new THREE.PlaneGeometry(HALF_W * 2, FLIGHT).rotateX(-Math.PI / 2).translate(0, 0.3, FLIGHT / 2)
			holes.push(hole.applyMatrix4(M))
			stone.push(box(HALF_W * 2, 0.3, 0.06, 0, 0.15, 0.03, M)) // the top step's nosing at the open end
			// totem beside the open end
			totem(x - fx * 0.9 + fz * (HALF_W + 1.1), z - fz * 0.9 - fx * (HALF_W + 1.1), e.a)
		} else {
			// a pavilion door: the M on the wall over it, and a totem out in front, to one side
			const y = ground(x, z)
			M.compose(new THREE.Vector3(x, y, z), Q.setFromAxisAngle(up, e.a), one)
			if (e.m !== 0) { // (a downloaded station model has its own)
				signs.push(new THREE.PlaneGeometry(1.5, 1.5).translate(0, 3.6, 0.12).applyMatrix4(M))
				steel.push(box(1.7, 1.7, 0.1, 0, 3.6, 0.05, M))
			}
			totem(x + fx * 4 + fz * 2.5, z + fz * 4 - fx * 2.5, e.a)
		}
	}
	function totem(x, z, a) {
		const y = ground(x, z)
		const T = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(up, a), one)
		steel.push(box(0.14, 3.2, 0.14, 0, 1.6, 0, T), box(0.95, 0.95, 0.22, 0, 3.55, 0, T))
		for (const s of [-1, 1]) {
			const p = new THREE.PlaneGeometry(0.84, 0.84)
			if (s < 0) p.rotateY(Math.PI)
			signs.push(p.translate(0, 3.55, s * 0.115).applyMatrix4(T))
		}
	}

	const merge = (list, mat, shadow) => {
		if (!list.length) return null
		const m = new THREE.Mesh(BufferGeometryUtils.mergeGeometries(list, false), mat)
		m.castShadow = shadow; m.receiveShadow = true
		group.add(m)
		return m
	}
	merge(stone, new THREE.MeshStandardMaterial({ color: 0x7d736c, roughness: 0.7, envMapIntensity: 0.4 }), true)
	merge(steel, new THREE.MeshStandardMaterial({ color: 0x2c3034, roughness: 0.45, metalness: 0.6, envMapIntensity: 0.6 }), true)
	merge(glass, new THREE.MeshStandardMaterial({ color: 0x9db8c2, roughness: 0.08, metalness: 0.3, transparent: true, opacity: 0.35, depthWrite: false }), false)
	const stairTex = stairTexture()
	const holeMat = new THREE.MeshStandardMaterial({ map: stairTex, emissiveMap: stairTex, emissive: 0xffd9a0, emissiveIntensity: 0, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -8, polygonOffsetUnits: -8 }) // over the paving drawn on the same spot
	const hole = merge(holes, holeMat, false)
	const sTex = mTexture()
	const signMat = new THREE.MeshStandardMaterial({ map: sTex, emissiveMap: sTex, emissive: 0xffffff, emissiveIntensity: 0.1, roughness: 0.4 })
	const sign = merge(signs, signMat, false)
	// lit after dark: the sign boxes from inside, the underpass light coming up the stairs
	if (sign) sign.onBeforeRender = () => { signMat.emissiveIntensity = 0.1 + 0.5 * uNight.value; if (hole) holeMat.emissiveIntensity = 0.9 * uNight.value }
	terrainMode(group, 'off') // stood on the ground above
	return group
}
