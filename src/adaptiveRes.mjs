// Adaptive resolution: when frames run long (a slow GPU, a big retina screen, the overview at night), the
// city is drawn at fewer pixels and scaled up; when they run short again, back up towards the full pixel
// ratio. The steps are a fifth of the ratio at a time (a fixed ladder from the full ratio down to the floor), at most one every 2 s down and 6 s up; a ratio that
// was too slow is not tried again for 30 s, so the picture doesn't pump between two levels.
// Only when the time goes to the GPU: a frame long because of the page's own work (the simulation, draw
// calls) isn't helped by fewer pixels, so then the ratio goes back up. The page's share is the time from
// update() to end() (the render call included); the rest of the frame is waiting, mostly on the GPU.
// Off with ?bench (fixed numbers) and with ?dpr=<ratio> (pinned).

export function adaptiveResolution(renderer, composer, { max, min, slowMs = 22, fastMs = 18 }) {
	const pinned = Number(new URLSearchParams(location.search).get('dpr')) || 0
	const off = /[?&]bench\b/.test(location.search) || pinned > 0
	const levels = [max]
	while (levels.at(-1) * 0.8 > min * 1.15) levels.push(+(levels.at(-1) * 0.8).toFixed(3))
	if (levels.at(-1) > min) levels.push(min)
	let level = 0, ratio = pinned || max, first = 0, ema = 0, work = 0, prev = 0, start = 0, lastChange = 0
	const failed = new Map() // level -> when it was too slow
	const apply = (i, now) => {
		level = i; const r = levels[i]
		ratio = r; lastChange = now; ema = work = 0
		renderer.setPixelRatio(r)
		composer.setPixelRatio(r)
	}
	if (pinned) { renderer.setPixelRatio(pinned); composer.setPixelRatio(pinned) }
	return {
		get ratio() { return ratio },
		get stats() { return { frameMs: ema, workMs: work } },
		max, levels,
		end() { // after the frame's render
			if (!start) return
			const w = performance.now() - start
			work = work ? work * 0.93 + w * 0.07 : w
			start = 0
		},
		update(now) {
			const dt = now - prev
			prev = now
			start = performance.now()
			if (!first) first = now
			if (now - first < 15000) return // loading: uploads and shader compiles, not the steady load
			if (off || dt <= 0 || dt > 250) return // the first frame, a hidden tab, a stall while loading
			ema = ema ? ema * 0.93 + dt * 0.07 : dt
			const since = now - lastChange
			if (since < 2000 || !work) return
			const gpuBound = ema - work > 0.35 * ema
			if (ema > slowMs && level < levels.length - 1 && gpuBound) {
				failed.set(level, now)
				apply(level + 1, now)
			} else if ((ema < fastMs || !gpuBound) && level > 0 && since > 6000) {
				if (now - (failed.get(level - 1) ?? -1e9) > 30000) apply(level - 1, now)
			}
		},
	}
}
