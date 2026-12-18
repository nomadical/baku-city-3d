#!/usr/bin/env node
// Benchmark: opens the city in headless Chrome with ?bench, which flies to five fixed views (street, overview and
// the boulevard promenade by day, the bay and the centre at night), lets each settle and samples it (src/profiler.mjs), then writes the
// result to bench/<date>-<commit>.json and prints a summary: frame times, draw calls and triangles (main view and
// shadow pass), and the systems that draw most.
//
//   node scripts/bench.mjs [--url http://localhost:8765/index.html] [--compare bench/<earlier>.json] [--headed]
//
// Needs the site served (any static server) and Chrome; no packages: Chrome is driven over its DevTools protocol
// with Node's own fetch and WebSocket. CHROME=<path> picks another browser binary. Counts (draws, triangles)
// are the same on every machine; times depend on the machine and on headless rendering, so compare runs made
// on the same machine, and not while it is busy: a load average over 4 (before or after the run) is warned about.
import { spawn, execSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir, loadavg } from 'node:os'
import { join, dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d }
const url = arg('url', 'http://localhost:8765/index.html') + '?bench'
const compare = arg('compare', null)
const headed = process.argv.includes('--headed')
const chrome = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const port = 9300 + Math.floor(Math.random() * 600)

const loadBefore = loadavg()[0]
const profile = mkdtempSync(join(tmpdir(), 'baku-bench-'))
const proc = spawn(chrome, [
	...(headed ? [] : ['--headless=new']),
	`--remote-debugging-port=${port}`, `--user-data-dir=${profile}`,
	'--window-size=1440,810', '--force-device-scale-factor=2',
	'--ignore-gpu-blocklist', '--enable-gpu', '--enable-precise-memory-info',
	'--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
	'--no-first-run', '--no-default-browser-check', 'about:blank',
], { stdio: 'ignore' })
const done = async code => {
	try { proc.kill() } catch {}
	await new Promise(r => { proc.once('exit', r); setTimeout(r, 3000) })
	try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }) } catch {}
	process.exit(code)
}
process.on('SIGINT', () => done(130))

const sleep = ms => new Promise(r => setTimeout(r, ms))
async function cdpTarget() {
	for (let i = 0; i < 50; i++) {
		try { return await (await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent(url)}`, { method: 'PUT' })).json() } catch { await sleep(200) }
	}
	throw new Error('Chrome did not open its DevTools port; set CHROME=<path to a Chrome binary>')
}

const target = await cdpTarget()
const ws = new WebSocket(target.webSocketDebuggerUrl)
await new Promise((ok, fail) => { ws.onopen = ok; ws.onerror = fail })
let id = 0
const waiting = new Map()
const errors = []
ws.onmessage = e => {
	const m = JSON.parse(e.data)
	if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id) }
	// the page's errors: printed with the result, since a throw in the render loop stops it
	if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text)
	if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push(m.params.args.map(a => a.value ?? a.description).join(' '))
}
const send = (method, params = {}) => new Promise(r => { const i = ++id; waiting.set(i, r); ws.send(JSON.stringify({ id: i, method, params })) })
const evaluate = async expr => (await send('Runtime.evaluate', { expression: expr, returnByValue: true })).result?.result?.value

await send('Runtime.enable')
await send('Page.bringToFront')
console.log(`bench: ${url}`)
const t0 = Date.now()
let res = null
while (!res && Date.now() - t0 < 8 * 60000) {
	await sleep(2000)
	const err = await evaluate(`document.getElementById('loading')?.textContent?.includes('rror') ? document.getElementById('loading').textContent : ''`)
	if (err) { console.error('page failed to load: ' + err); done(1) }
	res = await evaluate('window.__benchResult && JSON.stringify(window.__benchResult)')
}
if (!res) { console.error('no result after 8 minutes'); done(1) }
const result = JSON.parse(res)
result.gpu = await evaluate(`(() => { const gl = document.createElement('canvas').getContext('webgl2'); const e = gl && gl.getExtension('WEBGL_debug_renderer_info'); return e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : null })()`)

// live heap: after a full collection (the views' heap figures include whatever garbage is waiting)
await send('HeapProfiler.collectGarbage')
result.liveHeapMB = await evaluate('performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1e6) : null')

const sh = c => { try { return execSync(c, { cwd: root }).toString().trim() } catch { return '' } }
result.commit = sh('git rev-parse --short HEAD')
result.dirty = sh('git status --porcelain --untracked-files=no') !== ''
result.date = new Date().toISOString()
result.loadAvg = [+loadBefore.toFixed(2), +loadavg()[0].toFixed(2)] // 1-minute load average before and after
mkdirSync(join(root, 'bench'), { recursive: true })
const file = join('bench', `${result.date.slice(0, 10)}-${result.commit}${result.dirty ? '-dirty' : ''}.json`)
writeFileSync(join(root, file), JSON.stringify(result, null, 1))

// summary
const old = compare ? JSON.parse(readFileSync(resolve(root, compare), "utf8")) : null
const k = x => x >= 1e6 ? (x / 1e6).toFixed(2) + 'M' : x >= 1e3 ? (x / 1e3).toFixed(1) + 'k' : String(Math.round(x))
const f = (x, d = 1) => x == null ? '–' : x.toFixed(d)
const delta = (a, b) => b == null || a == null || !b ? '' : ` (${a >= b ? '+' : ''}${Math.round((a - b) / b * 100)}%)`
console.log(`\ncommit ${result.commit}${result.dirty ? ' + uncommitted changes' : ''}   ready in ${(result.readyMs / 1000).toFixed(1)} s   live heap ${result.liveHeapMB ?? '–'} MB${delta(result.liveHeapMB, old?.liveHeapMB)}   gpu: ${result.gpu || '?'}`)
for (const v of result.results) {
	const o = old?.results.find(x => x.view === v.view)
	console.log(`\n${v.view}`)
	console.log(`  fps ${f(v.fps)}${delta(v.fps, o?.fps)}   cpu frame ${f(v.cpuFrameMs)} ms (p95 ${f(v.cpuFrameP95)})   render cpu ${f(v.renderCpuMs)} ms   gpu ${f(v.gpuMs)} ms`)
	if (v.sections) console.log('  cpu ms: ' + Object.entries(v.sections).filter(([k]) => k !== 'render').slice(0, 9).map(([k, x]) => `${k} ${x.toFixed(2)}${o?.sections?.[k] != null ? ` (${o.sections[k].toFixed(2)})` : ''}`).join(' · '))
	console.log(`  draws ${v.calls}${delta(v.calls, o?.calls)} + shadow ${v.shCalls}${delta(v.shCalls, o?.shCalls)}   tris ${k(v.tris)}${delta(v.tris, o?.tris)} + shadow ${k(v.shTris)}${delta(v.shTris, o?.shTris)}`)
	console.log(`  heap ${v.heapMB} MB${delta(v.heapMB, o?.heapMB)}   programs ${v.programs}   geometries ${v.geometries}   textures ${v.textures}`)
	for (const r of v.systems.slice(0, 5)) console.log(`    ${String(r.calls).padStart(6)} draws ${String(r.shCalls).padStart(6)} shadow ${k(r.tris).padStart(7)} tris   ${r.label}`)
}
if (errors.length) console.log(`\npage errors (${errors.length}):\n  ` + [...new Set(errors)].slice(0, 8).join('\n  '))
if (Math.max(...result.loadAvg) > 4) console.log(`\nwarning: the machine was busy (load average ${result.loadAvg.join(' before, ')} after): times are not comparable, counts are`)
console.log(`\nwritten ${file}`)
ws.close()
done(0)
