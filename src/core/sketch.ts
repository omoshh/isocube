// General hidden-line drawing: which edges of a set of faces show, seen along one direction.
// Every projected face edge is split into lattice pieces; a piece is a line when the nearest faces just left and just
// right of it differ in plane (or one side shows nothing), a seam when they differ but share a plane.
import { arcPieces, BASIS, extrude, type Plane } from './arcs'
import { inPoly, type P2 } from './areas'
import { linePieces, parsePt, proj, segKey, toUV, type Line, type Pt, type SegKey } from './geometry'
import type { EdgeSet } from './shape'
import { silhouetteCrossings } from './snap'
import { ISO, shapeFaces, type Face3, type P3, type Shape } from './solid'

export type Sketch = { lines: Set<string>; seams: Set<string>; partial: boolean; partials: Set<string>; owners: Set<string>; covered: Map<string, boolean>
  /** For each partly hidden line piece: the parts (from, to as fractions 0–1) where it shows as a line. */
  runs: Map<string, [number, number][]>
  /** Per candidate element: shows all along ('line'), in part ('partial') or not at all (''). */
  elems: ('line' | 'partial' | '')[] }
/** A curve the picture may show that is not a face edge (arc eighths, silhouettes): its point at fraction f, judged with side samples `off` away. */
export type Elem = { at: (f: number) => P2; off: number }
/** eps: side-sample offset; edgeless: faces whose edges are not pieces (curved strips); extra: more pieces; elems: candidate elements. */
export type SketchOpts = { eps?: number; edgeless?: (f: Face3) => boolean; extra?: [P2, P2][]; elems?: Elem[] }

const FRACTIONS = [0.11, 0.29, 0.47, 0.63, 0.87] // avoid ½, ⅓, ¼: edges of other faces often cross there
const EPS = 1e-4
const sub = (a: P3, b: P3): P3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const cross = (a: P3, b: P3): P3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const dot = (a: P3, b: P3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const ends = (k: string): [P2, P2] => k.split('|').map(p => p.split(':').map(Number)) as [P2, P2]

/**
 * @param to2  3D point → 2D picture point (the coordinates keys use)
 * @param lift 2D picture point → some 3D point that projects to it
 * @param D    view direction, away from the viewer (depth grows along it)
 * @param key  2D segment → its lattice piece keys
 */
export function sketch(faces: Face3[], to2: (p: P3) => P2, lift: (q: P2) => P3, D: P3, key: (a: P2, b: P2) => string[], so: SketchOpts = {}): Sketch {
  const eps = so.eps ?? EPS
  const fs = faces.map(f => {
    const poly = f.pts.map(to2), n = cross(sub(f.pts[1], f.pts[0]), sub(f.pts[2], f.pts[0]))
    const xs = poly.map(p => p[0]), ys = poly.map(p => p[1])
    return { f, poly, n, nD: dot(n, D), box: [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)] }
  }).filter(g => Math.abs(g.nD) > 1e-12)
  const nearest = (q: P2) => {
    let best: (typeof fs)[number] | null = null, bs = Infinity
    for (const g of fs) {
      if (q[0] < g.box[0] || q[0] > g.box[1] || q[1] < g.box[2] || q[1] > g.box[3] || !inPoly(g.poly, q)) continue
      const s = dot(g.n, sub(g.f.pts[0], lift(q))) / g.nD
      if (s < bs) { bs = s; best = g }
    }
    return best?.f ?? null
  }

  const pieces = new Set<string>()
  for (const { f } of fs) if (!so.edgeless?.(f)) for (let i = 0; i < f.pts.length; i++) {
    const a = to2(f.pts[i]), b = to2(f.pts[(i + 1) % f.pts.length])
    if (a[0] !== b[0] || a[1] !== b[1]) for (const k of key(a, b)) pieces.add(k)
  }
  for (const [a, b] of so.extra ?? []) for (const k of key(a, b)) pieces.add(k)
  // the strips of one curved face count as one face (their joins are not seams)
  type F = Face3 | null
  const kind = (L: F, R: F) => !L && !R ? '' : L === R || (L && R && L.plane === R.plane && L.plane.startsWith('cv:')) ? ''
    : L && R && L.plane === R.plane ? 'seam' : 'line'

  const lines = new Set<string>(), seams = new Set<string>(), owners = new Set<string>(), covered = new Map<string, boolean>()
  const partials = new Set<string>(), runs = new Map<string, [number, number][]>()
  for (const k of pieces) {
    const [a, b] = ends(k), d: P2 = [b[0] - a[0], b[1] - a[1]], len = Math.hypot(d[0], d[1])
    const o: P2 = [-d[1] / len * eps, d[0] / len * eps]
    const isLine = (t: number) => {
      const c: P2 = [a[0] + d[0] * t, a[1] + d[1] * t], L = nearest([c[0] + o[0], c[1] + o[1]]), R = nearest([c[0] - o[0], c[1] - o[1]])
      return L !== R && !(L && R && L.plane === R.plane)
    }
    const kinds = new Set<string>()
    let both = true
    for (const t of FRACTIONS) {
      const c: P2 = [a[0] + d[0] * t, a[1] + d[1] * t]
      const L = nearest([c[0] + o[0], c[1] + o[1]]), R = nearest([c[0] - o[0], c[1] - o[1]])
      if (L) owners.add(L.owner)
      if (R) owners.add(R.owner)
      if (!L || !R) both = false
      kinds.add(kind(L, R))
    }
    covered.set(k, both)
    if (kinds.size > 1) {
      partials.add(k)
      // where the piece shows: 48 samples, each change of state found by bisection
      const N = 48, at = (i: number) => (i + 0.5) / N, rs: [number, number][] = []
      let start = isLine(at(0)) ? 0 : -1
      for (let i = 1; i < N; i++) {
        const prev = start >= 0, now = isLine(at(i))
        if (prev === now) continue
        let lo = at(i - 1), hi = at(i)
        for (let j = 0; j < 30; j++) { const m = (lo + hi) / 2; if (isLine(m) === prev) lo = m; else hi = m }
        if (prev) { rs.push([start, (lo + hi) / 2]); start = -1 } else start = (lo + hi) / 2
      }
      if (start >= 0) rs.push([start, 1])
      runs.set(k, rs)
    }
    if (kinds.has('line')) lines.add(k)
    else if (kinds.has('seam')) seams.add(k)
  }
  const elems = (so.elems ?? []).map(e => {
    const ks = new Set<boolean>()
    for (const f of FRACTIONS) {
      const c = e.at(f), p = e.at(f + 1e-4), q = e.at(f - 1e-4), d: P2 = [p[0] - q[0], p[1] - q[1]], len = Math.hypot(d[0], d[1])
      const o: P2 = [-d[1] / len * e.off, d[0] / len * e.off], L = nearest([c[0] + o[0], c[1] + o[1]]), R = nearest([c[0] - o[0], c[1] - o[1]])
      if (L) owners.add(L.owner)
      if (R) owners.add(R.owner)
      ks.add(kind(L, R) === 'line')
    }
    return ks.size > 1 ? 'partial' : ks.has(true) ? 'line' : ''
  })
  return { lines, seams, partial: partials.size > 0, partials, owners, covered, runs, elems }
}

