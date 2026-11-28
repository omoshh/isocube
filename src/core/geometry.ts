// Isometric lattice: point (t, m) has screen u = t*S, v = m + t/2 (v up). Ported from reference/index.html.
/** Exact point: the real coordinates are t + rt·√2 and m + rm·√2 (rt, rm only for the 45° points of arcs). */
export type Pt = { t: number; m: number; rt?: number; rm?: number }
export type SegKey = string
export type TriKey = string
export type Line = { a: Pt; b: Pt }
export type GPt = { x: number; y: number }

const S = Math.sqrt(3) / 2
export const ISO_DIRS: readonly Pt[] = [{ t: 0, m: 1 }, { t: 1, m: 0 }, { t: 1, m: -1 }]

export const proj = (x: number, y: number, z: number): Pt => ({ t: x - y, m: y + z })

const rational = (p: Pt) => !p.rt && !p.rm
export const ptKey = (p: Pt) => (rational(p) ? p.t + ':' + p.m : `${p.t}~${p.rt ?? 0}:${p.m}~${p.rm ?? 0}`)
export const samePt = (a: Pt, b: Pt) => ptKey(a) === ptKey(b)
export function toUV(p: Pt): [number, number] {
  const t = p.t + (p.rt ?? 0) * Math.SQRT2, m = p.m + (p.rm ?? 0) * Math.SQRT2
  return [t * S, m + t / 2]
}

export function segKey(p: Pt, q: Pt): SegKey {
  const A = ptKey(p), B = ptKey(q)
  if (A === B) throw new Error('a segment needs two different points')
  return A < B ? A + '|' + B : B + '|' + A
}

export function parsePt(s: string): Pt {
  const [t, m] = s.split(':')
  if (!t.includes('~')) return { t: +t, m: +m }
  const [ta, tb] = t.split('~').map(Number), [ma, mb] = m.split('~').map(Number)
  return { t: ta, m: ma, rt: tb, rm: mb }
}
export const segEnds = (k: SegKey): [Pt, Pt] => { const [a, b] = k.split('|'); return [parsePt(a), parsePt(b)] }

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : Math.abs(a))

/** The lattice direction of a line whose ends have the same √2 parts and a rational step along one of ISO_DIRS, else null. */
export function latticeDir(a: Pt, b: Pt): Pt | null {
  if ((a.rt ?? 0) !== (b.rt ?? 0) || (a.rm ?? 0) !== (b.rm ?? 0)) return null
  const dt = b.t - a.t, dm = b.m - a.m
  return ISO_DIRS.find(d => dt * d.m - dm * d.t === 0) ?? null
}

/** Drawn line → stored pieces, split at every lattice point on it (so unit and round 3 diagonal keys stay as they were).
 *  A line with √2 parts is split the same way on its rational parts when it lies in a lattice direction. */
export function linePieces({ a, b }: Line): SegKey[] {
  if (samePt(a, b)) return []
  const half = (p: Pt) => Number.isInteger(2 * p.t) && Number.isInteger(2 * p.m)
  const sq = !rational(a) || !rational(b)
  if (sq && !latticeDir(a, b)) return crossingPieces(a, b) ?? [segKey(a, b)]
  if (!half(a) || !half(b)) return [segKey(a, b)]
  const A = [2 * a.t, 2 * a.m], D = [2 * (b.t - a.t), 2 * (b.m - a.m)], g = gcd(D[0], D[1])
  const cuts: Pt[] = [a]
  for (let i = 1; i < g; i++) {
    const T = A[0] + D[0] / g * i, M = A[1] + D[1] / g * i
    if (T % 2 === 0 && M % 2 === 0) cuts.push({ ...(sq ? { rt: a.rt, rm: a.rm } : {}), t: T / 2 + 0, m: M / 2 + 0 })
  }
  cuts.push(b)
  return cuts.slice(1).map((q, i) => segKey(cuts[i], q))
}

/** Sign of x + y·√2, exact for the dyadic numbers of keys. */
function sign2(x: number, y: number): number {
  const sx = Math.sign(x), sy = Math.sign(y)
  return !sy || sx === sy ? sx : !sx ? sy : sx * Math.sign(x * x - 2 * y * y)
}

/** A line whose ends differ in their √2 parts (a cube edge ending on a silhouette crossing) and that lies on a
 *  rational lattice line: its pieces between the whole lattice points strictly inside. Else null. */
function crossingPieces(a: Pt, b: Pt): SegKey[] | null {
  const ar = a.rt ?? 0, am = a.rm ?? 0, dr = (b.rt ?? 0) - ar, dq = (b.rm ?? 0) - am
  const d = ISO_DIRS.find(d => (b.t - a.t) * d.m - (b.m - a.m) * d.t === 0 && dr * d.m - dq * d.t === 0)
  if (!d || d.m * ar - d.t * am !== 0) return null // not a lattice direction, or a √2 offset: no lattice points on it
  // position along the line: the t coordinate (m for the vertical direction), as rational + √2 parts
  const at = (p: Pt) => (d.t ? [p.t, p.rt ?? 0] : [p.m, p.rm ?? 0])
  const [pa, sa] = at(a), [pb, sb] = at(b), up = sign2(pb - pa, sb - sa) > 0
  const lo = Math.floor(Math.min(pa + sa * Math.SQRT2, pb + sb * Math.SQRT2)), hi = Math.ceil(Math.max(pa + sa * Math.SQRT2, pb + sb * Math.SQRT2))
  const cuts: Pt[] = [a]
  for (let i = 0; i <= hi - lo; i++) {
    const n = up ? lo + i : hi - i, k = n - pa // floats only bound the loop; exact signs decide
    if (sign2(n - pa, -sa) * sign2(n - pb, -sb) >= 0) continue
    const p = { t: a.t + k * d.t + 0, m: a.m + k * d.m + 0 }
    if (Number.isInteger(p.t) && Number.isInteger(p.m)) cuts.push(p)
  }
  cuts.push(b)
  return cuts.slice(1).map((q, i) => segKey(cuts[i], q))
}

