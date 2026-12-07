import { expect, it } from 'vitest'
import { buildPolygon, makeShape, shapeEdges, shapeMetrics } from '../src/geometry/primitives'
import { bendEdge, cornerLimit, insertVertex, rectifyObject, rectifyPolygon, removeVertex, roundCorner } from '../src/geometry/contourEditing'
import { createObject } from '../src/domain/scene'
import { arcPoint } from '../src/geometry/arcs'
import { startHistory, commit, undo } from '../src/editor/history'
import { createProject, setPlot } from '../src/domain/project'
import { readProject, serializeProject } from '../src/storage/format'

function field() {
  const shape = buildPolygon([{ x: 0, y: 0 }, { x: 4000, y: 0 }, { x: 4000, y: 4000 }, { x: 0, y: 4000 }])
  if (!shape.ok) throw new Error(shape.error)
  return shape.value
}

it('keeps chord endpoints fixed and bends to either side', () => {
  const contour = field()
  for (const height of [-500, 500, 0]) {
    const changed = bendEdge(contour, contour.vertices[0].id, height)
    if (!changed.ok) throw new Error(changed.error)
    const [edge] = shapeEdges(changed.value)
    expect(edge.start).toMatchObject({ x: 0, y: 0 })
    expect(edge.end).toMatchObject({ x: 4000, y: 0 })
    if (height) expect(arcPoint(edge.arc!, 0.5).y).toBeCloseTo(height)
    else expect(edge.arc).toBeUndefined()
  }
})

it('rounds a right angle tangentially and restores the original corner at zero', () => {
  const contour = field()
  const rounded = roundCorner(contour, contour.vertices[0].id, 1000)
  if (!rounded.ok) throw new Error(rounded.error)
  const [arc] = shapeEdges(rounded.value)
  expect(arc.start).toMatchObject({ x: 0, y: expect.closeTo(1000) })
  expect(arc.end).toMatchObject({ x: expect.closeTo(1000), y: 0 })
  expect(arc.arc?.radius).toBe(1000)
  expect(cornerLimit(rounded.value, contour.vertices[1].id)).toBeCloseTo(3000, 0)
  const restored = roundCorner(rounded.value, contour.vertices[0].id, 0)
  if (!restored.ok) throw new Error(restored.error)
  expect(restored.value).toEqual(contour)

  const project = createProject(20_000, 30_000)
  const history = startHistory(setPlot(project, rounded.value))
  const changed = commit(history, setPlot(project, restored.value))
  expect(undo(changed).present).toEqual(history.present)
})

it('rectifies nearly orthogonal polygon edges and snaps rectangle angles while keeping 45° bevels', () => {
  const skewed = buildPolygon([
    { x: 0, y: 0 },
    { x: 4000, y: 120 },
    { x: 4090, y: 3000 },
    { x: 2500, y: 4590 },
    { x: -80, y: 4600 },
  ])
  if (!skewed.ok) throw new Error(skewed.error)
  const rectified = rectifyPolygon(skewed.value, 8)
  if (!rectified.ok) throw new Error(rectified.error)
  const v = rectified.value.vertices
  expect(v[0].y).toBeCloseTo(v[1].y)
  expect(v[1].x).toBeCloseTo(v[2].x)
  expect(v[4].x).toBeCloseTo(v[0].x)
  expect(v[2].x - v[3].x).toBeGreaterThan(1000)

  const rect = createObject({
    id: 'r-skew', kind: 'rectangle', origin: { x: 0, y: 0 }, widthMm: 3000, lengthMm: 2000, angle: 4.5,
  })
  const snapped = rectifyObject(rect)
  expect(snapped.ok && snapped.value.kind === 'rectangle' ? snapped.value.angle : -1).toBe(0)
})

it('supports arcs on open lines, arc tool creation, vertex editing and serialization', () => {
  const created = makeShape('arc', [{ x: 0, y: 0 }, { x: 4000, y: 0 }, { x: 2000, y: 1000 }])
  if (!created.ok || created.value.kind !== 'line') throw new Error('expected arc line')
  const [edge] = shapeEdges(created.value)
  expect(edge.arc).toBeDefined()
  expect(arcPoint(edge.arc!, 0.5).y).toBeCloseTo(1000)
  expect(shapeMetrics(created.value).perimeterMm).toBeGreaterThan(4000)

  const lineObj = createObject(created.value)
  const project = { ...createProject(20_000, 30_000), shapes: [lineObj] }
  expect(readProject(serializeProject(project))).toEqual({ ok: true, value: project })

  const straight = bendEdge(created.value, created.value.vertices[0].id, 0)
  if (!straight.ok) throw new Error(straight.error)
  expect(shapeEdges(straight.value)[0].arc).toBeUndefined()

  const inserted = insertVertex(straight.value, straight.value.vertices[0].id)
  if (!inserted.ok) throw new Error(inserted.error)
  expect(inserted.value.vertices).toHaveLength(3)

  const removed = removeVertex(inserted.value, inserted.value.vertices[1].id)
  if (!removed.ok) throw new Error(removed.error)
  expect(removed.value.vertices).toHaveLength(2)
})
