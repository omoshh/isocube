// The search of `countShapeSolutions` (rampSolver.ts: column by column, front row first; top view per cell, strip
// checks per cell that leave border pieces alone, the front view per column, all 3 views at a leaf) with every view
// worked out exactly by `exactView`, the pieces on a cell taken from PIECES, and a step budget.
import { exactView, exactViews } from './exactViews'
import { CYL1, CYL2, PIECES, RAMP, ROOF, type PieceType, type Placed } from './pieces'
import { HeightMap } from './shape'
import type { Ramp, Round, Shape } from './solid'
import type { ViewSet } from './views'

/** A key's screen x span (front: x, side: rows − y) and its top screen y: a line `x:y|x:y`, or an arc `C<cx>:<cy>|<r>|<k>`
 *  taken as its whole circle (an upper half circle has the same span and top). */
const SPAN = new Map<string, [number, number, number]>()
const span = (k: string) => {
  let e = SPAN.get(k)
  if (!e) {
    const q = k.replace('#p', '')
    if (q[0] === 'C') {
      const [c, r] = q.slice(1).split('|'), [cx, cy] = c.split(':').map(Number)
      e = [cx - +r, cx + +r, cy - +r]
    } else {
      const [[ax, ay], [bx, by]] = q.split('|').map(p => p.split(':').map(Number))
      e = [Math.min(ax, bx), Math.max(ax, bx), Math.min(ay, by)]
    }
    SPAN.set(k, e)
  }
  return e
}

type Opts = { limit?: number; budget?: number; deadline?: number; onSolution?: (s: Shape) => void }

/**
 * How many shapes (up to `limit`, default 2) have views `v`. `budget` caps the search steps: when hit, the search
 * stops with `gaveUp` (the count is then only a lower bound); so does passing `deadline` (a `performance.now()` time). Targets must have no partly hidden line (`#p`).
 */
