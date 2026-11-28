// Piece types: what a shape is built from (round 4: a cube, a ramp, cylinders and roofs).
import { FRONT, SIDE, TOP, axisPlane, rampCells, slopePlane, type Dir, type P3, type Round } from './solid'

/**
 * A placed piece: (x, y) its first cell (a ramp's low-end cell, a round piece's lowest-x lowest-y cell), z its base;
 * `len` and `dir` mean nothing for a cube. A cylinder: len = its width, dir 'E'. A roof: len along its axis, dir 'E'
 * for axis x, 'N' for axis y.
 */
export type Placed = { x: number; y: number; z: number; len: 1 | 2 | 3; dir: Dir }
/** A face of a piece with its outward normal. */
export type PieceFace = { pts: P3[]; plane: string; n: P3 }
export type AxisView = 'top' | 'front' | 'side'
/**
 * A piece's outline in one view, in view-plane coordinates: top (x, y), front (x, z), side (y, z).
 * A segment runs between lattice points with slope 0, ∞, ±1, ±½ or ±⅓ (its crossings then stay on the 1/60 grid).
 */
export type Curve = { kind: 'segment'; a: [number, number]; b: [number, number] }
  /** Eighths `from` … `to` − 1 of a circle, counted counter-clockwise in view-plane coordinates from +u. */
  | { kind: 'arc'; centre: [number, number]; r: number; from: number; to: number }

export type PieceType = {
  name: string
  /** The cells (x, y) the piece stands on; the piece fills heights z … z + 1 above each. */
  cells(p: Placed): [number, number][]
  /** Its faces that can face a viewer above, in front or at the side, with outward normals; the caller culls covered ones. */
  faces(p: Placed): PieceFace[]
  /**
   * The outline of its faces that face viewer `v`, minus faces a neighbour covers (`at` tells what fills a unit cube
   * of space), relative to the piece's (x, y, z) in view-plane coordinates. These are the sketch's edges: the lines of
   * the view can only lie on them. The caller must not change the array (piece types share them); `p` is read only
   * during the call.
   */
  outline(p: Placed, v: AxisView, at: (x: number, y: number, z: number) => PieceType | undefined): readonly Curve[]
  /**
   * The plane key of the face seen at one point of cell `i` of the piece, or null when the piece does not cover it there.
   * (u, w) is the point inside the cell scaled by S (0 … S): top (x, y), front (x, z), side (y, z), from the cell's low
   * corner. Points that another cell of the same piece always hides in front may report any plane of the piece.
   */
  section(p: Placed, i: number, v: AxisView, u: number, w: number, S: number): string | null
  /**
   * For solvers: the ways to put the piece on top of the stack at cell (x, y) whose other cells come later in search
   * order (column by column, front row first), z left 0. None for a cube: stacks are cubes.
   */
  starts?(x: number, y: number): Placed[]
}

