import { describe, expect, it } from 'vitest'
import { HeightMap } from '../../src/core/shape'
import { shapeEdges } from '../../src/core/sketch'
import type { Shape } from '../../src/core/solid'
import { fairPicture, fairShape, neededCubes, rotate180 } from '../../src/core/visibility'

describe('rotate180', () => {
  it('turns the figure half a turn', () => {
    const hm = new HeightMap(3, 2, [1, 2, 3, 4, 5, 6])
    expect(rotate180(hm).h).toEqual([6, 5, 4, 3, 2, 1])
    expect(rotate180(rotate180(hm)).h).toEqual(hm.h)
  })
})

describe('neededCubes', () => {
  it('every cube of a lone column is needed: each is nearest in its row and column', () => {
    expect(neededCubes(new HeightMap(1, 1, [2]))).toHaveLength(2)
  })
  it('a cube behind another at the same height is not needed by the front view', () => {
    // 1 col, 2 rows (back, front): both height 1; the back cube is still the top of its column
    expect(neededCubes(new HeightMap(1, 2, [1, 1]))).toHaveLength(2)
  })
})

describe('fairPicture', () => {
  it('true when the hidden cube shows from the back (old RL1-007)', () => {
    expect(fairPicture(new HeightMap(3, 3, [0, 2, 1, 2, 1, 1, 1, 1, 2]))).toBe(true)
  })
  it('false when a needed cube is hidden from both sides', () => {
    expect(fairPicture(new HeightMap(3, 3, [2, 2, 2, 2, 1, 2, 2, 2, 2]))).toBe(false)
  })
  it('true for a single column', () => {
    expect(fairPicture(new HeightMap(1, 1, [3]))).toBe(true)
  })
})

describe('fairShape with round pieces', () => {
  it('true for a lone cylinder', () => {
    expect(fairShape({ hm: new HeightMap(1, 1, [0]), ramps: [], curves: [{ kind: 'cyl', x: 0, y: 0, d: 1 }] }, 3)).toBe(true)
  })
  it('false when a cylinder is hidden in a pit (behind taller columns) from the front and the back', () => {
    // walls 3 high round a 1×1 cylinder on the floor: its top (height 1) is 2 below the rim, too deep to see into
    const pit = new HeightMap(3, 3, [3, 3, 3, 3, 0, 3, 3, 3, 3])
    expect(fairShape({ hm: pit, ramps: [] }, 3)).toBe(true)
    const s: Shape = { hm: pit, ramps: [], curves: [{ kind: 'cyl', x: 1, y: 1, d: 1 }] }
    expect(shapeEdges(s).partial).toBe(false)
    expect(fairShape(s, 3)).toBe(false)
  })
})
