import { describe, expect, it } from 'vitest'
import { HeightMap, computeEdges } from '../../src/core/shape'
import { views } from '../../src/core/views'
import { linePieces, ptKey, segEnds, segKey, toUV } from '../../src/core/geometry'
import { checkDrawing, checkViews } from '../../src/core/checker'
import { readFileSync } from 'node:fs'
import { DrawingEditor } from '../../src/core/drawing'
import { entryShape, type PuzzleFile } from '../../src/core/generator'
import { shapeEdges } from '../../src/core/sketch'

const h = new HeightMap(2, 2, [1, 2, 1, 1])
const e = computeEdges(h)
describe('checker', () => {
  it('ownEdgesCorrect', () => {
    const r = checkDrawing(new Set(e.shape), e)
    expect(r.correct).toBe(true)
  })
  it('removedEdgeIsOneMissing', () => {
    const d = new Set(e.shape); const k = [...d][0]; d.delete(k)
    const r = checkDrawing(d, e)
    expect([...r.missing]).toEqual([k]); expect(r.mistakes.size).toBe(0); expect(r.correct).toBe(false)
  })
  it('lineInEmptySpaceIsOneMistake', () => {
    const k = segKey({ t: 40, m: 40 }, { t: 40, m: 41 })
    const r = checkDrawing(new Set([...e.shape, k]), e)
    expect([...r.mistakes]).toEqual([k]); expect(r.correct).toBe(false)
  })
  it('seamsAreNotMistakes', () => {
    expect(checkDrawing(new Set([...e.shape, ...e.seams]), e).correct).toBe(true)
  })
  it('viewsExact', () => {
    const v = views(h)
    expect(checkViews(v, v).correct).toBe(true)
    const r = checkViews({ ...v, front: new Set([...v.front, '90:90|90:91']) }, v)
    expect(r.front.mistakes.size).toBe(1); expect(r.correct).toBe(false)
  })
})

it('CV-016: a cube edge drawn in one stroke to a silhouette crossing is correct', () => {
  const file: PuzzleFile = JSON.parse(readFileSync('public/puzzles.json', 'utf8'))
  const answer = shapeEdges(entryShape(file.puzzles.find(p => p.id === 'CV-016')!))
  const parts = ['-1:4|0:3', '-1:4|-2~0.5:5~-0.5']
  for (const k of parts) expect(answer.shape.has(k)).toBe(true)
  const lines = [...answer.shape].filter(k => k.split('|').length === 2 && !parts.includes(k))
  const arcs = [...answer.shape].filter(k => k.split('|').length !== 2)
  const ed = new DrawingEditor({ lines, fills: {}, arcs }, { t0: -20, t1: 20, v0: -20, v1: 20 }, () => {})
  ed.addLines([{ a: { t: 0, m: 3 }, b: { t: -2, m: 5, rt: 0.5, rm: -0.5 } }])
  const r = checkDrawing(new Set([...ed.drawing.lines, ...ed.drawing.arcs!]), answer)
  expect([...r.missing]).toEqual([]); expect([...r.mistakes]).toEqual([]); expect(r.correct).toBe(true)
})

it('every Curves answer line drawn in one stroke per straight run gives exactly the answer keys', () => {
  const file: PuzzleFile = JSON.parse(readFileSync('public/puzzles.json', 'utf8'))
  const curves = file.puzzles.filter(p => p.set === 'curves')
  expect(curves).toHaveLength(75)
  for (const p of curves) {
    const lines = [...shapeEdges(entryShape(p)).shape].filter(k => k.split('|').length === 2)
    // group pieces into straight runs: joined when they share an end and are parallel (floats only group, in a test)
    const dir = (k: string) => { const [a, b] = segEnds(k).map(toUV); return [b[0] - a[0], b[1] - a[1]] }
    const run = new Map(lines.map(k => [k, k])), root = (k: string): string => (run.get(k) === k ? k : root(run.get(k)!))
    for (const x of lines) for (const y of lines) {
      const [u, v] = [dir(x), dir(y)], shared = segEnds(x).some(e => segEnds(y).some(f => ptKey(e) === ptKey(f)))
      if (x < y && shared && Math.abs(u[0] * v[1] - u[1] * v[0]) < 1e-9) run.set(root(x), root(y))
    }
    const runs = new Map<string, string[]>()
    for (const k of lines) runs.set(root(k), [...(runs.get(root(k)) ?? []), k])
    for (const ks of runs.values()) {
      const n = new Map<string, number>(), pt = new Map(ks.flatMap(k => segEnds(k)).map(e => [ptKey(e), e]))
      for (const k of ks) for (const e of segEnds(k)) n.set(ptKey(e), (n.get(ptKey(e)) ?? 0) + 1)
      const ends = [...n].filter(([, c]) => c === 1).map(([k]) => pt.get(k)!)
      expect(ends, p.id + ' ' + ks).toHaveLength(2)
      expect(linePieces({ a: ends[0], b: ends[1] }).sort(), p.id).toEqual(ks.sort())
    }
  }
})