/** A coordinate as [rational, √2] parts. Sums, differences and products of the dyadic numbers of keys are exact in floats. */
type Q2 = [number, number]
const qt = (p: Pt): Q2 => [p.t, p.rt ?? 0], qm = (p: Pt): Q2 => [p.m, p.rm ?? 0]
const qsub = (a: Q2, b: Q2): Q2 => [a[0] - b[0], a[1] - b[1]]
const qmul = (a: Q2, b: Q2): Q2 => [a[0] * b[0] + 2 * a[1] * b[1], a[0] * b[1] + a[1] * b[0]]
/** r lies on the line through p and q (exact: the cross product is 0 in both parts). */
function onLine(p: Pt, q: Pt, r: Pt): boolean {
  const c = qsub(qmul(qsub(qt(q), qt(p)), qsub(qm(r), qm(p))), qmul(qsub(qm(q), qm(p)), qsub(qt(r), qt(p))))
  return c[0] === 0 && c[1] === 0
}

/** Stored line pieces → the keys they would have been drawn as in single strokes: collinear pieces that touch or overlap
 *  join into one segment, cut again by linePieces. So where strokes start and end (a midpoint, a crossing) does not change
 *  the keys. Pieces already cut at lattice points (as linePieces gives) come back unchanged. Exact. */
export function canonLines(keys: SegKey[]): SegKey[] {
  const groups: [Pt, Pt][][] = []
  for (const k of keys) {
    const [a, b] = segEnds(k), g = groups.find(([[p, q]]) => onLine(p, q, a) && onLine(p, q, b))
    if (g) g.push([a, b]); else groups.push([[a, b]])
  }
  const out = new Set<SegKey>()
  for (const g of groups) {
    const [p, q] = g[0], dt = qsub(qt(q), qt(p)), pos = dt[0] || dt[1] ? qt : qm // order by t, by m on a vertical line
    const cmp = (x: Pt, y: Pt) => { const d = qsub(pos(x), pos(y)); return sign2(d[0], d[1]) }
    const segs = g.map(([a, b]) => (cmp(a, b) < 0 ? [a, b] : [b, a])).sort((x, y) => cmp(x[0], y[0]))
    let [s, e] = segs[0]
    for (const [a, b] of segs.slice(1)) {
      if (cmp(a, e) <= 0) { if (cmp(b, e) > 0) e = b; continue } // touches or overlaps
      for (const k of linePieces({ a: s, b: e })) out.add(k)
      ;[s, e] = [a, b]
    }
    for (const k of linePieces({ a: s, b: e })) out.add(k)
  }
  return [...out].sort()
}

export function triAt(u: number, v: number): TriKey {
  const t = u / S
  return Math.floor(t) + ',' + Math.floor(v - t / 2) + ',' + Math.floor(v + t / 2)
}

function triVerts(k: TriKey): Pt[] {
  const [kk, a, b] = k.split(',').map(Number), out: Pt[] = []
  for (const [w1, w2] of [[a, b], [a + 1, b + 1], [a, b + 1], [a + 1, b]]) {
    const t = w2 - w1
    if (t >= kk && t <= kk + 1) out.push({ t, m: w1 })
  }
  return out
}

export function triEdges(t: TriKey): SegKey[] {
  const [p, q, r] = triVerts(t)
  return [segKey(p, q), segKey(q, r), segKey(r, p)]
}

export function segTriangles(s: SegKey): [TriKey, TriKey] {
  const [p, q] = segEnds(s)
  const pu = p.t * S, pv = p.m + p.t / 2, qu = q.t * S, qv = q.m + q.t / 2
  const du = qu - pu, dv = qv - pv, len = Math.hypot(du, dv), e = 0.05
  const mu = (pu + qu) / 2, mv = (pv + qv) / 2, nu = -dv / len * e, nv = du / len * e
  return [triAt(mu + nu, mv + nv), triAt(mu - nu, mv - nv)]
}

export function triNeighbours(t: TriKey): TriKey[] {
  return triEdges(t).map(s => segTriangles(s).find(x => x !== t)!)
}

export function gridSegKey(p: GPt, q: GPt): string {
  if (Math.abs(q.x - p.x) + Math.abs(q.y - p.y) !== 1) throw new Error('not a unit grid segment')
  const A = p.x + ':' + p.y, B = q.x + ':' + q.y
  return A < B ? A + '|' + B : B + '|' + A
}
