// raw/agac/ (fetch_tree_inventory.mjs) -> data/tree_inventory.json, the format src/inventoryTrees.mjs reads.
// Can run at any point of the download: trees whose record hasn't arrived stand at their real position
// with the species and measurements unknown.
// Usage: node scripts/build_tree_inventory.mjs
import fs from 'node:fs'

const points = JSON.parse(fs.readFileSync('raw/agac/points.json')), rec = new Map()
for (const l of fs.readFileSync('raw/agac/details.jsonl', 'utf8').split('\n')) try { const r = JSON.parse(l); rec.set(r.no, r) } catch { /* blank or cut-off line */ }
const num = s => { const v = parseFloat(String(s ?? '').replace(',', '.')); return v > 0 ? v : null }
const species = [{}], index = new Map([['', 0]]), conditions = [null], trees = [], status = {}
let gone = 0
for (const [no, lon, lat] of points) {
	const r = rec.get(no)
	if (r) status[r.status] = (status[r.status] || 0) + 1
	if (r?.gone || (r?.status && r.status !== 'Mövcuddur')) { gone++; continue } // "exists"
	let s = 0, c = 0
	if (r) {
		const sp = { name: r.name || undefined, latin: r.latin || undefined, kind: r.kind || undefined, category: r.category || undefined }, k = JSON.stringify(sp)
		if (!index.has(k)) { index.set(k, species.length); species.push(sp) }
		s = index.get(k)
		c = conditions.indexOf(r.condition ?? null); if (c < 0) c = conditions.push(r.condition) - 1
	}
	trees.push([no, +lon.toFixed(6), +lat.toFixed(6), s, num(r?.height), num(r?.trunk), num(r?.age), c])
}
const known = trees.filter(t => t[3]).length, has = i => trees.filter(t => t[i]).length
fs.writeFileSync('data/tree_inventory.json', JSON.stringify({ source: 'Greenery Inventory Portal (agac.az), Ministry of Ecology and Natural Resources of Azerbaijan / IDEA', species, conditions, trees }).replaceAll('],[', '],\n['))
console.log(`${trees.length} trees (${known} with a record), ${gone} gone; height ${has(4)}, trunk ${has(5)}, age ${has(6)}; ${species.length - 1} species entries`, status, conditions)
