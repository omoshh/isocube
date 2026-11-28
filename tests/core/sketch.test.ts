import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { linePieces, ptKey, segKey } from '../../src/core/geometry'
import type { PuzzleFile } from '../../src/core/generator'
import { computeEdges, HeightMap } from '../../src/core/shape'
import { shapeEdges } from '../../src/core/sketch'
import { silhouetteCrossings } from '../../src/core/snap'
import { rotateShape, type Round, type Shape } from '../../src/core/solid'
import { fairShape } from '../../src/core/visibility'

const file: PuzzleFile = JSON.parse(readFileSync('public/puzzles.json', 'utf8'))
const key = (t: number, m: number, t2: number, m2: number) => linePieces({ a: { t, m }, b: { t: t2, m: m2 } })

describe('sketch: iso edges', () => {
  it('cube-only: the same lines and seams as computeEdges for level puzzles', () => {
    const some = file.puzzles.filter(p => p.set === 'level')
    for (const p of some) {
      const hm = new HeightMap(p.cols, p.rows, p.h), a = computeEdges(hm), b = shapeEdges({ hm, ramps: [] })
      expect([...b.shape].sort(), p.id).toEqual([...a.shape].sort())
      expect([...b.seams].sort(), p.id).toEqual([...a.seams].sort())
      expect(b.partial, p.id).toBe(false)
    }
  })
  it('an E ramp of length 2 on the floor: its slanted front edge is a line', () => {
    const e = shapeEdges({ hm: new HeightMap(2, 1, [0, 0]), ramps: [{ x: 0, y: 0, len: 2, dir: 'E' }] })
    for (const k of key(0, 0, 2, 1)) expect(e.shape).toContain(k)
    expect(e.owners).toContain('r:0')
  })
  it('two ramps side by side with the same slope: a seam between them', () => {
    const e = shapeEdges({ hm: new HeightMap(1, 2, [0, 0]), ramps: [{ x: 0, y: 0, len: 1, dir: 'E' }, { x: 0, y: 1, len: 1, dir: 'E' }] })
    for (const k of key(-1, 1, 0, 2)) { expect(e.seams).toContain(k); expect(e.shape).not.toContain(k) }
  })
  it('a W ramp of length 1 (slope seen edge-on) does not break the picture', () => {
    const e = shapeEdges({ hm: new HeightMap(1, 1, [0]), ramps: [{ x: 0, y: 0, len: 1, dir: 'W' }] })
    expect(e.partial).toBe(false)
    expect(e.shape.size).toBeGreaterThan(0)
  })
  it('a slanted edge half hidden behind a tall column is partial', () => {
    // back row (y 1) on the floor with an E ramp of length 2; a column of 2 in the front row at x 1
    const e = shapeEdges({ hm: new HeightMap(3, 2, [0, 0, 0, 0, 2, 0]), ramps: [{ x: 0, y: 1, len: 2, dir: 'E' }] })
    expect(e.partial).toBe(true)
  })
  it('clip: a half-hidden slanted edge is drawn only where it shows', () => {
    const e = shapeEdges({ hm: new HeightMap(3, 2, [0, 0, 0, 0, 2, 0]), ramps: [{ x: 0, y: 1, len: 2, dir: 'E' }] }, { clip: true })
    expect(e.shape).not.toContain('-1:1|1:2') // the whole piece
    expect(e.shape).toContain('-1:1|0:1.5') // up to where the column hides it
  })
})

