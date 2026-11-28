import { describe, expect, it } from 'vitest'
import { HeightMap, computeEdges } from '../../src/core/shape'
import { views } from '../../src/core/views'
import { canonLines, linePieces, ptKey, segEnds, segKey, toUV, type Pt } from '../../src/core/geometry'
import { silhouetteCrossings } from '../../src/core/snap'
import { isArcKey } from '../../src/core/arcs'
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

/** Answer line pieces grouped into straight runs (joined when they share an end and are parallel; floats only group, in a test). */
function runsOf(lines: string[]) {
  const dir = (k: string) => { const [a, b] = segEnds(k).map(toUV); return [b[0] - a[0], b[1] - a[1]] }
  const run = new Map(lines.map(k => [k, k])), root = (k: string): string => (run.get(k) === k ? k : root(run.get(k)!))
  for (const x of lines) for (const y of lines) {
    const [u, v] = [dir(x), dir(y)], shared = segEnds(x).some(e => segEnds(y).some(f => ptKey(e) === ptKey(f)))
    if (x < y && shared && Math.abs(u[0] * v[1] - u[1] * v[0]) < 1e-9) run.set(root(x), root(y))
  }
  const runs = new Map<string, string[]>()
  for (const k of lines) runs.set(root(k), [...(runs.get(root(k)) ?? []), k])
  return [...runs.values()].map(ks => {
    const n = new Map<string, number>(), pt = new Map(ks.flatMap(k => segEnds(k)).map(e => [ptKey(e), e]))
    for (const k of ks) for (const e of segEnds(k)) n.set(ptKey(e), (n.get(ptKey(e)) ?? 0) + 1)
    return { ks, ends: [...n].filter(([, c]) => c === 1).map(([k]) => pt.get(k)!) }
  })
}
const curvesFile = (): PuzzleFile => JSON.parse(readFileSync('public/puzzles.json', 'utf8'))
const curves = () => curvesFile().puzzles.filter(p => p.set === 'curves')
const linesOf = (ks: Set<string>) => [...ks].filter(k => !isArcKey(k))

it('every Curves answer line drawn in one stroke per straight run gives exactly the answer keys', () => {
  expect(curves()).toHaveLength(75)
  for (const p of curves()) {
    for (const { ks, ends } of runsOf(linesOf(shapeEdges(entryShape(p)).shape))) {
      expect(ends, p.id + ' ' + ks).toHaveLength(2)
      expect(linePieces({ a: ends[0], b: ends[1] }).sort(), p.id).toEqual(ks.sort())
    }
  }
})

/** Draws the strokes into an editor holding the answer's arcs, checks the canonical drawing. */
function checkStrokes(answer: ReturnType<typeof shapeEdges>, strokes: { a: Pt; b: Pt }[]) {
  const ed = new DrawingEditor({ lines: [], fills: {}, arcs: [...answer.shape].filter(isArcKey) }, { t0: -20, t1: 20, v0: -20, v1: 20 }, () => {})
  ed.addLines(strokes)
  return checkDrawing(new Set([...canonLines(ed.drawing.lines), ...ed.drawing.arcs!]), answer)
}
const mid = (a: Pt, b: Pt): Pt => ({ t: (a.t + b.t) / 2, m: (a.m + b.m) / 2, rt: ((a.rt ?? 0) + (b.rt ?? 0)) / 2, rm: ((a.rm ?? 0) + (b.rm ?? 0)) / 2 })

it('every Curves answer line drawn as two strokes split at its midpoint is solved with no mistakes', () => {
  for (const p of curves()) {
    const answer = shapeEdges(entryShape(p))
    const strokes = linesOf(answer.shape).flatMap(k => { const [a, b] = segEnds(k), m = mid(a, b); return [{ a, b: m }, { a: m, b }] })
    const r = checkStrokes(answer, strokes)
    expect([...r.mistakes], p.id).toEqual([]); expect([...r.missing], p.id).toEqual([])
  }
})

it('every Curves answer run drawn as strokes split at the silhouette crossings on it is solved with no mistakes', () => {
  let split = 0
  for (const p of curves()) {
    const answer = shapeEdges(entryShape(p)), lines = linesOf(answer.shape), xs = silhouetteCrossings(lines)
    const strokes = runsOf(lines).flatMap(({ ends: [a, b] }) => {
      const [A, B] = [toUV(a), toUV(b)], d = [B[0] - A[0], B[1] - A[1]], len2 = d[0] ** 2 + d[1] ** 2
      const at = (q: Pt) => { const Q = toUV(q); return { s: ((Q[0] - A[0]) * d[0] + (Q[1] - A[1]) * d[1]) / len2, off: Math.abs((Q[0] - A[0]) * d[1] - (Q[1] - A[1]) * d[0]) } }
      const on = xs.map(q => ({ q, ...at(q) })).filter(x => x.off < 1e-9 && x.s > 1e-9 && x.s < 1 - 1e-9).sort((x, y) => x.s - y.s)
      split += on.length
      const pts = [a, ...on.map(x => x.q), b]
      return pts.slice(1).map((q, i) => ({ a: pts[i], b: q }))
    })
    const r = checkStrokes(answer, strokes)
    expect([...r.mistakes], p.id).toEqual([]); expect([...r.missing], p.id).toEqual([])
  }
  expect(split).toBeGreaterThan(0)
})

it('canonLines keeps every answer as it is (cube-only, Slopes and Curves keys unchanged)', () => {
  for (const p of curvesFile().puzzles) {
    const lines = p.set === 'slopes' || p.set === 'curves' ? linesOf(shapeEdges(entryShape(p)).shape) : [...computeEdges(new HeightMap(p.cols, p.rows, p.h)).shape]
    expect(canonLines(lines), p.id).toEqual([...lines].sort())
  }
})
