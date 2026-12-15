import fs from 'fs'
const d = JSON.parse(fs.readFileSync(process.argv[2],'utf8'))
const key = p => p[0].toFixed(7)+','+p[1].toFixed(7)

function chainWays(ways){
  const byStart = new Map()
  ways.forEach((a,i)=>{ const k=key(a[0]); if(!byStart.has(k))byStart.set(k,[]); byStart.get(k).push(i) })
  const used=new Array(ways.length).fill(false), chains=[]
  for(let i=0;i<ways.length;i++){ if(used[i])continue
    let c=ways[i].slice(); used[i]=true; let grew=true
    while(grew){ grew=false; const ek=key(c[c.length-1])
      const cand=(byStart.get(ek)||[]).find(j=>!used[j])
      if(cand!=null){ used[cand]=true; c=c.concat(ways[cand].slice(1)); grew=true } }
    chains.push(c)
  }
  return chains
}

const coastWays = d.elements.filter(e=>e.type==='way'&&e.tags&&e.tags.natural==='coastline')
  .map(w=>(w.geometry||[]).map(p=>[p.lon,p.lat])).filter(a=>a.length>1)
const chains = chainWays(coastWays)
const open = chains.filter(c=>key(c[0])!==key(c[c.length-1])).sort((a,b)=>b.length-a.length)
const closed = chains.filter(c=>key(c[0])===key(c[c.length-1])).sort((a,b)=>b.length-a.length)

// stitch the two mainland open chains at their shared junction into one south->north coast
let [A,B] = open   // A: [49.321,39.635]->[50.308,40.322]; B:[50.308,40.322]->[49.513,40.725]
let coast
if(key(A[A.length-1])===key(B[0])) coast = A.concat(B.slice(1))
else if(key(B[B.length-1])===key(A[0])) coast = B.concat(A.slice(1))
else coast = A.concat(B) // fallback
// ensure ordered south(low lat) -> north(high lat) at the ends
if(coast[0][1] > coast[coast.length-1][1]) coast.reverse()

// close the sea ring by arcing far to the EAST (sea side) from north end back to south end
const n = coast[coast.length-1], s = coast[0]
const EAST = 50.60
const ring = coast.concat([[EAST, n[1]],[EAST, s[1]]]) // ...north -> far-NE -> far-SE -> (implicit back to south start)

// orientation & point-in-polygon test
function area(r){ let a=0; for(let i=0,j=r.length-1;i<r.length;j=i++) a+=(r[j][0]*r[i][1]-r[i][0]*r[j][1]); return a/2 }
function inside(r,x,y){ let c=false; for(let i=0,j=r.length-1;i<r.length;j=i++){ const xi=r[i][0],yi=r[i][1],xj=r[j][0],yj=r[j][1]
  if(((yi>y)!==(yj>y)) && (x<(xj-xi)*(y-yi)/(yj-yi)+xi)) c=!c } return c }
const seaPt=[50.05,40.33], downtown=[49.84,40.38], bayPt=[49.86,40.36]
console.log('ring pts:', ring.length, 'signed area:', area(ring).toFixed(4))
console.log('open-sea [50.05,40.33] inside(water)?', inside(ring,...seaPt))
console.log('downtown [49.84,40.38] inside(water)?', inside(ring,...downtown))
console.log('bay-ish [49.86,40.36] inside(water)?', inside(ring,...bayPt))

// lakes: closed natural=water ways, keep those with enough points & area, clipped loosely to scene
const BB={w:49.60,s:40.15,e:50.35,n:40.70}
const inBB = p => p[0]>=BB.w&&p[0]<=BB.e&&p[1]>=BB.s&&p[1]<=BB.n
const lakeWays = d.elements.filter(e=>e.type==='way'&&e.tags&&e.tags.natural==='water')
  .map(w=>({r:(w.geometry||[]).map(p=>[p.lon,p.lat]), name:w.tags.name||''}))
  .filter(o=>o.r.length>=6 && key(o.r[0])===key(o.r[o.r.length-1]))
  .filter(o=>o.r.some(inBB) && Math.abs(area(o.r))>2e-7) // drop tiny ponds
// and lakes mapped as multipolygon relations (Böyükşor): outer member ways chained into closed rings,
// a member joined at either end (members need not run the same way); inner rings (islets) are left out
function ringsOf(members){
  const parts = members.filter(m=>m.type==='way'&&m.role!=='inner'&&m.geometry).map(m=>m.geometry.map(p=>[p.lon,p.lat]))
  const rings = []
  while(parts.length){
    let c = parts.shift(), grew = true
    while(grew && key(c[0])!==key(c[c.length-1])){
      grew = false
      const e = key(c[c.length-1])
      const i = parts.findIndex(q=>key(q[0])===e||key(q[q.length-1])===e)
      if(i<0) break
      let q = parts.splice(i,1)[0]; if(key(q[0])!==e) q = q.slice().reverse()
      c = c.concat(q.slice(1)); grew = true
    }
    if(key(c[0])===key(c[c.length-1])) rings.push(c)
  }
  return rings
}
const relLakes = d.elements.filter(e=>e.type==='relation'&&e.tags&&e.tags.natural==='water')
  .flatMap(r=>ringsOf(r.members||[]).map(ring=>({r:ring, name:r.tags.name||''})))
  .filter(o=>o.r.length>=6 && o.r.some(inBB) && Math.abs(area(o.r))>2e-7)
lakeWays.push(...relLakes)
console.log('lakes kept:', lakeWays.length, '(from relations:', relLakes.length + ')')

const islands = closed.filter(c=>c.some(inBB)).map(c=>c)
console.log('islands kept:', islands.length)

fs.writeFileSync(process.argv[3], JSON.stringify({
  sea: ring,
  lakes: lakeWays.map(o=>o.r),
  islands
}))
console.log('wrote', process.argv[3], (fs.statSync(process.argv[3]).size/1024).toFixed(0)+'KB')
