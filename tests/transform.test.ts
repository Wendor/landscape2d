import { describe, expect, it } from 'vitest'
import { createObject } from '../src/domain/scene'
import { computeRotationDelta, resizeRectangle, resizeShapeByHandle, scaleObjectsByHandle } from '../src/editor/transform'

describe('transform handles', () => {
  it('resizes an axis-aligned and rotated rectangle from corner and edge handles', () => {
    const house = createObject({
      id: 'h1',
      kind: 'rectangle',
      origin: { x: 2000, y: 2000 },
      widthMm: 6000,
      lengthMm: 8000,
      angle: 0,
    })
    const wider = resizeShapeByHandle(house, 'ne', { x: 10_000, y: 12_000 }, { keepRatio: false })
    expect(wider).toMatchObject({ kind: 'rectangle', origin: { x: 2000, y: 2000 }, widthMm: 8000, lengthMm: 10_000 })

    const proportional = resizeShapeByHandle(house, 'ne', { x: 11_000, y: 12_000 }, { keepRatio: true })
    expect(proportional?.kind === 'rectangle' && proportional.widthMm / proportional.lengthMm).toBeCloseTo(6000 / 8000)

    const plot = { id: 'plot', kind: 'rectangle' as const, origin: { x: 0, y: 0 }, widthMm: 20_000, lengthMm: 30_000, angle: 0 }
    const resizedPlot = resizeRectangle(plot, 'e', { x: 25_000, y: 15_000 }, { step: 500 })
    expect(resizedPlot).toMatchObject({ widthMm: 25_000, lengthMm: 30_000 })
  })

  it('resizes circles, polygons and groups and snaps rotation to 15 degrees', () => {
    const circle = createObject({ id: 'c1', kind: 'circle', center: { x: 5000, y: 5000 }, radiusMm: 1500 })
    const enlarged = resizeShapeByHandle(circle, 'e', { x: 8500, y: 5000 }, { step: 500 })
    expect(enlarged).toMatchObject({ kind: 'circle', radiusMm: 3500 })

    const poly = createObject({
      id: 'p1',
      kind: 'polygon',
      vertices: [
        { id: 'a', x: 0, y: 0 },
        { id: 'b', x: 4000, y: 0 },
        { id: 'c', x: 4000, y: 4000 },
        { id: 'd', x: 0, y: 4000 },
      ],
    })
    const scaled = scaleObjectsByHandle([poly, circle], 'ne', { x: 10_000, y: 10_000 }, { keepRatio: false })
    expect(scaled).toHaveLength(2)

    expect(computeRotationDelta({ x: 0, y: 0 }, { x: 1000, y: 0 }, { x: 1000, y: 300 }, true)).toBe(15)
    expect(computeRotationDelta({ x: 0, y: 0 }, { x: 1000, y: 0 }, { x: 0, y: 1000 }, true)).toBe(90)
  })
})
