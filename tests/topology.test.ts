import { expect, it } from 'vitest'
import { createProject } from '../src/domain/project'
import { createObject } from '../src/domain/scene'
import { buildPolygon, makeShape, shapeBounds, shapeMetrics, shapeEdges } from '../src/geometry/primitives'
import { allSharedBoundaries, splitShape, splitShapeByArc, sharedBoundaries, mergeShapes } from '../src/geometry/topology'
import { splitShapeByShape, unionShapes } from '../src/geometry/booleanOps'
import { offsetShape } from '../src/geometry/offset'
import { readProject, serializeProject } from '../src/storage/format'

function rectangle(x: number, y: number, widthMm: number, lengthMm: number) {
  return createObject({
    id: crypto.randomUUID(), kind: 'rectangle', origin: { x, y }, widthMm, lengthMm, angle: 0,
  })
}

it('splits a circle along its diameter into two real semicircles that survive reloading', () => {
  const shape = makeShape('circle', [{ x: 0, y: 0 }, { x: 2000, y: 0 }])
  if (!shape.ok || shape.value.kind !== 'circle') throw new Error('test circle')
  const result = splitShape(createObject(shape.value), { x: -3000, y: 0 }, { x: 3000, y: 0 })
  if (!result.ok) throw new Error(result.error)
  for (const half of result.value) {
    expect(shapeMetrics(half).areaM2).toBeCloseTo(2 * Math.PI)
    expect(shapeEdges(half)).toHaveLength(2)
    expect(shapeEdges(half).filter(({ arc }) => arc)).toHaveLength(1)
  }
  expect(shapeBounds(result.value[0]).max.x - shapeBounds(result.value[0]).min.x).toBeCloseTo(4000)
  const project = { ...createProject(20_000, 30_000), shapes: result.value }
  expect(readProject(serializeProject(project))).toEqual({ ok: true, value: project })
})

it('removes a whole or partial shared straight boundary without including unrelated geometry', () => {
  const a = rectangle(0, 0, 2000, 2000)
  const b = rectangle(2000, 500, 2000, 2000)
  const shared = sharedBoundaries(a, b)
  expect(shared).toHaveLength(1)
  const result = mergeShapes(a, b, shared[0])
  if (!result.ok) throw new Error(result.error)
  expect(shapeMetrics(result.value).areaM2).toBeCloseTo(8)
  expect(shapeMetrics(result.value).perimeterMm).toBeCloseTo(13_000)
  expect(sharedBoundaries(a, rectangle(2000, 2000, 2000, 2000))).toEqual([])
})

it('rejects tangency, partial cuts and four crossings without mutating the source', () => {
  const circle = createObject({ id: 'circle', kind: 'circle', center: { x: 0, y: 0 }, radiusMm: 2000 })
  const before = JSON.stringify(circle)
  expect(splitShape(circle, { x: -3000, y: 2000 }, { x: 3000, y: 2000 }).ok).toBe(false)
  expect(splitShape(circle, { x: 0, y: 0 }, { x: 3000, y: 0 }).ok).toBe(false)
  expect(JSON.stringify(circle)).toBe(before)
  const uShape = buildPolygon([[0, 0], [6, 0], [6, 6], [4, 6], [4, 2], [2, 2], [2, 6], [0, 6]]
    .map(([x, y]) => ({ x: x * 1000, y: y * 1000 })))
  if (!uShape.ok) throw new Error(uShape.error)
  expect(splitShape(createObject(uShape.value), { x: -1000, y: 4000 }, { x: 7000, y: 4000 }))
    .toMatchObject({ ok: false, error: expect.stringContaining('более двух') })
})

