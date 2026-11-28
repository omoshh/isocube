import { describe, expect, it } from 'vitest'
import { HeightMap } from '../../src/core/shape'
import { ISO, roundCells, fromEntryRounds, toEntryRounds, fromEntryRamps, mirrorShape, rampCells, rotateShape, shapeFaces, toEntryRamps, turnShape, validShape, type EntryRound, type Round, type Shape } from '../../src/core/solid'

// rows run back to front: r = 0 is the back row; cube y = rows - 1 - r
const row = (h: number[]) => new HeightMap(h.length, 1, h)

describe('shapes with ramps', () => {
  it('valid only on a flat base, inside, without overlap, below maxH', () => {
    const on = (h: number[], ramps: Shape['ramps'], maxH = 3) => validShape({ hm: row(h), ramps }, maxH)
    expect(on([1, 1, 1], [{ x: 0, y: 0, len: 2, dir: 'E' }])).toBe(true)
    expect(on([1, 2, 1], [{ x: 0, y: 0, len: 2, dir: 'E' }])).toBe(false) // uneven base
    expect(on([1, 1, 1], [{ x: 2, y: 0, len: 2, dir: 'E' }])).toBe(false) // runs off the grid
    expect(on([1, 1, 1], [{ x: 2, y: 0, len: 2, dir: 'W' }])).toBe(true) // W: low end at x 2, covers 2 and 1
    expect(on([2, 2, 2], [{ x: 0, y: 0, len: 1, dir: 'E' }], 2)).toBe(false) // base + 1 > maxH
    expect(on([0, 0, 0], [{ x: 0, y: 0, len: 2, dir: 'E' }, { x: 1, y: 0, len: 1, dir: 'N' }])).toBe(false) // overlap
    expect(on([0, 0, 0], [{ x: 0, y: 0, len: 1, dir: 'N' }])).toBe(true) // on the floor
  })
  it('rampCells follow the direction from the low end', () => {
    expect(rampCells({ x: 2, y: 0, len: 3, dir: 'W' })).toEqual([[2, 0], [1, 0], [0, 0]])
    expect(rampCells({ x: 1, y: 0, len: 2, dir: 'N' })).toEqual([[1, 0], [1, 1]])
  })
  it('faces of a cube with an E ramp on it (iso view)', () => {
    const fs = shapeFaces({ hm: row([1]), ramps: [{ x: 0, y: 0, len: 1, dir: 'E' }] }, ISO)
    expect(fs.some(f => f.plane === 'top1')).toBe(false) // the ramp covers the cube top
    const slant = fs.filter(f => f.plane.startsWith('s:'))
    expect(slant).toHaveLength(1); expect(slant[0].pts).toHaveLength(4); expect(slant[0].owner).toBe('r:0')
    expect(fs.filter(f => f.owner === 'r:0' && f.plane === 'front0')).toHaveLength(1) // the front triangle
    expect(fs.some(f => f.owner === 'r:0' && f.plane.startsWith('rside'))).toBe(false) // the high wall faces away
    expect(fs.filter(f => f.owner === 'c:0,0,0').map(f => f.plane).sort()).toEqual(['front0', 'side0'])
  })
  it('a W ramp shows its high wall to the left', () => {
    const fs = shapeFaces({ hm: row([0]), ramps: [{ x: 0, y: 0, len: 1, dir: 'W' }] }, ISO)
    expect(fs.some(f => f.plane === 'side0' && f.owner === 'r:0')).toBe(true)
  })
  it('rotateShape mirrors cells and ramp directions; twice is the same', () => {
    const s: Shape = { hm: new HeightMap(3, 2, [1, 1, 1, 0, 0, 0]), ramps: [{ x: 0, y: 1, len: 2, dir: 'E' }] }
    const r = rotateShape(s)
    expect(r.ramps).toEqual([{ x: 2, y: 0, len: 2, dir: 'W' }])
    expect(r.hm.h).toEqual([0, 0, 0, 1, 1, 1])
    expect(rotateShape(r)).toEqual(s)
  })
  it('turnShape turns cells and ramp directions a quarter; 4 turns are the same, 2 are rotateShape', () => {
    const s: Shape = { hm: new HeightMap(3, 2, [1, 1, 1, 0, 0, 2]), ramps: [{ x: 0, y: 1, len: 2, dir: 'E' }] }
    const t = turnShape(s)
    expect([t.hm.cols, t.hm.rows]).toEqual([2, 3])
    expect(t.ramps).toEqual([{ x: 1, y: 2, len: 2, dir: 'S' }])
    expect(validShape(t, 3)).toBe(true)
    expect(turnShape(t)).toEqual(rotateShape(s))
    expect(turnShape(turnShape(turnShape(t)))).toEqual(s)
  })
  it('mirrorShape flips left and right; twice is the same', () => {
    const s: Shape = { hm: new HeightMap(3, 2, [1, 1, 1, 0, 0, 2]), ramps: [{ x: 0, y: 1, len: 2, dir: 'E' }] }
    const m = mirrorShape(s)
    expect(m.hm.h).toEqual([1, 1, 1, 2, 0, 0])
    expect(m.ramps).toEqual([{ x: 2, y: 1, len: 2, dir: 'W' }])
    expect(mirrorShape(m)).toEqual(s)
  })
  it('entry ramps round-trip', () => {
    const rs: Shape['ramps'] = [{ x: 1, y: 2, len: 3, dir: 'S' }]
    expect(fromEntryRamps(toEntryRamps(rs))).toEqual(rs)
  })
})