const sub = (a: P3, b: P3): P3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const cross = (a: P3, b: P3): P3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const dot = (a: P3, b: P3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const mean = (ps: P3[]): P3 => [0, 1, 2].map(k => ps.reduce((s, p) => s + p[k], 0) / ps.length) as P3

// plane keys are looked up for every sampled point, so they are built once
const keys: Record<'top' | 'front' | 'side', string[]> = { top: [], front: [], side: [] }
const key = (prefix: 'top' | 'front' | 'side', n: number) => (keys[prefix][n + 8] ??= prefix + n)
const slopeKeys = new Map<number, string>()
const slopeKey = (r: Placed) => {
  const code = (((('EWNS'.indexOf(r.dir) * 4 + r.len) * 64 + r.x) * 64 + r.y) * 64) + r.z
  let k = slopeKeys.get(code)
  if (k === undefined) slopeKeys.set(code, (k = slopePlane(r, r.z)))
  return k
}
const STEP: Record<Dir, [number, number]> = { E: [1, 0], W: [-1, 0], N: [0, 1], S: [0, -1] }

const seg = (a: [number, number], b: [number, number]): Curve => ({ kind: 'segment', a, b })
const SQUARE: readonly Curve[] = [seg([0, 0], [1, 0]), seg([1, 0], [1, 1]), seg([1, 1], [0, 1]), seg([0, 1], [0, 0])], NONE: readonly Curve[] = []
/** View-plane coordinates of a 3D point. */
const plane2 = (v: AxisView, p: P3): [number, number] => (v === 'top' ? [p[0], p[1]] : v === 'front' ? [p[0], p[2]] : [p[1], p[2]])
// a function: solid.ts imports this file, so solid's constants exist only once calls start
const VIEW_DIR = () => ({ top: TOP, front: FRONT, side: SIDE })

export const CUBE: PieceType = {
  name: 'cube',
  cells: p => [[p.x, p.y]],
  faces: ({ x, y, z }) => [
    { n: [0, 0, 1], pts: [[x, y, z + 1], [x + 1, y, z + 1], [x + 1, y + 1, z + 1], [x, y + 1, z + 1]] },
    { n: [0, -1, 0], pts: [[x, y, z], [x + 1, y, z], [x + 1, y, z + 1], [x, y, z + 1]] },
    { n: [-1, 0, 0], pts: [[x, y, z], [x, y + 1, z], [x, y + 1, z + 1], [x, y, z + 1]] },
  ].map(f => ({ ...f, n: f.n as P3, pts: f.pts as P3[], plane: axisPlane(f.n as P3, f.pts[0] as P3) })),
  // as shapeFaces: a top face is covered by anything above it, a front or side face only by a cube
  outline: ({ x, y, z }, v, at) =>
    (v === 'top' ? !at(x, y, z + 1) : v === 'front' ? at(x, y - 1, z) !== CUBE : at(x - 1, y, z) !== CUBE) ? SQUARE : NONE,
  section: (p, _i, v) => (v === 'top' ? key('top', p.z + 1) : v === 'front' ? key('front', p.y) : key('side', p.x)),
}

// a ramp's outline at the origin, per direction, length and view (its faces are not covered by anything)
const rampOutlines: Curve[][] = []

export const RAMP: PieceType = {
  name: 'ramp',
  cells: p => rampCells(p),
  faces(r) {
    // (a, w, z): a = distance up the slope from the low edge, w = across it
    const L = r.len, b = r.z
    const at = ([a, w, z]: P3): P3 => r.dir === 'E' ? [r.x + a, r.y + w, z] : r.dir === 'W' ? [r.x + 1 - a, r.y + w, z]
      : r.dir === 'N' ? [r.x + w, r.y + a, z] : [r.x + w, r.y + 1 - a, z]
    const centre = at([L * 2 / 3, 0.5, b + 1 / 3])
    const raw: [P3[], string | null][] = [
      [[[0, 0, b], [0, 1, b], [L, 1, b + 1], [L, 0, b + 1]], slopePlane(r, b)],
      [[[0, 0, b], [L, 0, b], [L, 0, b + 1]], null],
      [[[0, 1, b], [L, 1, b], [L, 1, b + 1]], null],
      [[[L, 0, b], [L, 1, b], [L, 1, b + 1], [L, 0, b + 1]], null],
    ]
    return raw.map(([q, plane]) => {
      const pts = q.map(at)
      let n = cross(sub(pts[1], pts[0]), sub(pts[2], pts[0]))
      if (dot(n, sub(mean(pts), centre)) < 0) n = [-n[0], -n[1], -n[2]]
      return { pts, n, plane: plane ?? axisPlane(n, pts[0]) }
    })
  },
  outline(r, v) {
    const k = ('EWNS'.indexOf(r.dir) * 4 + r.len) * 3 + (v === 'top' ? 0 : v === 'front' ? 1 : 2)
    let segs = rampOutlines[k]
    if (!segs) {
      segs = []
      for (const f of RAMP.faces({ x: 0, y: 0, z: 0, len: r.len, dir: r.dir })) {
        const n = f.n, d = VIEW_DIR()[v]
        if (n[0] * d[0] + n[1] * d[1] + n[2] * d[2] <= 0) continue
        for (let j = 0; j < f.pts.length; j++) {
          const a = plane2(v, f.pts[j]), b = plane2(v, f.pts[(j + 1) % f.pts.length])
          if (a[0] !== b[0] || a[1] !== b[1]) segs.push(seg(a, b))
        }
      }
      rampOutlines[k] = segs
    }
    return segs
  },
  section(r, i, v, u, w, S) {
    if (v === 'top') return slopeKey(r)
    const c = r.x + STEP[r.dir][0] * i, d = r.y + STEP[r.dir][1] * i, L = r.len, along = r.dir === 'E' || r.dir === 'W'
    const facing = v === 'front' ? !along : along // the slope runs in depth: seen as the slope or as the high end
    if (facing) {
      if (w * L > (i + 1) * S) return null
      const up = r.dir === 'N' || r.dir === 'E' // rising away from the viewer: the slope shows
      return up ? slopeKey(r) : v === 'front' ? key('front', d) : key('side', c)
    }
    // the slope runs across the view: the side triangle, height a / L at distance a up the slope
    const a = r.dir === 'E' || r.dir === 'N' ? i * S + u : (i + 1) * S - u
    return w * L <= a ? (v === 'front' ? key('front', r.y) : key('side', r.x)) : null
  },
  // the cells run from (x, y) along +x (E, W) or +y (N, S); the low end is the first (E, N) or the last (W, S)
  starts: (x, y) => (['E', 'W', 'N', 'S'] as Dir[]).flatMap(dir => ([1, 2, 3] as const).map((len): Placed => {
    const k = dir === 'E' || dir === 'N' ? 0 : len - 1
    return dir === 'E' || dir === 'W' ? { x: x + k, y, z: 0, len, dir } : { x, y: y + k, z: 0, len, dir }
  })),
}

// --- round pieces: a cylinder standing up, a roof (half cylinder) lying along x or y ---
const curvedKeys = new Map<number, string>()
/** The curved face's plane key: one per piece. */
const curvedKey = (p: Placed) => {
  const code = (p.x * 64 + p.y) * 64 + p.z
  let k = curvedKeys.get(code)
  if (k === undefined) curvedKeys.set(code, (k = 'cv:' + p.x + ',' + p.y + ',' + p.z))
  return k
}
const STRIPS = 96 // per full turn: a multiple of 8, so eighth points are strip corners
/** A round piece's faces: the curved face around axis `A` (length `len` from `o`) in strips, and both flat ends. */
function roundFaces(o: P3, A: P3, len: number, E1: P3, E2: P3, r: number, half: boolean, curved: string): PieceFace[] {
  const n = half ? STRIPS / 2 : STRIPS, ang = (j: number) => (2 * Math.PI * j) / STRIPS
  const at = (t: number, a: number): P3 => [0, 1, 2].map(k => o[k] + t * A[k] + r * (Math.cos(a) * E1[k] + Math.sin(a) * E2[k])) as P3
  const out: PieceFace[] = []
  for (let j = 0; j < n; j++) {
    const m = ang(j + 0.5), nn = [0, 1, 2].map(k => Math.cos(m) * E1[k] + Math.sin(m) * E2[k]) as P3
    out.push({ pts: [at(0, ang(j)), at(0, ang(j + 1)), at(len, ang(j + 1)), at(len, ang(j))], n: nn, plane: curved })
  }
  const ring = Array.from({ length: half ? n + 1 : n }, (_, j) => ang(j))
  for (const [t, s] of [[0, -1], [len, 1]]) {
    const pts = ring.map(a => at(t, a)), nn = A.map(c => s * c) as P3
    out.push({ pts, n: nn, plane: axisPlane(nn, pts[0]) })
  }
  return out
}
const arc = (cx: number, cy: number, r: number, from: number, to: number): Curve => ({ kind: 'arc', centre: [cx, cy], r, from, to })
const rect = (w: number, h: number): Curve[] => [seg([0, 0], [w, 0]), seg([w, 0], [w, h]), seg([w, h], [0, h]), seg([0, h], [0, 0])]
const HALF = [arc(1, 0, 1, 0, 4), seg([0, 0], [2, 0])] // a roof's end: half circle on a 2-wide base

function cylinder(d: 1 | 2): PieceType {
  const outlines = { top: [arc(d / 2, d / 2, d / 2, 0, 8)], front: rect(d, 1), side: rect(d, 1) }
  return {
    name: 'cyl' + d,
    cells: p => { const out: [number, number][] = []; for (let i = 0; i < d; i++) for (let j = 0; j < d; j++) out.push([p.x + i, p.y + j]); return out },
    faces: p => roundFaces([p.x + d / 2, p.y + d / 2, p.z], [0, 0, 1], 1, [1, 0, 0], [0, 1, 0], d / 2, false, curvedKey(p)),
    outline: (_p, v) => outlines[v],
    // the flat top inside the circle from above; the curved face fills the rectangle from the front and the side
    section(p, i, v, u, w, S) {
      if (v !== 'top') return curvedKey(p)
      const X = 2 * (Math.floor(i / d) * S + u) - d * S, Y = 2 * ((i % d) * S + w) - d * S
      return X * X + Y * Y < d * d * S * S ? key('top', p.z + 1) : null
    },
    starts: (x, y) => [{ x, y, z: 0, len: d, dir: 'E' }],
  }
}
export const CYL1 = cylinder(1), CYL2 = cylinder(2)

const roofOutlines: Record<string, Record<AxisView, readonly Curve[]>> = {}
for (const L of [1, 2]) {
  roofOutlines['E' + L] = { top: rect(L, 2), front: rect(L, 1), side: HALF }
  roofOutlines['N' + L] = { top: rect(2, L), front: HALF, side: rect(L, 1) }
}
export const ROOF: PieceType = {
  name: 'roof',
  // dir 'E': len cells along x, 2 along y; 'N': 2 along x, len along y (as roundCells: x outer, y inner)
  cells(p) {
    const [w, h] = p.dir === 'E' ? [p.len, 2] : [2, p.len], out: [number, number][] = []
    for (let i = 0; i < w; i++) for (let j = 0; j < h; j++) out.push([p.x + i, p.y + j])
    return out
  },
  faces: p => p.dir === 'E'
    ? roundFaces([p.x, p.y + 1, p.z], [1, 0, 0], p.len, [0, 1, 0], [0, 0, 1], 1, true, curvedKey(p))
    : roundFaces([p.x + 1, p.y, p.z], [0, 1, 0], p.len, [1, 0, 0], [0, 0, 1], 1, true, curvedKey(p)),
  outline: (p, v) => roofOutlines[p.dir + p.len][v],
  // seen along its axis: the flat end inside the half circle; from the other two views the curved face fills the rectangle
  section(p, i, v, u, w, S) {
    const alongX = p.dir === 'E'
    if (v !== (alongX ? 'side' : 'front')) return curvedKey(p)
    const a = (alongX ? i % 2 : Math.floor(i / p.len)) * S + u - S // across the axis, from the centre
    return a * a + w * w < S * S ? (alongX ? key('side', p.x) : key('front', p.y)) : null
  },
  starts: (x, y) => (['E', 'N'] as const).flatMap(dir => ([1, 2] as const).map((len): Placed => ({ x, y, z: 0, len, dir }))),
}

/** The piece type and placement of a round piece (z left 0). */
export const roundPiece = (r: Round): { t: PieceType; p: Omit<Placed, 'z'> } => r.kind === 'cyl'
  ? { t: r.d === 1 ? CYL1 : CYL2, p: { x: r.x, y: r.y, len: r.d, dir: 'E' } }
  : { t: ROOF, p: { x: r.x, y: r.y, len: r.len, dir: r.axis === 'x' ? 'E' : 'N' } }

export const PIECES: PieceType[] = [CUBE, RAMP, CYL1, CYL2, ROOF]

/**
 * Where lattice piece (px, py) + t·(dx, dy) crosses segment (ex, ey) + s·(fx, fy) inside the piece, as 60·t, or −1.
 * Whole numbers in, whole number out: segments of the allowed slopes cross on the 1/60 grid (checked).
 */
export function segmentCrossing(px: number, py: number, dx: number, dy: number, ex: number, ey: number, fx: number, fy: number): number {
  const den = dx * fy - dy * fx
  if (!den) return -1 // parallel: a collinear segment ends on lattice points, never inside a piece
  const qx = ex - px, qy = ey - py, nt = qx * fy - qy * fx, ns = qx * dy - qy * dx
  if (den > 0 ? nt <= 0 || nt >= den || ns < 0 || ns > den : nt >= 0 || nt <= den || ns > 0 || ns < den) return -1
  if ((60 * nt) % den) throw new Error('segmentCrossing: a crossing off the 1/60 grid (a slope beyond ±⅓?)')
  return (60 * nt) / den
}
