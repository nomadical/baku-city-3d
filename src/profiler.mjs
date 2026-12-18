// Frame profiler: draw calls and triangles per system, frame and render times, memory. Off until asked for:
// the overlay with the backquote key (`) or ?prof in the URL, the benchmark with ?bench (scripts/bench.mjs).
//
// Systems are the scene's top-level objects, each named after the line of index.html that added it
// ("scene.add(traffic.group)"): scene.add is wrapped at install, before anything is built, and the caller's
// line is read from the stack, so nothing has to be named by hand. Draws are counted by wrapping the
// renderer's renderBufferDirect, which every draw goes through (main view, shadow map, post passes), and
// charged to the top-level object they belong to; a draw with no scene (scene null) is the shadow pass.

export function installProfiler(scene) {
	const labelOf = new WeakMap() // top-level object -> "index.html:957"
	const add = scene.add.bind(scene)
	scene.add = (...objs) => {
		const line = callerLine(new Error().stack)
		for (const o of objs) if (o && !labelOf.has(o)) labelOf.set(o, line)
		return add(...objs)
	}

	let renderer = null, on = false, src = null
	const cache = new WeakMap() // any object -> its system's label
	const sys = new Map() // label -> { calls, tris, shCalls, shTris }
	let tot = { calls: 0, tris: 0, shCalls: 0, shTris: 0 }
	const frames = [] // [frame ms, render ms] of the last 240 frames
	let gpu = null, gpuMs = [] // EXT_disjoint_timer_query_webgl2 where the browser has it
	let renderStart = 0, frameStart = 0, query = null, pending = [], shadowFrame = false
	let markAt = 0, secNow = new Map(); const secs = new Map() // per-frame CPU time of the loop's sections (mark), last 240 frames each

	function systemOf(o) {
		let label = cache.get(o)
		if (label) return label
		let t = o
		while (t.parent && t.parent !== scene) t = t.parent
		label = t.parent === scene ? (labelOf.get(t) || '(unlabelled) ' + (t.name || t.type)) : 'post / overlays'
		cache.set(o, label)
		return label
	}

	// primitives one draw makes, the way three.js counts them (index or positions, draw range, group, instances)
	function prims(geometry, object, group) {
		const idx = geometry.index, pos = geometry.attributes.position
		if (!pos) return 0
		let start = geometry.drawRange.start, count = Math.min(idx ? idx.count : pos.count, geometry.drawRange.count)
		if (object.userData.drawnIndices !== undefined) count = object.userData.drawnIndices // a tile batch (batch.mjs): only its visible tiles' ranges
		if (group) { const s = Math.max(start, group.start), e = Math.min(start + count, group.start + group.count); count = Math.max(0, e - s) }
		const inst = object.isInstancedMesh ? object.count : geometry.isInstancedBufferGeometry ? Math.min(geometry.instanceCount, geometry._maxInstanceCount ?? Infinity) : 1
		const per = object.isMesh ? count / 3 : object.isLineSegments ? count / 2 : object.isLine ? count - 1 : count
		return Math.max(0, per) * inst
	}

	function wrap(r) {
		const orig = r.renderBufferDirect.bind(r)
		r.renderBufferDirect = (camera, scn, geometry, material, object, group) => {
			if (on && object.userData.drawnIndices !== 0) { // a batch with none of its tiles in view draws nothing
				const n = prims(geometry, object, group), label = systemOf(object), shadow = scn === null
				let s = sys.get(label)
				if (!s) sys.set(label, s = { calls: 0, tris: 0, shCalls: 0, shTris: 0 })
				if (shadow && !shadowFrame) { shadowFrame = true; for (const x of sys.values()) x.shCalls = x.shTris = 0; tot.shCalls = tot.shTris = 0 }
				if (shadow) { s.shCalls++; s.shTris += n; tot.shCalls++; tot.shTris += n } else { s.calls++; s.tris += n; tot.calls++; tot.tris += n }
			}
			return orig(camera, scn, geometry, material, object, group)
		}
	}

	const prof = {
		get on() { return on },
		labelOf: o => prof.name(labelOf.get(o) || ''), // the source line that added a top-level object
		attach(r) {
			renderer = r; wrap(r)
			const gl = r.getContext()
			const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2')
			if (ext) gpu = { gl, ext }
			if (/[?&]prof\b/.test(location.search)) prof.show(true)
			addEventListener('keydown', e => { if (e.key === '`' && !e.target.closest?.('input, textarea')) prof.show(!panel) })
		},
		// per frame, from the render loop: frameBegin at the top of tick, renderBegin/renderEnd round composer.render
		frameBegin() {
			if (!on) return
			// the last frame's sections, marks after the render included (labels)
			if (secNow.size) for (const [k, v] of secNow) { let a = secs.get(k); if (!a) secs.set(k, a = []); a.push(v); if (a.length > 240) a.shift() }
			frameStart = markAt = performance.now()
			secNow = new Map()
			// the shadow map is redrawn only every so often: its counts stay until the next shadow pass
			for (const s of sys.values()) s.calls = s.tris = 0
			tot.calls = tot.tris = 0
			shadowFrame = false
		},
		// the time since the last mark (or the frame's start) goes to section `name`
		mark(name) {
			if (!on) return
			const t = performance.now()
			secNow.set(name, (secNow.get(name) || 0) + t - markAt); markAt = t
		},
		renderBegin() {
			if (!on) return
			prof.mark('(before render)')
			renderStart = performance.now()
			if (gpu && !query) { query = gpu.gl.createQuery(); gpu.gl.beginQuery(gpu.ext.TIME_ELAPSED_EXT, query) }
		},
		renderEnd() {
			if (!on) return
			const t = performance.now()
			if (gpu && query) { gpu.gl.endQuery(gpu.ext.TIME_ELAPSED_EXT); pending.push(query); query = null }
			if (gpu) pending = pending.filter(q => {
				const gl = gpu.gl
				if (!gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) return true
				if (!gl.getParameter(gpu.ext.GPU_DISJOINT_EXT)) { gpuMs.push(gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6); if (gpuMs.length > 240) gpuMs.shift() }
				gl.deleteQuery(q); return false
			})
			secNow.set('render', t - renderStart); markAt = performance.now()
			frames.push([t - frameStart, t - renderStart, performance.now()])
			if (frames.length > 240) frames.shift()
			if (panel && t - drawnAt > 500) { draw(); drawnAt = t }
		},
		// this frame's counts, by system, most draw calls first
		snapshot() {
			const rows = [...sys.entries()].map(([label, s]) => ({ label: prof.name(label), ...s })).filter(r => r.calls + r.shCalls > 0)
			rows.sort((a, b) => (b.calls + b.shCalls) - (a.calls + a.shCalls))
			return { ...tot, rows }
		},
		// frame stats over the last `ms`
		stats(ms = 3000) {
			const now = performance.now(), f = frames.filter(x => now - x[2] < ms)
			const pick = i => f.map(x => x[i]).sort((a, b) => a - b)
			const ft = pick(0), rt = pick(1)
			const q = (a, p) => a.length ? a[Math.min(a.length - 1, Math.floor(a.length * p))] : null
			const avg = a => a.length ? a.reduce((s, x) => s + x, 0) / a.length : null
			const span = f.length > 1 ? f[f.length - 1][2] - f[0][2] : 0
			const info = renderer.info
			return {
				fps: span ? (f.length - 1) / span * 1000 : null,
				cpuFrameMs: avg(ft), cpuFrameP95: q(ft, 0.95), renderCpuMs: avg(rt),
				gpuMs: gpuMs.length ? avg(gpuMs.slice(-60)) : null,
				programs: info.programs.length, geometries: info.memory.geometries, textures: info.memory.textures,
				heapMB: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1e6) : null,
				pixelRatio: renderer.getPixelRatio(), size: [innerWidth, innerHeight],
				sections: Object.fromEntries([...secs].map(([k, a]) => { const b = a.slice(-Math.max(1, f.length)); return [k, +(b.reduce((s, x) => s + x, 0) / b.length).toFixed(2)] }).sort((x, y) => y[1] - x[1])),
			}
		},
		// a label "index.html:957" read as the source line that added it: "scene.add(traffic.group)"
		name(label) {
			const m = /^index\.html:(\d+)$/.exec(label)
			if (!m || !src) return label
			const text = (src[+m[1] - 1] || '').trim().replace(/\s+/g, ' ')
			return text.length > 70 ? text.slice(0, 67) + '…' : text + '  :' + m[1]
		},
		async source() {
			if (!src) src = (await (await fetch(location.pathname, { cache: 'no-store' })).text()).split('\n')
		},
		show(v) {
			if (v && !panel) {
				on = true; prof.source()
				panel = document.createElement('pre')
				panel.style.cssText = 'position:fixed;left:8px;bottom:8px;z-index:20;margin:0;padding:8px 10px;max-height:70vh;overflow:auto;background:rgba(8,12,18,.88);color:#cfe3f5;font:11px/1.35 ui-monospace,monospace;border-radius:6px;pointer-events:auto;white-space:pre'
				document.body.append(panel)
			} else if (!v && panel) { panel.remove(); panel = null; on = bench }
		},
		bench: null, // set below
	}
	let panel = null, drawnAt = 0, bench = false

	function draw() {
		const st = prof.stats(2000), sn = prof.snapshot()
		const f = (x, d = 1) => x == null ? '–' : x.toFixed(d)
		const k = x => x >= 1e6 ? (x / 1e6).toFixed(2) + 'M' : x >= 1e3 ? (x / 1e3).toFixed(1) + 'k' : String(Math.round(x))
		const lines = [
			`fps ${f(st.fps)}   frame ${f(st.cpuFrameMs)} ms (p95 ${f(st.cpuFrameP95)})   render cpu ${f(st.renderCpuMs)}   gpu ${f(st.gpuMs)}`,
			`draws ${sn.calls}   tris ${k(sn.tris)}   last shadow pass: draws ${sn.shCalls}, tris ${k(sn.shTris)}`,
			`programs ${st.programs}   geometries ${st.geometries}   textures ${st.textures}   heap ${st.heapMB ?? '–'} MB   dpr ${st.pixelRatio}`,
			'cpu by section (ms): ' + Object.entries(st.sections).slice(0, 8).map(([k, v]) => `${k} ${v.toFixed(1)}`).join('  '),
			'',
			'draws  shadow   tris     shadow   system',
		]
		for (const r of sn.rows.slice(0, 18)) lines.push(`${String(r.calls).padStart(5)}  ${String(r.shCalls).padStart(6)}  ${k(r.tris).padStart(7)}  ${k(r.shTris).padStart(7)}   ${r.label}`)
		panel.textContent = lines.join('\n')
	}

	// The benchmark: fixed views, each settled for a while (LODs, tiles, shadows) and then sampled.
	// go(view) is the page's own: it places the camera and sets the clock.
	prof.bench = async (views, go, { settle = 6000, sample = 4000 } = {}) => {
		bench = true; on = true
		await prof.source()
		const out = []
		for (const v of views) {
			await go(v)
			await new Promise(r => setTimeout(r, settle))
			const acc = new Map(); let n = 0
			const t0 = performance.now()
			while (performance.now() - t0 < sample) {
				await new Promise(r => requestAnimationFrame(r))
				const sn = prof.snapshot(); n++
				for (const r of sn.rows) { const a = acc.get(r.label) || { calls: 0, tris: 0, shCalls: 0, shTris: 0 }; a.calls += r.calls; a.tris += r.tris; a.shCalls += r.shCalls; a.shTris += r.shTris; acc.set(r.label, a) }
			}
			const rows = [...acc.entries()].map(([label, a]) => ({ label, calls: Math.round(a.calls / n), shCalls: Math.round(a.shCalls / n), tris: Math.round(a.tris / n), shTris: Math.round(a.shTris / n) }))
				.sort((a, b) => (b.calls + b.shCalls) - (a.calls + a.shCalls))
			const sum = key => rows.reduce((s, r) => s + r[key], 0)
			out.push({ view: v.name, ...prof.stats(sample), calls: sum('calls'), shCalls: sum('shCalls'), tris: sum('tris'), shTris: sum('shTris'), systems: rows })
		}
		bench = !!panel; on = !!panel
		return out
	}
	return prof
}

// the first stack frame outside this file: "index.html:957"
function callerLine(stack) {
	for (const l of String(stack).split('\n').slice(1)) {
		if (l.includes('profiler.mjs')) continue
		const m = /\/([^/\s?#)]+)(?:\?[^:\s)]*)?:(\d+):\d+\)?\s*$/.exec(l)
		if (m) return m[1] + ':' + m[2]
	}
	return '?'
}
