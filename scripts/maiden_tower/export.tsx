// Maiden Tower (Qız Qalası) model -> data/models/maiden_tower.bin
//
// Everything is built by Ramin Nəsrəddinzadə's Maiden Tower simulator
// (https://github.com/nasraddinzade/maiden-tower-simulator, code Apache-2.0, dimensional data CC BY 4.0),
// with its own code and shipped configuration: buildShellGeometry() for the drum, buttress, entrance
// and window cuts, and its React components for the roof terrace (paving, balustrade, stair housing),
// course bands, window surrounds and entrance arch. React is replaced by a stub that runs each hook
// once and keeps JSX as data, so the meshes can be collected in Node.
//
//   mkdir build && cd build && cp -R <simulator>/src ./src && cp ../scripts/maiden_tower/{export.tsx,tsconfig.json} .
//   npm i --no-save three@0.185.1 three-bvh-csg@0.0.18 three-mesh-bvh@0.9.13 tsx@4 ../scripts/maiden_tower/react-stub
//   npx tsx export.tsx ../data/models/maiden_tower.bin
//
// Format MTW2: uint32 json length, json {parts:[{name, kind, color, metalness, roughness, opacity, n}]} padded to 4,
// then per part int16 positions (mm, street level = 0) and int8 normals, each padded to 4. Non-indexed.
import * as fs from 'fs'
import * as THREE from 'three'
import { BUTTRESS, ENTRANCE, FLOORS, ROOF, STAIR, TOWER, WALL_LIFTS, innerRadiusAt } from './src/config/tower'
import { PLAYER } from './src/config/player'
import { SHIPPED_CUTS, SHIPPED_FLIGHTS } from './src/lib/openings.fixture'
import { stairwellSpanDeg } from './src/lib/staircase'
import { stairhead } from './src/lib/stairhead'
import { buildShellGeometry } from './src/lib/towerShell'
import { RoofTerrace } from './src/components/tower/RoofTerrace'
import { CourseBands } from './src/components/tower/CourseBands'
import { WindowSurrounds } from './src/components/tower/WindowSurrounds'
import { EntranceArchivolt } from './src/components/tower/EntranceArchivolt'

const STONE = { __stone: true }

// stairwells and the roof stair housing, exactly as App.tsx derives them from the shipped flights
const stairwells: any[] = []
SHIPPED_FLIGHTS.forEach((steps: any, i: number) => {
  const lift = WALL_LIFTS[i]
  if (!lift) return
  const pierces = [...lift.opensAtFloorNumbers, lift.toFloorNumber].filter((n: number) => n >= 1 && n <= FLOORS.length + 1)
  for (const floorNumber of pierces) {
    const onRoof = floorNumber > FLOORS.length
    const piercedY = onRoof ? ROOF.deckY : FLOORS[floorNumber - 1].floorY
    const soffitY = piercedY - (onRoof ? ROOF.pavingDepth : TOWER.floorSlab)
    const span = stairwellSpanDeg(steps.filter((s: any) => s.treadY <= piercedY + 1e-9), soffitY, PLAYER.stairHeadroom)
    if (!span) continue
    const inner = innerRadiusAt(piercedY) + STAIR.wallClearance
    stairwells[floorNumber - 1] = { centreAzimuthDeg: span.centreAzimuthDeg, widthDeg: span.widthDeg, innerRadius: inner, outerRadius: inner + STAIR.width + 0.1 }
  }
})
const last = SHIPPED_FLIGHTS[SHIPPED_FLIGHTS.length - 1]
const roofStairhead = last ? stairhead(stairwells[FLOORS.length], last, ROOF.deckY, PLAYER.stairHeadroom) : null

// walk the element tree, calling function components, collecting meshes and their materials
type Part = { name: string; geometry: THREE.BufferGeometry; mat: any }
const parts: Part[] = []
function walk(el: any, name: string) {
  if (el == null || el === false) return
  if (Array.isArray(el)) return el.forEach(e => walk(e, name))
  if (typeof el.type === 'function') return walk(el.type(el.props), el.type.name || name)
  const kids = el.props?.children
  if (el.type === 'mesh') {
    let mat: any = el.props.material
    if (mat === STONE) mat = { kind: 'stone' }
    else if (!mat) {
      const m = [kids].flat().find((k: any) => k && typeof k.type === 'string' && /Material$/.test(k.type))
      mat = m ? { kind: m.props.transparent ? 'glass' : 'solid', ...m.props } : { kind: 'stone' }
    } else mat = { kind: 'stone' }
    if (el.props.geometry) parts.push({ name, geometry: el.props.geometry, mat })
    return
  }
  walk(kids, name)
}
walk({ type: RoofTerrace, props: { stairwells, material: STONE, showBalustrade: true, stairhead: roofStairhead } }, 'RoofTerrace')
walk({ type: CourseBands, props: { windows: SHIPPED_CUTS, material: STONE } }, 'CourseBands')
walk({ type: WindowSurrounds, props: { windows: SHIPPED_CUTS, material: STONE } }, 'WindowSurrounds')
walk({ type: EntranceArchivolt, props: { material: STONE } }, 'EntranceArchivolt')

const shell = buildShellGeometry({
  buttressAzimuthDeg: BUTTRESS.azimuthDeg, buttressProjection: BUTTRESS.projection, buttressTipWidth: BUTTRESS.tipWidth,
  buttressRootArcDeg: BUTTRESS.rootArcDeg, buttressSkewDeg: BUTTRESS.skewDeg, buttressHeight: TOWER.height,
  entranceAzimuthDeg: ENTRANCE.azimuthDeg, entranceWidth: ENTRANCE.width, entranceHeight: ENTRANCE.height, entranceSillY: ENTRANCE.sillY,
  windows: SHIPPED_CUTS,
}).geometry
parts.unshift({ name: 'Shell', geometry: shell, mat: { kind: 'stone' } })

const hex = (c: any) => (c == null ? null : '#' + new THREE.Color(c).getHexString())
const chunks: Buffer[] = [], meta: any[] = []
for (const p of parts) {
  let g = p.geometry.index ? p.geometry.toNonIndexed() : p.geometry.clone()
  if (!g.attributes.normal) g.computeVertexNormals()
  g.translate(0, -ENTRANCE.groundY, 0)
  const P = g.attributes.position.array, N = g.attributes.normal.array, n = P.length / 3
  const pos = Buffer.alloc(Math.ceil(n * 6 / 4) * 4), nor = Buffer.alloc(Math.ceil(n * 3 / 4) * 4)
  for (let i = 0; i < n * 3; i++) { pos.writeInt16LE(Math.round(P[i] * 1000), i * 2); nor.writeInt8(Math.max(-127, Math.min(127, Math.round(N[i] * 127))), i) }
  chunks.push(pos, nor)
  meta.push({ name: p.name, kind: p.mat.kind, color: hex(p.mat.color), metalness: p.mat.metalness ?? 0, roughness: p.mat.roughness ?? 0.9, opacity: p.mat.opacity ?? 1, n })
}
const json = Buffer.from(JSON.stringify({ parts: meta }))
const jpad = Buffer.alloc((4 - (json.length % 4)) % 4, 32)
const head = Buffer.alloc(8); head.write('MTW2', 0, 'ascii'); head.writeUInt32LE(json.length + jpad.length, 4)
const out = Buffer.concat([head, json, jpad, ...chunks])
fs.writeFileSync(process.argv[2], out)
console.table(meta.map(m => ({ name: m.name, kind: m.kind, color: m.color, tris: m.n / 3 })))
console.log('bytes', out.length)