describe('round pieces', () => {
  // hand-worked: a 1×1 cylinder's circles have r ½ around (t, m) = proj(x+½, y+½, z); its silhouettes are eighths 3
  // (t − √2/2) and 7 (t + √2/2); eighths 3–6 of the bottom face the viewer
  const P = (t: number, m: number, rt = 0, rm = 0) => ({ t, m, rt, rm })
  const cyl = (ct: number, cm: number) => [
    ...[0, 1, 2, 3, 4, 5, 6, 7].map(k => `Az|${ct}:${cm + 1}|0.5|${k}`),
    ...[3, 4, 5, 6].map(k => `Az|${ct}:${cm}|0.5|${k}`),
    // each silhouette is cut at the lattice point of its rational part (m + ½)
    segKey(P(ct, cm, -0.5, 0.25), P(ct, cm + 0.5, -0.5, 0.25)), segKey(P(ct, cm + 0.5, -0.5, 0.25), P(ct, cm + 1, -0.5, 0.25)),
    segKey(P(ct, cm, 0.5, -0.25), P(ct, cm + 0.5, 0.5, -0.25)), segKey(P(ct, cm + 0.5, 0.5, -0.25), P(ct, cm + 1, 0.5, -0.25)),
  ]
  const stack: Shape = { hm: new HeightMap(1, 1, [1]), ramps: [], curves: [{ kind: 'cyl', x: 0, y: 0, d: 1 }] }
  // the top's back edges -1:2–0:2 (m = 2) and 1:1–0:2 (t + m = 2) end where they meet silhouettes 3 and 7;
  // dt: the stack moved dt cells along x
  const leftX = (dt = 0) => P(dt, 2, -0.5, 0), rightX = (dt = 0) => P(dt, 2, 0.5, -0.5)
  const clipped = (dt = 0) => [segKey({ t: dt - 1, m: 2 }, leftX(dt)), segKey({ t: dt + 1, m: 1 }, rightX(dt))]
  const stackAnswer = (dt = 0) => [
    ...cyl(dt, 1.5), ...clipped(dt),
    ...[[0, 0, 1, 0], [0, 0, -1, 1], [0, 0, 0, 1], [1, 0, 1, 1], [-1, 1, -1, 2], [0, 1, 1, 1], [0, 1, -1, 2]].flatMap(([a, b, c, d]) => key(a + dt, b, c + dt, d)),
  ]

  it('a lone 1×1 cylinder on the floor: top ellipse, front half of the bottom, 2 silhouettes', () => {
    const e = shapeEdges({ hm: new HeightMap(1, 1, [0]), ramps: [], curves: [{ kind: 'cyl', x: 0, y: 0, d: 1 }] })
    expect([...e.shape].sort()).toEqual(cyl(0, 0.5).sort())
    expect(e.partial).toBe(false)
    expect(e.owners).toContain('v:0')
  })
  it('cylinder on a cube clips back edges at the silhouette', () => {
    const e = shapeEdges(stack)
    expect(e.partial).toBe(false)
    expect([...e.shape].sort()).toEqual(stackAnswer().sort())
    expect(e.shape).not.toContain('-1:2|0:2')
    expect(e.shape).not.toContain('0:2|1:1')
    const sil = (rt: number, rm: number) => silhouetteCrossings([segKey(P(0, 1.5, rt, rm), P(0, 2.5, rt, rm))]).map(ptKey)
    expect(sil(-0.5, 0.25)).toContain(ptKey(leftX()))
    expect(sil(0.5, -0.25)).toContain(ptKey(rightX()))
  })
  it('a cube left-front of a floor cylinder: partial', () => {
    // a cube's vertical edge meets the lattice ellipse only at an eighth point (here eighth 5), but the cube's top
    // edge t + m = 2 hides the left silhouette up to a crossing: a partly hidden silhouette
    const e = shapeEdges({ hm: new HeightMap(2, 1, [1, 0]), ramps: [], curves: [{ kind: 'cyl', x: 1, y: 0, d: 1 }] })
    expect(e.partial).toBe(true)
  })
  it('back picture clips exactly', () => {
    // the stack with an empty floor cell on its right: turned round, the stack and its cylinder move to x = 1
    const s: Shape = { hm: new HeightMap(2, 1, [1, 0]), ramps: [], curves: [{ kind: 'cyl', x: 0, y: 0, d: 1 }] }
    expect([...shapeEdges(s).shape].sort()).toEqual(stackAnswer().sort())
    const e = shapeEdges(rotateShape(s), { clip: true })
    expect(e.partial).toBe(false)
    for (const k of clipped(1)) expect(e.shape).toContain(k)
    expect([...e.shape].sort()).toEqual(stackAnswer(1).sort())
  })
  it('a lone floor roof: both end half ellipses (far end: the eighths facing the viewer), base edges, 1 silhouette', () => {
    // hand-worked: the near end (x = 0 or y = 0) shows all 4 eighths, the far end only 1–3 (eighth 0 faces away);
    // the silhouette is at eighth point 1 (normal ⊥ view): the half circle holds only that one, the base edge is the
    // other side; the base edges under the curved face and the back one are hidden
    const arcs = (pl: string, near: string, far: string) => [0, 1, 2, 3].map(k => `A${pl}|${near}|1|${k}`).concat([1, 2, 3].map(k => `A${pl}|${far}|1|${k}`))
    const cases: [Extract<Round, { kind: 'roof' }>, string[]][] = [
      [{ kind: 'roof', x: 0, y: 0, len: 1, axis: 'x' }, [...arcs('x', '-1:1', '0:1'), '-1:1|-2:2', '-1:1|0:0', '0:0|1:0', '-1~-0.5:1~1|0~-0.5:1~1']],
      [{ kind: 'roof', x: 0, y: 0, len: 2, axis: 'x' }, [...arcs('x', '-1:1', '1:1'), '-1:1|-2:2', '-1:1|0:0', '0:0|1:0', '1:0|2:0', '-1~-0.5:1~1|0~-0.5:1~1', '0~-0.5:1~1|1~-0.5:1~1']],
      [{ kind: 'roof', x: 0, y: 0, len: 1, axis: 'y' }, [...arcs('y', '1:0', '0:1'), '-1:1|0:0', '0:0|1:0', '1:0|2:0', '0~0.5:1~0.5|1~0.5:0~0.5']],
      [{ kind: 'roof', x: 0, y: 0, len: 2, axis: 'y' }, [...arcs('y', '1:0', '-1:2'), '-1:1|-2:2', '-1:1|0:0', '0:0|1:0', '1:0|2:0', '-1~0.5:2~0.5|0~0.5:1~0.5', '0~0.5:1~0.5|1~0.5:0~0.5']],
    ]
    for (const [c, want] of cases) {
      const [w, h] = c.axis === 'x' ? [c.len, 2] : [2, c.len]
      const s: Shape = { hm: new HeightMap(w, h, Array(w * h).fill(0)), ramps: [], curves: [c] }
      const e = shapeEdges(s)
      expect([...e.shape].sort()).toEqual(want.sort())
      expect(e.partial).toBe(false)
      expect(fairShape(s, 3)).toBe(true)
    }
  })
  it('partly hidden seams do not make the picture partial', () => {
    // a 1×1 cylinder in the middle of a 3×3 slab: the seam -1:3|0:3 between two top squares runs in part behind it
    const e = shapeEdges({ hm: new HeightMap(3, 3, Array(9).fill(1)), ramps: [], curves: [{ kind: 'cyl', x: 1, y: 1, d: 1 }] })
    expect(e.seams).toContain('-1:3|0:3')
    expect(e.partial).toBe(false)
  })
})