// the side samples sit EPS off the line, so the found ends are a hair off: snap to 1/120 (crossings here have small denominators)
function rounded(piece: string, rs: [number, number][]): string[] {
  const [a, b] = ends(piece), r6 = (x: number) => Math.round(x * 120) / 120 + 0
  const pt = (t: number) => ({ t: r6(a[0] + (b[0] - a[0]) * t), m: r6(a[1] + (b[1] - a[1]) * t) })
  return rs.map(([f, t]) => segKey(pt(f), pt(t)))
}

const isoTo2 = ([x, y, z]: P3): P2 => [x - y, y + z]
const isoKey = (a: P2, b: P2) => linePieces({ a: { t: a[0], m: a[1] }, b: { t: b[0], m: b[1] } }) as SegKey[]
const real = (p: Pt): P2 => [p.t + (p.rt ?? 0) * Math.SQRT2, p.m + (p.rm ?? 0) * Math.SQRT2]
const ARC_OFF = 1 / 120 // more than the strips' chord error (under 1/1000 of a cell)

/** The iso picture of a shape (front view of the round), with lattice keys like `computeEdges`. With `clip`, a partly
 *  hidden line becomes the keys of its visible parts (display only: the back picture; fair front pictures have none). */
export function shapeEdges(s: Shape, o: { clip?: boolean } = {}): EdgeSet & { partial: boolean; owners: Set<string> } {
  if (s.curves?.length) return roundEdges(s, o.clip ?? false)
  const k = sketch(shapeFaces(s, ISO), isoTo2, ([t, m]) => [t, 0, m], [1, 1, -1], isoKey)
  const shape = new Set(k.lines)
  if (o.clip) for (const [piece, rs] of k.runs) {
    shape.delete(piece)
    for (const x of rounded(piece, rs)) shape.add(x)
  }
  return { shape, seams: k.seams, partial: k.partial, owners: k.owners }
}

