// Maiden Tower (Qız Qalası) model -> data/models/maiden_tower.bin
//
// Geometry comes from Ramin Nəsrəddinzadə's Maiden Tower simulator
// (https://github.com/nasraddinzade/maiden-tower-simulator, code Apache-2.0, dimensional data CC BY 4.0):
// its buildShellGeometry() with its sourced parameters — drum, buttress, entrance and window cuts.
// Run against a checkout of that repo, with three@0.185, three-bvh-csg@0.0.18, three-mesh-bvh@0.9 and tsx:
//   cp -R <simulator>/src ./src && npx tsx scripts/build_maiden_tower.ts data/models/maiden_tower.bin
// Format: 'MTW1', uint32 vertex count, int16 positions in mm (street level = 0), int8 normals; non-indexed.
import * as fs from 'fs'
import { BUTTRESS, ENTRANCE, TOWER } from './src/config/tower'
import { SHIPPED_CUTS } from './src/lib/openings.fixture'
import { buildShellGeometry } from './src/lib/towerShell'
const { geometry } = buildShellGeometry({
  buttressAzimuthDeg: BUTTRESS.azimuthDeg, buttressProjection: BUTTRESS.projection, buttressTipWidth: BUTTRESS.tipWidth,
  buttressRootArcDeg: BUTTRESS.rootArcDeg, buttressSkewDeg: BUTTRESS.skewDeg, buttressHeight: TOWER.height,
  entranceAzimuthDeg: ENTRANCE.azimuthDeg, entranceWidth: ENTRANCE.width, entranceHeight: ENTRANCE.height, entranceSillY: ENTRANCE.sillY,
  windows: SHIPPED_CUTS,
})
const g = geometry.index ? geometry.toNonIndexed() : geometry
g.translate(0, -ENTRANCE.groundY, 0)
const P = g.attributes.position.array, N = g.attributes.normal.array, n = P.length / 3
const buf = Buffer.alloc(8 + n * 6 + n * 3 + ((n * 3) % 2))
buf.write('MTW1', 0, 'ascii'); buf.writeUInt32LE(n, 4)
for (let i = 0; i < n * 3; i++) buf.writeInt16LE(Math.round(P[i] * 1000), 8 + i * 2)
for (let i = 0; i < n * 3; i++) buf.writeInt8(Math.max(-127, Math.min(127, Math.round(N[i] * 127))), 8 + n * 6 + i)
fs.writeFileSync(process.argv[2], buf)
console.log('vertices', n, 'bytes', buf.length)
