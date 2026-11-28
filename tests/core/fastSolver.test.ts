import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { exactViews } from '../../src/core/exactViews'
import { solveShapes } from '../../src/core/fastSolver'
import { entryShape, rng, stairShape, type PuzzleFile, type Rng } from '../../src/core/generator'
import { countShapeSolutions } from '../../src/core/rampSolver'
import { HeightMap } from '../../src/core/shape'
import { validShape, type Dir, type Ramp, type Shape } from '../../src/core/solid'
import { fairShape } from '../../src/core/visibility'
import { classKey, eachShape } from '../helpers/bruteForce'

const file: PuzzleFile = JSON.parse(readFileSync('public/puzzles.json', 'utf8'))
const solve = (s: Shape, maxH: number, limit = 2) => solveShapes(exactViews(s, maxH), s.hm.cols, s.hm.rows, maxH, { limit })

/** A fair stair shape with 1–3 ramps, as `slopeCandidate` builds it but before its solution count; or null. */
function fairCandidate(cols: number, rows: number, maxH: number, r: Rng): Shape | null {
  const hm = stairShape(cols, rows, maxH, r), ramps: Ramp[] = [], want = 1 + Math.floor(r() * 3)
  while (ramps.length < want) {
    const fits: Ramp[] = []
    for (let x = 0; x < cols; x++) for (let y = 0; y < rows; y++) for (const dir of ['E', 'W', 'N', 'S'] as Dir[]) for (const len of [1, 2, 3] as const) {
      const c: Ramp = { x, y, len, dir }
      if (validShape({ hm, ramps: [...ramps, c] }, maxH)) fits.push(c)
    }
    if (!fits.length) break
    ramps.push(fits[Math.floor(r() * fits.length)])
  }
  const s = { hm, ramps }
  return ramps.length && fairShape(s, maxH) ? s : null
}
function* fairCandidates(seed: number, size: () => [number, number]) {
  const r = rng(seed)
  for (;;) { const [c, w] = size(), s = fairCandidate(c, w, 3, r); if (s) yield s }
}

/** With rounds: every `every`-th view class gives exactly its size (up to 99).
 *  Classes keep one member, their size and whether one has a round (all shapes of 2×3 would not fit in memory). */
function checkRoundClasses(cols: number, rows: number, maxH: number, every: number) {
  const t0 = Date.now(), classes = new Map<string, { s: Shape; n: number; round: boolean }>()
  eachShape(cols, rows, maxH, s => {
    const v = exactViews(s, maxH)
    if (v.partial) return
    const k = classKey(v), c = classes.get(k)
    if (c) { c.n++; c.round ||= s.curves!.length > 0 } else classes.set(k, { s, n: 1, round: s.curves!.length > 0 })
  }, { rounds: true })
  const all = [...classes].filter((_, i) => i % every === 0), t1 = Date.now(), bad: string[] = []
  let rounds = 0
  for (const [k, { s, n, round }] of all) {
    const got = solveShapes(exactViews(s, maxH), cols, rows, maxH, { limit: 99 }).count
    if (round) rounds++
    if (got !== Math.min(n, 99)) bad.push(`${k}: ${got} vs ${n}`)
  }
  console.log(`${cols}x${rows} h${maxH} with rounds: ${classes.size} classes, checked ${all.length} (${rounds} with a round); brute force ${t1 - t0} ms, solver ${Date.now() - t1} ms`)
  return { n: all.length, rounds, bad }
}

// 2×3 and 3×2 have 1,739,913 classes (1,271,986 with a round): brute force alone takes ~6 min, so they check every
// 1160th class (~1500) and run only with SLOW
describe.each([[2, 2, 1, false, [17243, 9633]], [2, 3, 1160, true, null], [3, 2, 1160, true, null]] as const)('fast solver with rounds, %ix%i, heights 0–2', (cols, rows, every, slow, want) => {
  it.skipIf(slow && !process.env.SLOW)(`matchesBruteForce: every ${every === 1 ? '' : every + 'th '}view class`, { timeout: slow ? 1200000 : 120000 }, () => {
    const r = checkRoundClasses(cols, rows, 2, every)
    if (want) expect([r.n, r.rounds]).toEqual(want)
    else { expect(r.n).toBe(Math.ceil(1739913 / every)); expect(r.rounds).toBeGreaterThan(r.n / 2) }
    expect(r.bad).toEqual([])
  })
})