describe('round pieces', () => {
  const sorted = (c: [number, number][]) => c.map(p => p.join(',')).sort()
  it('roundCells', () => {
    expect(sorted(roundCells({ kind: 'roof', x: 1, y: 0, len: 2, axis: 'x' }))).toEqual(sorted([[1, 0], [2, 0], [1, 1], [2, 1]]))
    expect(roundCells({ kind: 'cyl', x: 0, y: 0, d: 2 })).toHaveLength(4)
  })
  it('validShape for rounds', () => {
    const flat = (n: number, h: number[], curves: Round[], maxH = 2, ramps: Shape['ramps'] = []) => validShape({ hm: new HeightMap(n, n, h), ramps, curves }, maxH)
    const cyl: Round = { kind: 'cyl', x: 0, y: 0, d: 2 }
    expect(flat(2, [1, 1, 1, 1], [cyl])).toBe(true)
    expect(flat(2, [1, 1, 1, 1], [cyl], 1)).toBe(false)
    expect(flat(2, [1, 1, 1, 2], [cyl])).toBe(false)
    expect(flat(2, [1, 1, 1, 1], [{ ...cyl, x: 1 }])).toBe(false) // past the edge
    expect(flat(3, [1, 1, 1, 1, 1, 1, 1, 1, 1], [cyl], 2, [{ x: 1, y: 0, len: 1, dir: 'E' }])).toBe(false) // over a ramp
    expect(flat(3, [1, 1, 1, 1, 1, 1, 1, 1, 1], [cyl, { kind: 'cyl', x: 1, y: 1, d: 1 }])).toBe(false) // overlap
  })
  it('transforms move round cells and keep order', () => {
    let seed = 7
    const rnd = (n: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n
    for (let t = 0; t < 20; t++) {
      const cols = 3 + rnd(2), rows = 3 + rnd(2), hm = new HeightMap(cols, rows, new Array(cols * rows).fill(1))
      const curves: Round[] = []
      for (let k = 0; k < 6; k++) {
        const c: Round = rnd(2) ? { kind: 'cyl', x: rnd(cols), y: rnd(rows), d: (1 + rnd(2)) as 1 | 2 } : { kind: 'roof', x: rnd(cols), y: rnd(rows), len: (1 + rnd(2)) as 1 | 2, axis: rnd(2) ? 'x' : 'y' }
        if (validShape({ hm, ramps: [], curves: [...curves, c] }, 2)) curves.push(c)
      }
      const s: Shape = { hm, ramps: [], curves }
      const cells = (x: Shape) => x.curves!.map(c => sorted(roundCells(c)))
      const map = (f: (x: number, y: number) => [number, number]) => curves.map(c => sorted(roundCells(c).map(([x, y]) => f(x, y))))
      expect(cells(rotateShape(s))).toEqual(map((x, y) => [cols - 1 - x, rows - 1 - y]))
      expect(cells(turnShape(s))).toEqual(map((x, y) => [y, cols - 1 - x]))
      expect(cells(mirrorShape(s))).toEqual(map((x, y) => [cols - 1 - x, y]))
      let q = s; for (let i = 0; i < 4; i++) q = turnShape(q)
      expect(q.curves).toEqual(curves)
      expect(mirrorShape(mirrorShape(s)).curves).toEqual(curves)
      expect(rotateShape(rotateShape(s)).curves).toEqual(curves)
    }
  })
  it('entry round-trip', () => {
    const e: EntryRound[] = [['c', 0, 0, 1], ['r', 1, 0, 2, 'y']]
    expect(toEntryRounds(fromEntryRounds(e))).toEqual(e)
  })
})
