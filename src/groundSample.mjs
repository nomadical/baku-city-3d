// ground(x, z): the terrain height under a point, the same bilinear lookup as the shader's terrainH.
// No three.js, so a worker can build one from the height grid it was sent.
export function makeGround({ x0, z0, step, w, h }, data, on = true) {
	return function ground(x, z) {
		if (!on) return 0
		const fx = (x - x0) / step, fz = (z - z0) / step
		if (!(fx >= 0 && fz >= 0 && fx <= w - 1 && fz <= h - 1)) return 0
		const i = Math.min(Math.floor(fx), w - 2), j = Math.min(Math.floor(fz), h - 2), a = fx - i, b = fz - j, k = j * w + i
		return (data[k] * (1 - a) + data[k + 1] * a) * (1 - b) + (data[k + w] * (1 - a) + data[k + w + 1] * a) * b
	}
}
