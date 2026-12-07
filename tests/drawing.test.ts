import { describe, expect, it } from 'vitest'
import { buildPolygon, shapeMetrics, makeShape, editVertex, shapeBounds } from '../src/geometry/primitives'
import { createProject, setPlot } from '../src/domain/project'
import { readProject, serializeProject } from '../src/storage/format'
import { chooseSnap, gridStep, snapObjectDelta } from '../src/editor/snapping'
import { createObject } from '../src/domain/scene'
import { resizeObject } from '../src/catalog/catalog'
import { scaleObjectsByHandle } from '../src/editor/transform'
import { paperPath } from '../src/print/scene'

const lShape = [
  { x: 0, y: 0 }, { x: 10_000, y: 0 }, { x: 10_000, y: 4000 },
  { x: 4000, y: 4000 }, { x: 4000, y: 10_000 }, { x: 0, y: 10_000 },
]

describe('drawing geometry', () => {
  it('creates and edits an L-shaped boundary without moving the model origin', () => {
    const source = buildPolygon(lShape)
    if (!source.ok) throw new Error(source.error)
    expect(shapeMetrics(source.value)).toEqual({ areaM2: 64, perimeterMm: 40_000 })
    const changed = editVertex(source.value, source.value.vertices[2].id, { x: 10_000, y: 5000 })
    if (!changed.ok) throw new Error(changed.error)
    expect(shapeMetrics(changed.value).areaM2).toBe(67)
    expect(changed.value.vertices[2].id).toBe(source.value.vertices[2].id)
    const project = setPlot(createProject(20_000, 30_000), changed.value)
    expect(readProject(serializeProject(project))).toEqual({ ok: true, value: project })
  })

  it('rejects a bow tie, collinear points, and a retraced edge', () => {
    const [a, b, c, , , d] = lShape
    expect(buildPolygon([a, c, b, d])).toMatchObject({ ok: false })
    expect(buildPolygon([a, { x: 5000, y: 0 }, b])).toMatchObject({ ok: false })
    expect(buildPolygon([a, b, { x: 5000, y: 0 }, d])).toMatchObject({ ok: false })
  })

  it('constructs a full circle with the first point as centre', () => {
    const shape = makeShape('circle', [{ x: -250, y: 300 }, { x: 1750, y: 300 }])
    if (!shape.ok) throw new Error(shape.error)
    expect(shape.value).toMatchObject({ kind: 'circle', center: { x: -250, y: 300 }, radiusMm: 2000 })
    expect(shapeMetrics(shape.value).areaM2).toBeCloseTo(4 * Math.PI)
  })

  it('constructs, resizes, rotates and exports an ellipse', () => {
    const shape = makeShape('ellipse', [{ x: 0, y: 0 }, { x: 4000, y: 2000 }])
    if (!shape.ok || shape.value.kind !== 'ellipse') throw new Error('expected ellipse')
    expect(shape.value).toMatchObject({ center: { x: 2000, y: 1000 }, radiusXMm: 2000, radiusYMm: 1000, angle: 0 })
    expect(shapeMetrics(shape.value).areaM2).toBeCloseTo(Math.PI * 2)

    const object = createObject(shape.value)
    const resized = resizeObject(object, { widthMm: 6000, lengthMm: 2000, angle: 90 })
    if (!resized.ok || resized.value.kind !== 'ellipse') throw new Error('expected resized ellipse')
    expect(shapeBounds(resized.value)).toEqual({
      min: { x: 1000, y: -2000 },
      max: { x: 3000, y: 4000 },
    })

    const scaled = scaleObjectsByHandle([object], 'e', { x: 6000, y: 1000 })
    expect(scaled?.[0]).toMatchObject({ kind: 'ellipse', radiusXMm: 3000, radiusYMm: 1000 })

    const pdfPath = paperPath(object, (p) => p, 1)
    expect(pdfPath.nodes).toHaveLength(5)
    expect(pdfPath.closed).toBe(true)
  })
})

describe('grid and snapping', () => {
  it('prioritizes equal-distance anchors by ID, then edges and the grid', () => {
    const candidates = [
      { id: 'b', point: { x: -6, y: 5 } }, { id: 'a', point: { x: 6, y: 5 } },
    ]
    const edges = [{ id: 'line', start: { x: -10, y: 5 }, end: { x: 10, y: 5 } }]
    const pointer = { x: 0, y: 5 }
    expect(chooseSnap(pointer, 1, 100, candidates, edges)).toMatchObject({ point: { x: 6, y: 5 }, kind: 'anchor' })
    expect(chooseSnap(pointer, 2, 100, candidates, edges)).toMatchObject({ point: pointer, kind: 'edge' })
    expect(chooseSnap(pointer, 1, 100, [], [])).toMatchObject({ point: { x: 0, y: 0 }, kind: 'grid' })
    expect(gridStep(0.019)).toBe(5000)
    expect(gridStep(0.08)).toBe(1000)
  })
})

it('snaps to the curved edge itself instead of the chord', () => {
  const pointer = { x: 2000, y: 2004 }
  const arc = {
    start: { x: 0, y: 0 }, end: { x: 4000, y: 0 }, id: 'semicircle',
    arc: { center: { x: 2000, y: 0 }, radius: 2000, startAngle: Math.PI, sweep: -Math.PI },
  }
  expect(chooseSnap(pointer, 1, 150, [], [arc]))
    .toMatchObject({ kind: 'edge', point: { x: expect.closeTo(2000), y: expect.closeTo(2000) } })
})

it('always quantizes to the active step across the canvas, snaps via guides and snaps object deltas', () => {
  expect(chooseSnap({ x: 230, y: 680 }, 0.05, 500, [], []))
    .toEqual({ point: { x: 0, y: 500 }, kind: 'grid' })
  expect(chooseSnap({ x: 1002, y: 1230 }, 1, 500, [{ id: 'a1', point: { x: 1000, y: 0 } }], []))
    .toMatchObject({ kind: 'guide', point: { x: 1000, y: 1000 } })

  const moving = [createObject({
    id: 'm1', kind: 'rectangle', origin: { x: 0, y: 0 }, widthMm: 2000, lengthMm: 2000, angle: 0,
  })]
  const snap = snapObjectDelta(
    moving,
    { x: 1996, y: 500 },
    1,
    500,
    [{ id: 's1', point: { x: 4000, y: 2500 } }],
    [],
  )
  expect(snap.delta).toEqual({ x: 2000, y: 500 })
  expect(snap.kind).toBe('anchor')
})
