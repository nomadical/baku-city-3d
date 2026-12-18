// Parts too small to see are not drawn: a mesh whose bounding sphere is under `hide` CSS pixels across on
// screen leaves layer 0 (every camera's, the shadow pass's too) until it grows past `show` (the gap keeps
// it from flickering at the edge). From afar most landmark parts are a few pixels: in the overview about a
// third of the landmark draws. Checked every `every` frames; meshes from models that load later are picked
// up on the next pass. Only meshes this hid get layer 0 back.
import * as THREE from 'three'

export function createTinyCull(root, { hide = 5, show = 6, every = 4 } = {}) {
	const hidden = new Set(), sphere = new THREE.Sphere()
	let frame = 0
	return {
		update(camera, cssHeight) {
			if (frame++ % every) return
			if (!camera.isPerspectiveCamera) { for (const o of hidden) o.layers.enable(0); hidden.clear(); return }
			const k = cssHeight / (2 * Math.tan(camera.fov * Math.PI / 360)), c = camera.position
			root.traverse(o => {
				if (!o.isMesh || o.isInstancedMesh || o.isBatchedMesh) return
				if (o.userData.inBatch) { hidden.delete(o); return } // batch.mjs draws it now, with its own minPx
				const g = o.geometry
				if (!g.boundingSphere) g.computeBoundingSphere()
				sphere.copy(g.boundingSphere).applyMatrix4(o.matrixWorld)
				const d = Math.max(1, sphere.center.distanceTo(c) - sphere.radius), px = 2 * sphere.radius * k / d
				if (hidden.has(o)) {
					if (px > show) { o.layers.enable(0); hidden.delete(o) }
				} else if (px < hide && o.layers.isEnabled(0)) { o.layers.disable(0); hidden.add(o) }
			})
			for (const o of hidden) if (!o.parent) hidden.delete(o) // removed (atlas, LOD swaps)
		},
		get hidden() { return hidden.size }
	}
}
