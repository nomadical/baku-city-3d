// Building colours (the Baku palette), shared by the OSM buildings and the GBA houses' worker.
// No three.js here, so a worker can import it: makePalette takes the colour class, THREE.Color on the page,
// Rgb in a worker (the same HSL maths, so the same colours).

// three.js Color.setHSL without the rest (it converts nothing in the default working colour space)
export class Rgb {
	constructor(r = 1, g = 1, b = 1) { this.r = r; this.g = g; this.b = b }
	setHSL(h, s, l) {
		h = ((h % 1) + 1) % 1; s = Math.max(0, Math.min(1, s)); l = Math.max(0, Math.min(1, l))
		if (s === 0) { this.r = this.g = this.b = l; return this }
		const p = l <= 0.5 ? l * (1 + s) : l + s - l * s, q = 2 * l - p
		this.r = hue2rgb(q, p, h + 1 / 3); this.g = hue2rgb(q, p, h); this.b = hue2rgb(q, p, h - 1 / 3)
		return this
	}
}
function hue2rgb(p, q, t) {
	if (t < 0) t += 1
	if (t > 1) t -= 1
	if (t < 1 / 6) return p + (q - p) * 6 * t
	if (t < 1 / 2) return q
	if (t < 2 / 3) return p + (q - p) * 6 * (2 / 3 - t)
	return p
}

export function makePalette(Color) {
	function wallColour(b, r1, r2) {
		const c = new Color()
		if (b.wc) return c.setHSL(b.wc[0], b.wc[1], b.wc[2]) // measured or set by hand (scripts/drop_temporary.mjs)
		// Soviet blocks (b.sov, buildingGeo.sovietType): five-storeys of sawn Absheron limestone (the shader
		// draws the blocks when r1 < 0.55) or grey panels; the taller panel blocks mostly repainted beige or
		// cream in the 2010s facade campaigns, some still raw grey concrete, a few white or pastel
		if (b.sov === 10 && r1 < 0.55) return c.setHSL(0.1 + r2 * 0.02, 0.34 + r2 * 0.12, 0.42 + r1 * 0.12)
		if (b.sov) {
			if (r2 < 0.5) return c.setHSL(0.1 + r1 * 0.02, 0.3 + r1 * 0.12, 0.46 + r1 * 0.06)   // beige / cream
			if (r2 < 0.8) return c.setHSL(0.09, 0.05, 0.4 + r1 * 0.08)                          // grey concrete
			if (r2 < 0.9) return c.setHSL(0.6, 0.04, 0.5 + r1 * 0.04)                           // white
			return r1 < 0.5 ? c.setHSL(0.04, 0.38, 0.44) : c.setHSL(0.56, 0.22, 0.44)           // peach / pale blue
		}
		if (b.g || (b.h >= 45 && (b.k === 0 || b.k === 2))) return c.setHSL(0.55 + r1 * 0.06, 0.22 + r2 * 0.14, 0.26 + r1 * 0.08) // glass/steel towers
		switch (b.k) {
			case 2: return r2 < 0.5 ? c.setHSL(0.09, 0.32, 0.36 + r1 * 0.08) : c.setHSL(0.06 + r1 * 0.5, 0.18, 0.36 + r1 * 0.06) // commercial
			case 3: return c.setHSL(0.58, 0.06, 0.32 + r1 * 0.08)              // industrial
			case 4: return c.setHSL(0.11, 0.42, 0.46 + r1 * 0.06)              // civic: pale cream stone
			case 5: return c.setHSL(0.07, 0.22, 0.28 + r1 * 0.08)              // sheds, garages
			case 8: return c.setHSL(0.095 + r2 * 0.02, 0.52 + r1 * 0.12, 0.44 + r1 * 0.07) // oil-boom stone houses: honey limestone
			case 9: return c.setHSL(0.098 + r2 * 0.018, 0.36 + r1 * 0.12, 0.47 + r1 * 0.08) // Old City houses: weathered Absheron limestone
			default:
				if (r2 < 0.56) return c.setHSL(0.095 + r1 * 0.025, 0.42 + r1 * 0.16, 0.34 + r1 * 0.1) // Absheron limestone
				if (r2 < 0.68) return c.setHSL(0.125, 0.5, 0.40 + r1 * 0.06)    // ochre-yellow paint
				if (r2 < 0.76) return c.setHSL(0.04, 0.45, 0.38 + r1 * 0.06)    // peach / salmon
				if (r2 < 0.82) return c.setHSL(0.56, 0.3, 0.40 + r1 * 0.06)     // pale blue
				if (r2 < 0.86) return c.setHSL(0.4, 0.22, 0.38 + r1 * 0.06)     // mint
				return c.setHSL(0.6, 0.05, 0.44 + r1 * 0.08)                    // white/grey plaster
		}
	}
	function roofColour(b, r1, r2) {
		const c = new Color()
		if (b.rc) return c.setHSL(b.rc[0], b.rc[1], b.rc[2]) // set by hand (scripts/drop_temporary.mjs)
		// the Old City's flat roofs: pale stone and lime screed, some patched with bitumen
		if (b.k === 9) return r1 < 0.9 ? c.setHSL(0.09, 0.2, 0.36 + r2 * 0.1) : c.setHSL(0.08, 0.07, 0.12 + r2 * 0.06)
		if (b.h < 8) { // old houses: painted tin
			if (r1 < 0.4) return c.setHSL(0.015, 0.55, 0.22 + r2 * 0.05)    // red
			if (r1 < 0.6) return c.setHSL(0.37, 0.4, 0.17 + r2 * 0.05)      // green
		}
		if (r1 > 0.85) return c.setHSL(0.08, 0.06, 0.19)                      // light concrete
		return c.setHSL(0.08, 0.07, 0.08 + r2 * 0.07)                         // bitumen / concrete flat roofs
	}
	// pitched tin roofs: rust red, painted green, galvanised grey, brown
	function tinColour(r1, r2) {
		const c = new Color(), v = r2 * 0.05
		if (r1 < 0.35) return c.setHSL(0.02, 0.5, 0.2 + v)
		if (r1 < 0.55) return c.setHSL(0.36, 0.32, 0.17 + v)
		if (r1 < 0.85) return c.setHSL(0.58, 0.05, 0.3 + v)
		return c.setHSL(0.06, 0.35, 0.16 + v)
	}
	return { wallColour, roofColour, tinColour }
}