describe('fast solver', () => {
  it('keepsOldCases', () => {
    expect(solve({ hm: new HeightMap(1, 1, [0]), ramps: [{ x: 0, y: 0, len: 1, dir: 'E' }] }, 1).count).toBe(1)
    expect(solve({ hm: new HeightMap(3, 3, [2, 2, 2, 2, 1, 2, 2, 2, 2]), ramps: [] }, 2, 20).count).toBe(10)
    expect(solve({ hm: new HeightMap(3, 1, [1, 1, 1]), ramps: [{ x: 0, y: 0, len: 2, dir: 'E' }] }, 2).count).toBe(2)
    const hidden: Shape = { hm: new HeightMap(3, 2, [1, 1, 1, 0, 2, 3]), ramps: [{ x: 0, y: 1, len: 2, dir: 'E' }] }
    expect(() => solve(hidden, 3)).toThrow('partly hidden')
    const c = (h: number[], ramps: Shape['ramps']) => solve({ hm: new HeightMap(2, 2, h), ramps }, 2, 5).count
    expect(c([0, 0, 1, 1], [{ x: 0, y: 1, len: 1, dir: 'S' }, { x: 1, y: 0, len: 2, dir: 'W' }])).toBe(1)
    expect(c([0, 1, 0, 1], [{ x: 0, y: 1, len: 1, dir: 'S' }, { x: 1, y: 0, len: 2, dir: 'N' }])).toBe(1)
    expect(c([1, 1, 0, 0], [{ x: 0, y: 1, len: 2, dir: 'E' }, { x: 1, y: 0, len: 1, dir: 'S' }])).toBe(1)
  })

  it('solutionsAreReal: every reported shape has the target views (50 fair 3×3 candidates)', { timeout: 60000 }, () => {
    const gen = fairCandidates(7, () => [3, 3])
    let found = 0
    for (let i = 0; i < 50; i++) {
      const s = gen.next().value!, target = classKey(exactViews(s, 3)), seen: string[] = []
      const { count } = solveShapes(exactViews(s, 3), 3, 3, 3, { limit: 3, onSolution: t => seen.push(classKey(exactViews(t, 3))) })
      expect(seen.length).toBe(count)
      expect(count).toBeGreaterThan(0)
      for (const k of seen) expect(k).toBe(target)
      found += count
    }
    expect(found).toBeGreaterThan(50) // some candidates have twins, so shapes other than the target were checked too
  })

  it('budgetGivesUp: a tiny step budget on a 3×4 target gives up, never claims one solution', () => {
    const s = fairCandidates(11, () => [3, 4]).next().value!
    const r = solveShapes(exactViews(s, 3), 3, 4, 3, { budget: 10 })
    expect(r.gaveUp).toBe(true)
    expect(solveShapes(exactViews(s, 3), 3, 4, 3).gaveUp).toBe(false)
    expect(solveShapes(exactViews(s, 3), 3, 4, 3, { deadline: performance.now() - 1 }).gaveUp).toBe(true) // past the deadline
  })

  // the old solver is the slow side (~1.4 s a 3×3, ~9 s a 3×4, up to ~60 s): a fixed 100 candidates, only every 8th
  // try a 3×4, keep the SLOW run near 10 minutes. The old solver knows only cubes and ramps: the new count may be higher
  // only through a shape with a round piece. Slopes 2 and 3 (4×4, 4×5) would take the old solver far too long.
  it.runIf(process.env.SLOW)('matchesOldSolver: the 25 Slopes 1 puzzles and random fair 3×3/3×4 candidates', { timeout: 900000 }, () => {
    const bad: string[] = []
    let tOld = 0, tNew = 0
    const cmp = (s: Shape, name: string) => {
      const v = exactViews(s, 3), { cols, rows } = s.hm
      let t = performance.now()
      const want = countShapeSolutions(v, cols, rows, 3, 2)
      tOld += performance.now() - t; t = performance.now()
      let round = false
      const got = solveShapes(v, cols, rows, 3, { limit: 2, onSolution: f => { round ||= f.curves!.length > 0 } })
      tNew += performance.now() - t
      if (got.gaveUp || got.count < want || (got.count > want && !round)) bad.push(`${name}: new ${got.count}${got.gaveUp ? ' (gave up)' : ''}, old ${want}`)
    }
    const slopes = file.puzzles.filter(p => p.set === 'slopes' && p.level === 0)
    expect(slopes).toHaveLength(25)
    for (const p of slopes) cmp(entryShape(p), p.id)
    console.log(`Slopes puzzles: old ${(tOld / 1000).toFixed(1)} s, new ${(tNew / 1000).toFixed(2)} s`)
    let j = 0
    const gen = fairCandidates(5, () => (j++ % 8 === 7 ? [3, 4] : [3, 3]))
    let wide = 0
    for (let n = 0; n < 100; n++) { const s = gen.next().value!; cmp(s, JSON.stringify(s)); if (s.hm.rows === 4) wide++ }
    console.log(`random candidates: 100 (${wide} 3×4); total old ${(tOld / 1000).toFixed(1)} s, new ${(tNew / 1000).toFixed(2)} s`)
    expect(bad).toEqual([])
  })
})
