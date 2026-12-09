// Minimal OPL reader (output of `osmium cat -f opl`): nodes, ways, relations, plus way stitching.
import fs from 'node:fs'

// OPL escapes non-alphanumerics as %<hex codepoint>%
const unesc = s => s.replace(/%([0-9a-f]+)%/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
const parseTags = t => {
	const tags = {}
	if (!t) return tags
	for (const kv of t.split(',')) {
		const i = kv.indexOf('=')
		if (i > 0) tags[unesc(kv.slice(0, i))] = unesc(kv.slice(i + 1))
	}
	return tags
}

export function readOpl(path) {
	const nodes = new Map() // id -> { lon, lat, tags }
	const ways = new Map() // id -> [nodeId]
	const wayTags = new Map() // id -> tags
	const rels = []
	for (const line of fs.readFileSync(path, 'utf8').split('\n')) {
		if (!line) continue
		const f = {}
		for (const part of line.split(' ')) f[part[0]] = part.slice(1)
		const kind = line[0]
		const id = f[kind]
		if (kind === 'n') nodes.set(id, { lon: +f.x, lat: +f.y, tags: parseTags(f.T) })
		else if (kind === 'w') {
			ways.set(id, f.N ? f.N.split(',').map(s => s.slice(1)) : [])
			wayTags.set(id, parseTags(f.T))
		} else if (kind === 'r') {
			const members = (f.M || '').split(',').filter(Boolean).map(m => {
				const at = m.indexOf('@')
				return { type: m[0], ref: m.slice(1, at), role: unesc(m.slice(at + 1)) }
			})
			rels.push({ id, timestamp: f.t, tags: parseTags(f.T), members })
		}
	}

	// Stitch way members into one ordered node-id list; `gaps` counts breaks in the chain.
	function stitch(wayIds) {
		const seqs = wayIds.map(id => ways.get(id)).filter(w => w && w.length > 1)
		if (!seqs.length) return {}
		const out = [...seqs[0]]
		if (seqs.length > 1) {
			const nx = seqs[1]
			const tail = out[out.length - 1]
			// orient the first way so its end touches the second
			if (tail !== nx[0] && tail !== nx[nx.length - 1] && (out[0] === nx[0] || out[0] === nx[nx.length - 1])) out.reverse()
		}
		let gaps = 0
		for (let i = 1; i < seqs.length; i++) {
			let w = seqs[i]
			const end = out[out.length - 1]
			if (w[w.length - 1] === end) w = [...w].reverse()
			else if (w[0] !== end) gaps++
			out.push(...(w[0] === end ? w.slice(1) : w))
		}
		return { ids: out, gaps }
	}

	const toLonLat = ids => ids.map(id => nodes.get(id)).filter(Boolean).map(n => [+n.lon.toFixed(6), +n.lat.toFixed(6)])

	return { nodes, ways, wayTags, rels, stitch, toLonLat }
}