it('discovers all shared boundaries on writable layers while skipping plants and lines', () => {
  const a = rectangle(0, 0, 2000, 2000)
  const b = rectangle(2000, 0, 2000, 2000)
  const plant = {
    ...createObject({ id: 'tree', kind: 'circle', center: { x: 1000, y: 1000 }, radiusMm: 500 }, 'plants'),
    plant: { species: 'Дерево', symbol: 'canopy' as const },
  }
  const hiddenLayerShape = { ...rectangle(4000, 0, 2000, 2000), layerId: 'buildings' as const }
  const found = allSharedBoundaries([a, b, plant, hiddenLayerShape], new Set(['surfaces']))
  expect(found).toHaveLength(1)
  expect(found[0].firstId).toBe(a.id)
  expect(found[0].secondId).toBe(b.id)
})

it('splits circles and polygons when the cut segment starts and ends right on the boundary', () => {
  const circle = createObject({ id: 'c-edge', kind: 'circle', center: { x: 0, y: 0 }, radiusMm: 2000 })
  const circleSplit = splitShape(circle, { x: -2000, y: 0 }, { x: 2000, y: 0 })
  if (!circleSplit.ok) throw new Error(circleSplit.error)
  expect(circleSplit.value).toHaveLength(2)
  expect(shapeMetrics(circleSplit.value[0]).areaM2).toBeCloseTo(2 * Math.PI)
  expect(shapeMetrics(circleSplit.value[1]).areaM2).toBeCloseTo(2 * Math.PI)

  const rect = rectangle(0, 0, 4000, 2000)
  const rectEdgeSplit = splitShape(rect, { x: 2000, y: 0 }, { x: 2000, y: 2000 })
  if (!rectEdgeSplit.ok) throw new Error(rectEdgeSplit.error)
  expect(rectEdgeSplit.value).toHaveLength(2)
  expect(shapeMetrics(rectEdgeSplit.value[0]).areaM2).toBeCloseTo(4)
  expect(shapeMetrics(rectEdgeSplit.value[1]).areaM2).toBeCloseTo(4)
})

it('splits rectangles, circles and ellipses by an arc with matching curved edges', () => {
  const rect = rectangle(0, 0, 4000, 4000)
  const arcSplit = splitShapeByArc(rect, { x: -1000, y: 2000 }, { x: 5000, y: 2000 }, 800)
  if (!arcSplit.ok) throw new Error(arcSplit.error)
  expect(arcSplit.value).toHaveLength(2)
  const totalRectArea = shapeMetrics(arcSplit.value[0]).areaM2 + shapeMetrics(arcSplit.value[1]).areaM2
  expect(totalRectArea).toBeCloseTo(16, 2)
  const bends = arcSplit.value.flatMap((part) => part.vertices.map((v) => v.bendMm).filter((b): b is number => !!b))
  expect(bends).toHaveLength(2)
  expect(bends[0] + bends[1]).toBeCloseTo(0, 2)

  const circle = createObject({ id: 'c-arc', kind: 'circle', center: { x: 0, y: 0 }, radiusMm: 3000 })
  const circleArcSplit = splitShapeByArc(circle, { x: -4000, y: 0 }, { x: 4000, y: 0 }, 1000)
  if (!circleArcSplit.ok) throw new Error(circleArcSplit.error)
  expect(circleArcSplit.value).toHaveLength(2)
  expect(shapeMetrics(circleArcSplit.value[0]).areaM2 + shapeMetrics(circleArcSplit.value[1]).areaM2)
    .toBeCloseTo(Math.PI * 9, 2)

  const ellipse = createObject({ id: 'e-1', kind: 'ellipse', center: { x: 2000, y: 2000 }, radiusXMm: 3000, radiusYMm: 1500, angle: 0 })
  const ellipseSplit = splitShape(ellipse, { x: 2000, y: -1000 }, { x: 2000, y: 5000 })
  if (!ellipseSplit.ok) throw new Error(ellipseSplit.error)
  expect(ellipseSplit.value).toHaveLength(2)
  expect(shapeMetrics(ellipseSplit.value[0]).areaM2 + shapeMetrics(ellipseSplit.value[1]).areaM2)
    .toBeCloseTo(shapeMetrics(ellipse).areaM2, 1)
})

