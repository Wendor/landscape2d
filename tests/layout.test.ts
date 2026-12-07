import { expect, it } from 'vitest'
import { createObject } from '../src/domain/scene'
import { alignObjects, distributeObjects, flipObjects } from '../src/editor/layout'
import { parseDirectInput } from '../src/editor/directInput'
import { plotClearances } from '../src/editor/smartSpacing'
import { chooseSnap, snapObjectDelta } from '../src/editor/snapping'
import { shapeBounds } from '../src/geometry/primitives'

function rect(id: string, x: number, y: number, w: number, l: number, angle = 0) {
  return createObject({ id, kind: 'rectangle', origin: { x, y }, widthMm: w, lengthMm: l, angle })
}

it('aligns objects in all 6 directions respecting world Y-up coordinates', () => {
  const a = rect('a', 1000, 2000, 2000, 1000)
  const b = rect('b', 5000, 6000, 4000, 3000)

  const left = alignObjects([a, b], 'left').map((s) => shapeBounds(s).min.x)
  expect(left).toEqual([1000, 1000])

  const right = alignObjects([a, b], 'right').map((s) => shapeBounds(s).max.x)
  expect(right).toEqual([9000, 9000])

  const centerX = alignObjects([a, b], 'centerX').map((s) => (shapeBounds(s).min.x + shapeBounds(s).max.x) / 2)
  expect(centerX).toEqual([5000, 5000])

  const top = alignObjects([a, b], 'top').map((s) => shapeBounds(s).max.y)
  expect(top).toEqual([9000, 9000])

  const bottom = alignObjects([a, b], 'bottom').map((s) => shapeBounds(s).min.y)
  expect(bottom).toEqual([2000, 2000])

  const centerY = alignObjects([a, b], 'centerY').map((s) => (shapeBounds(s).min.y + shapeBounds(s).max.y) / 2)
  expect(centerY).toEqual([5500, 5500])
})

it('distributes 3 or more objects horizontally and vertically with equal gaps', () => {
  const a = rect('a', 0, 0, 1000, 1000)
  const b = rect('b', 1500, 1200, 2000, 1000)
  const c = rect('c', 9000, 8000, 1000, 2000)

  const distX = distributeObjects([a, b, c], 'horizontal').map((s) => shapeBounds(s))
  expect(distX[1].min.x - distX[0].max.x).toBeCloseTo(distX[2].min.x - distX[1].max.x)

  const distY = distributeObjects([a, b, c], 'vertical').map((s) => shapeBounds(s))
  expect(distY[1].min.y - distY[0].max.y).toBeCloseTo(distY[2].min.y - distY[1].max.y)
})

it('flips rotated rectangles and inverts arc bendMm on polygons and lines', () => {
  const rotated = rect('r', 2000, 2000, 4000, 2000, 30)
  const origBounds = shapeBounds(rotated)
  const flippedH = flipObjects([rotated], 'horizontal')[0]
  const flippedV = flipObjects([rotated], 'vertical')[0]
  expect(shapeBounds(flippedH).min.x).toBeCloseTo(origBounds.min.x)
  expect(shapeBounds(flippedH).max.x).toBeCloseTo(origBounds.max.x)
  expect(shapeBounds(flippedV).min.y).toBeCloseTo(origBounds.min.y)
  expect(shapeBounds(flippedV).max.y).toBeCloseTo(origBounds.max.y)

  const arcLine = createObject({
    id: 'l',
    kind: 'line',
    vertices: [
      { id: 'v1', x: 0, y: 0, bendMm: 500 },
      { id: 'v2', x: 4000, y: 0 },
    ],
  })
  const flippedLine = flipObjects([arcLine], 'vertical')[0]
  if (flippedLine.kind !== 'line') throw new Error('expected line')
  expect(flippedLine.vertices[0].bendMm).toBe(-500)
})

it('parses direct keyboard dimension input for rectangles, circles, arcs and lines', () => {
  const rectEnd = parseDirectInput('6 x 8', 'rectangle', [{ x: 1000, y: 1000 }], { x: 5000, y: 5000 })
  expect(rectEnd).toEqual({ ok: true, value: { x: 7000, y: 9000 } })

  const sqEnd = parseDirectInput('4,5', 'rectangle', [{ x: 1000, y: 1000 }], { x: 0, y: 2000 })
  expect(sqEnd).toEqual({ ok: true, value: { x: -3500, y: 5500 } })

  const circlePt = parseDirectInput('d6', 'circle', [{ x: 2000, y: 2000 }])
  expect(circlePt).toEqual({ ok: true, value: { x: 5000, y: 2000 } })

  const linePt = parseDirectInput('5 < 90', 'line', [{ x: 1000, y: 1000 }])
  if (!linePt.ok) throw new Error(linePt.error)
  expect(linePt.value.x).toBeCloseTo(1000)
  expect(linePt.value.y).toBeCloseTo(6000)

  const arcBendPt = parseDirectInput('1,2', 'arc', [{ x: 0, y: 0 }, { x: 4000, y: 0 }])
  if (!arcBendPt.ok) throw new Error(arcBendPt.error)
  expect(arcBendPt.value.x).toBeCloseTo(2000)
  expect(arcBendPt.value.y).toBeCloseTo(1200)
})

it('computes smart spacing clearances to plot edges and snaps to user guides', () => {
  const plot = {
    id: 'p1', kind: 'rectangle' as const, origin: { x: 0, y: 0 }, widthMm: 20_000, lengthMm: 30_000, angle: 0,
  }
  const clearances = plotClearances({ min: { x: 3000, y: 5000 }, max: { x: 9000, y: 11_000 } }, plot)
  expect(clearances).toHaveLength(4)
  expect(clearances.map((c) => c.distanceMm).sort((a, b) => a - b)).toEqual([3000, 5000, 11_000, 19_000])

  const guides = [
    { id: 'gx', axis: 'x' as const, value: 4250 },
    { id: 'gy', axis: 'y' as const, value: 7750 },
  ]
  const snap = chooseSnap({ x: 4254, y: 7748 }, 1, 500, [], [], [], undefined, guides)
  expect(snap?.kind).toBe('guide')
  expect(snap?.point).toEqual({ x: 4250, y: 7750 })

  const box = rect('m', 1000, 1000, 2000, 2000)
  const deltaSnap = snapObjectDelta([box], { x: 1248, y: 0 }, 1, 500, [], [], [], guides)
  expect(deltaSnap.kind).toBe('guide')
  expect(deltaSnap.delta.x).toBeCloseTo(1250)
})