/**
 * With round pieces: each round adds its ellipse eighths (ArcKeys) and silhouettes as candidate elements, a roof its base
 * edges as pieces. A line partly hidden behind a round piece ends exactly where it meets a visible silhouette (front
 * picture too); any other partly hidden line, arc eighth or silhouette makes the picture partial. Partly hidden seams do not.
 */
function roundEdges(s: Shape, clip: boolean): EdgeSet & { partial: boolean; owners: Set<string> } {
  const els: (Elem & { keys: string[]; line?: Line })[] = [], base: [P2, P2][] = []
  for (const c of s.curves!) {
    const z = s.hm.at(c.x, s.hm.rows - 1 - c.y), cyl = c.kind === 'cyl'
    const plane: Plane = cyl ? 'z' : c.axis, r = cyl ? c.d / 2 : 1, len = cyl ? 1 : c.len
    const centre = cyl ? proj(c.x + r, c.y + r, z) : c.axis === 'x' ? proj(c.x, c.y + 1, z) : proj(c.x + 1, c.y, z)
    const ci = { plane, c: centre, r: r as 0.5 | 1 }, keys = arcPieces({ ...ci, k0: 0, n: cyl ? 8 : 4 }), ex = extrude(keys, ci, len)
    // the end whose flat face looks away (a cylinder's bottom, a roof's far end) shows only the eighths whose strips face
    // the viewer: the others lie behind the piece itself (and near the silhouette closer to it than the side samples)
    const away = plane === 'z' ? keys : ex.arcs, e2D = plane === 'z' ? -1 : 1
    const facing = (k: string) => { const th = (Number(k.split('|')[3]) + 0.5) * Math.PI / 4; return e2D * Math.sin(th) - Math.cos(th) > 0 }
    for (const k of [...keys, ...ex.arcs].filter(k => !away.includes(k) || facing(k))) {
      const [, cs, , ks] = k.split('|'), C = parsePt(cs), [e1, e2] = BASIS[plane]
      const at = (f: number): P2 => {
        const th = (Number(ks) + f) * Math.PI / 4, co = Math.cos(th), si = Math.sin(th)
        return [C.t + r * (co * e1.t + si * e2.t), C.m + r * (co * e1.m + si * e2.m)]
      }
      els.push({ at, off: ARC_OFF, keys: [k] })
    }
    for (const l of ex.lines) {
      const a = real(l.a), b = real(l.b)
      els.push({ at: f => [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f], off: 1e-8, keys: linePieces(l), line: l })
    }
    if (!cyl) {
      const [w, h] = c.axis === 'x' ? [len, 2] : [2, len], q = [[0, 0], [w, 0], [w, h], [0, h]].map(([i, j]) => isoTo2([c.x + i, c.y + j, z]))
      for (let i = 0; i < 4; i++) base.push([q[i], q[(i + 1) % 4]])
    }
  }
  // a small side offset, so run ends found by bisection land within 1e-6 of the crossing they belong to
  const k = sketch(shapeFaces(s, ISO), isoTo2, ([t, m]) => [t, 0, m], [1, 1, -1], isoKey,
    { eps: 1e-8, edgeless: f => f.owner.startsWith('v:'), extra: base, elems: els })
  const shape = new Set(k.lines)
  let partial = k.elems.includes('partial')
  els.forEach((e, i) => { if (k.elems[i]) for (const x of e.keys) shape.add(x) })
  const crossings = silhouetteCrossings(els.filter((e, i) => e.line && k.elems[i] === 'line').map(e => segKey(e.line!.a, e.line!.b)))
    .map(p => ({ p, uv: toUV(p) }))
  for (const [piece, rs] of k.runs) {
    if (!k.lines.has(piece)) continue // a partly hidden seam
    const [a, b] = ends(piece)
    const end = (f: number): Pt | undefined => {
      if (f === 0 || f === 1) return { t: f ? b[0] : a[0], m: f ? b[1] : a[1] }
      const [u, v] = toUV({ t: a[0] + (b[0] - a[0]) * f, m: a[1] + (b[1] - a[1]) * f })
      return crossings.find(x => Math.hypot(x.uv[0] - u, x.uv[1] - v) < 1e-6)?.p
    }
    const parts = rs.map(([f, g]) => [end(f), end(g)])
    if (parts.every(([p, q]) => p && q)) {
      shape.delete(piece)
      for (const [p, q] of parts) for (const x of linePieces({ a: p!, b: q! })) shape.add(x)
    } else {
      partial = true
      if (clip) { shape.delete(piece); for (const x of rounded(piece, rs)) shape.add(x) }
    }
  }
  return { shape, seams: k.seams, partial, owners: k.owners }
}