export function solveShapes(v: ViewSet, cols: number, rows: number, maxH: number, o: Opts = {}): { count: number; gaveUp: boolean } {
  if ([...v.top, ...v.front, ...v.side].some(k => k.endsWith('#p'))) throw new Error('target views have a partly hidden line')
  const limit = o.limit ?? 2, budget = o.budget ?? Infinity, deadline = o.deadline ?? Infinity
  // caps: nothing in a column (row) rises above the highest line of the front (side) view over it
  const cap = (keys: Set<string>, lo: number) => {
    let top = 0
    for (const k of keys) {
      const [a, b, y] = span(k)
      if (a <= lo + 1 && b >= lo) top = Math.max(top, maxH - y)
    }
    return top
  }
  const colTop = Array.from({ length: cols }, (_, x) => cap(v.front, x)), rowTop = Array.from({ length: rows }, (_, y) => cap(v.side, rows - y - 1))
  const capAt = (x: number, y: number) => Math.min(colTop[x], rowTop[y])
  // a cylinder's circle always shows whole from above (nothing sits on it, its corners show a lower top or the floor)
  const circleSeen = (t: PieceType, x: number, y: number) => {
    const r = t === CYL1 ? 0.5 : t === CYL2 ? 1 : 0
    return !r || v.top.has(`C${x + r}:${rows - y - r}|${r}|0`)
  }
  // a roof's end (half circle) seen along its axis shows unless something in front rises above its base; the cells in
  // front of the first row (axis x) or the first column (axis y) are all placed by now
  const rises = (cx: number, cy: number, h: number) => hv[cx][cy] + capped[cx][cy] > h
  const roofEndOk = (dir: string, x: number, y: number, h: number) => {
    const view = dir === 'E' ? v.side : v.front, cx = dir === 'E' ? rows - y - 1 : x + 1
    for (let k = 0; k < 4; k++) if (view.has(`C${cx}:${maxH - h}|1|${k}`)) return true
    const hidden = (row: number) => { for (let a = 0; a < x; a++) if (rises(a, row, h)) return true; return false }
    if (dir === 'E') return hidden(y) && hidden(y + 1)
    for (let b = 0; b < y; b++) if (rises(x, b, h)) return true
    return false
  }
  // per cell: the ways to start a piece there that fit the grid
  const choices = Array.from({ length: cols }, (_, x) => Array.from({ length: rows }, (_, y) =>
    PIECES.flatMap(t => (circleSeen(t, x, y) && t.starts?.(x, y) || []).map(p => ({ t, p }))).filter(({ t, p }) => t.cells(p).every(([cx, cy]) => cx >= 0 && cy >= 0 && cx < cols && cy < rows))))
  const hv = Array.from({ length: cols }, () => new Array<number>(rows).fill(0))
  const forced = Array.from({ length: cols }, () => new Array<number>(rows).fill(-1)) // piece that already covers the cell
  const capped = Array.from({ length: cols }, () => new Array<number>(rows).fill(0)) // 1: a piece sits on the stack
  const topPlane = Array.from({ length: cols }, () => new Array<string | null>(rows).fill(null)) // a piece's top plane on the cell
  const placed: { t: PieceType; p: Placed }[] = []
  const plane = (x: number, y: number) => (x < 0 || y < 0 || x >= cols || y >= rows ? 'none' : topPlane[x][y] ?? (hv[x][y] ? 'top' + hv[x][y] : 'none'))
  // top view keys (screen (x, rows − y)): the edge left of cell (x, y), and the edge in front of it
  const leftKey = (x: number, y: number) => `${x}:${rows - y - 1}|${x}:${rows - y}`
  const frontKey = (x: number, y: number) => `${x}:${rows - y}|${x + 1}:${rows - y}`
  const topOk = (x: number, y: number) => {
    const p = plane(x, y), is = (k: string, other: string) => v.top.has(k) === (p !== other)
    if (!is(leftKey(x, y), plane(x - 1, y)) || !is(frontKey(x, y), plane(x, y - 1))) return false
    if (x === cols - 1 && !is(leftKey(cols, y), 'none')) return false
    if (y === rows - 1 && !is(frontKey(x, rows), 'none')) return false
    return true
  }

  /** The placed pieces as a Shape's ramps and rounds. */
  const pieces = (ps: typeof placed): Pick<Shape, 'ramps' | 'curves'> => {
    const ramps: Ramp[] = [], curves: Round[] = []
    for (const { t, p: { x, y, len, dir } } of ps) {
      if (t === RAMP) ramps.push({ x, y, len, dir })
      else curves.push(t === ROOF ? { kind: 'roof', x, y, len: len as 1 | 2, axis: dir === 'E' ? 'x' : 'y' } : { kind: 'cyl', x, y, d: t === CYL1 ? 1 : 2 })
    }
    return { ramps, curves }
  }
  const shapeNow = (): Shape => {
    const h = new Array<number>(cols * rows).fill(0)
    for (let x = 0; x < cols; x++) for (let y = 0; y < rows; y++) h[(rows - 1 - y) * cols + x] = hv[x][y]
    return { hm: new HeightMap(cols, rows, h), ...pieces(placed) }
  }
  /** The shape of only some cells (plus the pieces on them, with all their cells). */
  const partOf = (keep: (x: number, y: number) => boolean): Shape => {
    const ps = placed.filter(({ t, p }) => t.cells(p).some(([cx, cy]) => keep(cx, cy)))
    const on = new Set(ps.flatMap(({ t, p }) => t.cells(p).map(([cx, cy]) => cx + ',' + cy)))
    const h = new Array<number>(cols * rows).fill(0)
    for (let x = 0; x < cols; x++) for (let y = 0; y < rows; y++) if (keep(x, y) || on.has(x + ',' + y)) h[(rows - 1 - y) * cols + x] = hv[x][y]
    return { hm: new HeightMap(cols, rows, h), ...pieces(ps) }
  }
  /** Pieces strictly inside a strip (not on its 2 border lines, which cells not yet placed can still change) and
   *  covered on both sides are final: lines exactly where the target has lines. */
  const stripOk = (view: 'front' | 'side', s: Shape, lo: number) => {
    const k = exactView(s, maxH, view), target = v[view]
    for (const [piece, both] of k.covered) {
      if (!both) continue
      const [a, b] = span(piece)
      if (a < lo || a > lo + 1 || b < lo || b > lo + 1 || (a === b && (a === lo || a === lo + 1))) continue
      const mine = k.keys.has(piece) ? piece : k.keys.has(piece + '#p') ? piece + '#p' : null
      if (mine ? !target.has(mine) : target.has(piece) || target.has(piece + '#p')) return false
    }
    return true
  }
  // front: the slab of column x (cells in front of (x, y) are all placed); side: row y, from every placed cell
  const cellOk = (x: number, y: number) =>
    stripOk('front', partOf((cx, cy) => cx === x && cy <= y), x) &&
    stripOk('side', partOf((cx, cy) => cx < x || (cx === x && cy <= y)), rows - y - 1)

  const frontDecided = (k: string, x: number) => { const [a, b] = span(k); return b <= x + 1 && !(a === x + 1 && b === x + 1) }
  const columnOk = (x: number) => {
    const front = exactView(shapeNow(), maxH, 'front').keys
    for (const k of front) if (frontDecided(k, x) && !v.front.has(k)) return false
    for (const k of v.front) if (frontDecided(k, x) && !front.has(k)) return false
    return true
  }
  const sameAll = () => {
    const sv = exactViews(shapeNow(), maxH), eq = (a: Set<string>, b: Set<string>) => a.size === b.size && [...a].every(k => b.has(k))
    return eq(sv.top, v.top) && eq(sv.front, v.front) && eq(sv.side, v.side)
  }

  let count = 0, steps = 0, gaveUp = false
  const done = () => count >= limit || gaveUp
  const rec = (k: number): void => {
    if (done()) return
    if (++steps > budget || performance.now() > deadline) { gaveUp = true; return }
    if (k === cols * rows) { if (sameAll()) { count++; o.onSolution?.(shapeNow()) } return }
    const x = Math.floor(k / rows), y = k % rows
    const next = () => { if (topOk(x, y) && cellOk(x, y) && (y < rows - 1 || columnOk(x))) rec(k + 1) }
    const f = forced[x][y]
    if (f >= 0) { // part of a piece started earlier: its height and piece are fixed
      next()
      return
    }
    for (let h = 0; h <= capAt(x, y) && !done(); h++) {
      hv[x][y] = h
      next()
      if (h + 1 > capAt(x, y)) continue
      for (const { t, p } of choices[x][y]) {
        if (done()) break
        const cells = t.cells(p)
        if (cells.some(([cx, cy]) => (cx !== x || cy !== y) && forced[cx][cy] >= 0 || h + 1 > capAt(cx, cy))) continue
        if (t === ROOF && !roofEndOk(p.dir, x, y, h)) continue
        const q = { ...p, z: h }
        placed.push({ t, p: q })
        // every cell gets the base height now: the low end (which carries it) may come later in search order
        // a cylinder's cell edges show the stack top under its corners (its circle only touches them)
        const round = t === CYL1 || t === CYL2
        cells.forEach(([cx, cy], i) => { forced[cx][cy] = placed.length - 1; capped[cx][cy] = 1; hv[cx][cy] = h; topPlane[cx][cy] = round ? null : t.section(q, i, 'top', 1, 1, 2) })
        forced[x][y] = -1
        next()
        for (const [cx, cy] of cells) { forced[cx][cy] = -1; capped[cx][cy] = 0; topPlane[cx][cy] = null; if (cx !== x || cy !== y) hv[cx][cy] = 0 }
        placed.pop()
      }
    }
    hv[x][y] = 0
  }
  rec(0)
  return { count, gaveUp }
}