it('unions overlapping shapes into one contour and splits shapes by another shape', () => {
  const a = rectangle(0, 0, 4000, 4000)
  const b = rectangle(2000, 2000, 4000, 4000)
  const c = rectangle(5000, 5000, 2000, 2000)
  const merged = unionShapes([a, b, c])
  if (!merged.ok) throw new Error(merged.error)
  expect(shapeMetrics(merged.value).areaM2).toBeCloseTo(16 + 16 - 4 + 4 - 1, 2)

  const disjoint = unionShapes([a, rectangle(10_000, 0, 2000, 2000)])
  expect(disjoint.ok).toBe(false)

  const lawn = rectangle(0, 0, 6000, 4000)
  const cutter = rectangle(2000, -1000, 2000, 3000)
  const cut = splitShapeByShape(lawn, cutter)
  if (!cut.ok) throw new Error(cut.error)
  expect(cut.value).toHaveLength(2)
  expect(cut.value.reduce((sum, item) => sum + shapeMetrics(item).areaM2, 0)).toBeCloseTo(24, 2)
})

it('unions overlapping curved walkways into a single reloadable area', () => {
  const paths = Array.from({ length: 4 }, (_, index) => ({
    ...createObject({
      id: `walkway-${index}`, kind: 'line', vertices: [
        { id: `from-${index}`, x: 0, y: index * 2000, bendMm: index % 2 ? -1000 : 1000 },
        { id: `to-${index}`, x: 0, y: (index + 1) * 2000 },
      ],
    }),
    family: 'path' as const,
    pathWidthMm: 400,
  }))
  const merged = unionShapes(paths)
  if (!merged.ok) throw new Error(merged.error)

  expect(merged.value).toMatchObject({ id: paths[0].id, kind: 'polygon', style: paths[0].style })
  expect(shapeMetrics(merged.value).areaM2).toBeCloseTo(4 * Math.PI * .4 + Math.PI * .2 ** 2, 2)
  const project = { ...createProject(20_000, 30_000), shapes: [merged.value] }
  expect(readProject(serializeProject(project))).toEqual({ ok: true, value: project })
})

it('offsets rectangles, circles, ellipses and curved polygons outward and inward', () => {
  const rect = rectangle(1000, 1000, 4000, 3000)
  const outRect = offsetShape(rect, 500)
  if (!outRect.ok || outRect.value.kind !== 'rectangle') throw new Error('expected rectangle')
  expect(outRect.value.widthMm).toBeCloseTo(5000)
  expect(outRect.value.lengthMm).toBeCloseTo(4000)

  const inCircle = offsetShape(createObject({ id: 'c1', kind: 'circle', center: { x: 0, y: 0 }, radiusMm: 2000 }), -500)
  if (!inCircle.ok || inCircle.value.kind !== 'circle') throw new Error('expected circle')
  expect(inCircle.value.radiusMm).toBeCloseTo(1500)

  const badEllipse = offsetShape(
    createObject({ id: 'e2', kind: 'ellipse', center: { x: 0, y: 0 }, radiusXMm: 1000, radiusYMm: 600, angle: 0 }),
    -700,
  )
  expect(badEllipse.ok).toBe(false)

  const curvedPoly = createObject({
    id: 'p-arc',
    kind: 'polygon',
    vertices: [
      { id: 'v1', x: 0, y: 0, bendMm: -500 },
      { id: 'v2', x: 4000, y: 0 },
      { id: 'v3', x: 4000, y: 4000 },
      { id: 'v4', x: 0, y: 4000 },
    ],
  })
  const outPoly = offsetShape(curvedPoly, 500)
  if (!outPoly.ok || outPoly.value.kind !== 'polygon') throw new Error('expected polygon')
  expect(shapeEdges(outPoly.value).some((e) => !!e.arc)).toBe(true)
  expect(shapeMetrics(outPoly.value).areaM2).toBeGreaterThan(shapeMetrics(curvedPoly).areaM2)
})
