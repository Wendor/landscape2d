import type { DrawingTool, Line, Point, Polygon, Rectangle, Shape, Vertex } from '../domain/shapes'
import type { Result } from '../domain/units'

import { arcExtrema, arcFraction, arcFromBend, arcPoint } from './arcs'
import type { CircularArc } from './arcs'
import { sampleSpline } from './spline'
import { maximumRadius, resolveCorner } from './fillets'

export const geometryToleranceMm = 0.1

export interface Bounds {
  min: Point
  max: Point
}

export interface Edge {
  id: string
  start: Point
  end: Point
  arc?: CircularArc
  startId?: string
  endId?: string
}

export function distance(a: Point, b: Point) {
  return Math.hypot(b.x - a.x, b.y - a.y)
}

export function cross(a: Point, b: Point, c: Point) {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)
}

export function projectToEdge(point: Point, { start, end, arc }: Pick<Edge, 'start' | 'end' | 'arc'>): Point {
  if (arc) {
    const angle = Math.atan2(point.y - arc.center.y, point.x - arc.center.x)
    const fraction = arcFraction(arc, angle)
    if (fraction <= 1) return arcPoint(arc, fraction)
    return distance(point, start) <= distance(point, end) ? start : end
  }
  const x = end.x - start.x
  const y = end.y - start.y
  const lengthSquared = x * x + y * y
  if (lengthSquared === 0) return start
  const fraction = Math.max(0, Math.min(1,
    ((point.x - start.x) * x + (point.y - start.y) * y) / lengthSquared,
  ))
  return { x: start.x + x * fraction, y: start.y + y * fraction }
}

function side(a: Point, b: Point, point: Point) {
  const offset = cross(a, b, point) / distance(a, b)
  return Math.abs(offset) <= geometryToleranceMm ? 0 : Math.sign(offset)
}

function touches(point: Point, start: Point, end: Point) {
  return distance(point, projectToEdge(point, { start, end })) <= geometryToleranceMm
}

export function crossesOrTouches(a: Point, b: Point, c: Point, d: Point) {
  const ac = side(a, b, c)
  const ad = side(a, b, d)
  const ca = side(c, d, a)
  const cb = side(c, d, b)
  return (ac * ad < 0 && ca * cb < 0)
    || (ac === 0 && touches(c, a, b)) || (ad === 0 && touches(d, a, b))
    || (ca === 0 && touches(a, c, d)) || (cb === 0 && touches(b, c, d))
}

export function boundsOf(points: readonly Point[]): Bounds {
  const min = { x: Infinity, y: Infinity }
  const max = { x: -Infinity, y: -Infinity }
  for (const point of points) {
    min.x = Math.min(min.x, point.x)
    min.y = Math.min(min.y, point.y)
    max.x = Math.max(max.x, point.x)
    max.y = Math.max(max.y, point.y)
  }
  return { min, max }
}

export function rotatePoint(point: Point, centre: Point, degrees: number): Point {
  const angle = degrees / 180 * Math.PI
  const x = point.x - centre.x
  const y = point.y - centre.y
  return {
    x: centre.x + x * Math.cos(angle) - y * Math.sin(angle),
    y: centre.y + x * Math.sin(angle) + y * Math.cos(angle),
  }
}

export function rectangleVertices(shape: Rectangle): Vertex[] {
  const { origin, widthMm, lengthMm, angle } = shape
  return [
    origin,
    { x: origin.x + widthMm, y: origin.y },
    { x: origin.x + widthMm, y: origin.y + lengthMm },
    { x: origin.x, y: origin.y + lengthMm },
  ].map((point, index) => ({ id: `${shape.id}:v${index}`, ...rotatePoint(point, origin, angle) }))
}

export function shapeVertices(shape: Shape): Vertex[] {
  if (shape.kind === 'rectangle') return rectangleVertices(shape)
  if (shape.kind === 'circle' || shape.kind === 'ellipse') return [{ ...shape.center, id: `${shape.id}:center` }]
  return shape.vertices
}

export function shapeEdges(shape: Shape): Edge[] {
  if (shape.kind === 'circle' || shape.kind === 'ellipse') return []
  const vertices: Vertex[] = (shape.kind === 'polygon' || shape.kind === 'line') && shape.smooth
    ? sampleSpline(shape.vertices, shape.kind === 'polygon').map((p, i) => ({ ...p, id: `${shape.id}:spline:${i}` }))
    : shapeVertices(shape)
  const count = shape.kind === 'line' ? vertices.length - 1 : vertices.length
  const corners = vertices.map((_, index) => resolveCorner(vertices, index))
  return vertices.slice(0, count).flatMap((start, index): Edge[] => {
    const next = (index + 1) % vertices.length
    const end = vertices[next]
    const from = corners[index]
    const to = corners[next]
    const fromId = from.arc ? `${start.id}:out` : start.id
    const toId = to.arc ? `${end.id}:in` : end.id
    const arc = start.bendMm ? arcFromBend(from.after, to.before, start.bendMm) : undefined
    const line: Edge = {
      start: from.after, end: to.before, startId: fromId, endId: toId,
      id: `${shape.id}:${fromId}:${toId}`, ...(arc ? { arc } : {}),
    }
    return from.arc ? [{
      id: `${shape.id}:${start.id}:fillet`, start: from.before, end: from.after,
      startId: `${start.id}:in`, endId: fromId, arc: from.arc,
    }, line] : [line]
  })
}

export function shapeBounds(shape: Shape): Bounds {
  if (shape.kind === 'ellipse') {
    const rad = shape.angle * Math.PI / 180
    const cos = Math.cos(rad)
    const sin = Math.sin(rad)
    const hx = Math.hypot(shape.radiusXMm * cos, shape.radiusYMm * sin)
    const hy = Math.hypot(shape.radiusXMm * sin, shape.radiusYMm * cos)
    return {
      min: { x: shape.center.x - hx, y: shape.center.y - hy },
      max: { x: shape.center.x + hx, y: shape.center.y + hy },
    }
  }
  if (shape.kind !== 'circle') return boundsOf([
    ...shapeEdges(shape).flatMap(({ start, end, arc }) => [start, end, ...(arc ? arcExtrema(arc) : [])]),
  ])
  const { center, radiusMm } = shape
  return {
    min: { x: center.x - radiusMm, y: center.y - radiusMm },
    max: { x: center.x + radiusMm, y: center.y + radiusMm },
  }
}

export function signedArea(points: readonly Point[]) {
  const origin = points[0]
  return points.slice(1, -1).reduce((area, point, index) =>
    area + cross(origin, point, points[index + 2]) / 2, 0)
}

export function shapeMetrics(shape: Shape) {
  if (shape.kind === 'rectangle') return {
    areaM2: shape.widthMm * shape.lengthMm / 1_000_000,
    perimeterMm: 2 * (shape.widthMm + shape.lengthMm),
  }
  if (shape.kind === 'circle') return {
    areaM2: Math.PI * shape.radiusMm ** 2 / 1_000_000,
    perimeterMm: 2 * Math.PI * shape.radiusMm,
  }
  if (shape.kind === 'ellipse') {
    const { radiusXMm: rx, radiusYMm: ry } = shape
    return {
      areaM2: Math.PI * rx * ry / 1_000_000,
      perimeterMm: Math.PI * (3 * (rx + ry) - Math.sqrt((3 * rx + ry) * (rx + 3 * ry))),
    }
  }
  const edges = shapeEdges(shape)
  const anchor = edges[0]?.start
  const area = anchor ? edges.reduce((sum, { arc, start, end }) =>
    sum + cross(anchor, start, end) / 2 + (arc ? arc.radius ** 2 / 2 * (arc.sweep - Math.sin(arc.sweep)) : 0), 0) : 0
  return {
    areaM2: shape.kind === 'line' ? 0 : (Math.abs(area) - (shape.holes ?? []).reduce((sum, ring) => sum + Math.abs(signedArea(ring)), 0)) / 1_000_000,
    perimeterMm: edges.reduce((sum, { start, end, arc }) =>
      sum + (arc ? arc.radius * Math.abs(arc.sweep) : distance(start, end)), 0)
      + (shape.kind === 'polygon' ? (shape.holes ?? []).reduce((sum, ring) => sum + ring.reduce((n, p, i) => n + distance(p, ring[(i + 1) % ring.length]), 0), 0) : 0),
  }
}

export function polygonIssue(points: readonly Point[]): { message: string; edges: number[] } | undefined {
  if (points.length < 3) return { message: 'Укажите не менее трёх вершин.', edges: [] }
  const count = points.length
  for (const [index, a] of points.entries()) {
    const b = points[(index + 1) % count]
    if (!Number.isFinite(a.x) || !Number.isFinite(a.y) || !Number.isFinite(distance(a, b))
      || distance(a, b) <= geometryToleranceMm) {
      return { message: 'Вершины должны быть разными и иметь конечные координаты.', edges: [index] }
    }
    const c = points[(index + 2) % count]
    if (touches(c, a, b) || touches(a, b, c)) {
      return { message: 'Смежные стороны накладываются друг на друга.', edges: [index, (index + 1) % count] }
    }
    for (let other = index + 2; other < count; other += 1) {
      if (index === 0 && other === count - 1) continue
      if (crossesOrTouches(a, b, points[other], points[(other + 1) % count])) {
        return { message: 'Стороны контура пересекаются. Исправьте выделенные вершины.', edges: [index, other] }
      }
    }
  }
  const area = Math.abs(signedArea(points))
  if (!Number.isFinite(area) || area <= geometryToleranceMm ** 2) {
    return { message: 'Вершины должны образовывать контур с ненулевой площадью.', edges: [] }
  }
}

export function pointInRing(point: Point, ring: readonly Point[]): boolean {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i], b = ring[j]
    if ((a.y > point.y) !== (b.y > point.y) && point.x < (b.x - a.x) * (point.y - a.y) / (b.y - a.y) + a.x) inside = !inside
  }
  return inside
}

export function contourIssue(polygon: Polygon): { message: string; edges: number[] } | undefined {
  if (polygon.holes?.length) {
    const outer = { ...polygon, holes: undefined }
    const issue = contourIssue(outer)
    if (issue) return issue
    const edges = shapeEdges(outer)
    const boundary = edges.flatMap(e => e.arc ? Array.from({ length: 64 }, (_, i) => arcPoint(e.arc!, i / 64)) : [e.start])
    const rings = [boundary, ...polygon.holes]
    for (let h = 1; h < rings.length; h++) {
      const ring = rings[h]
      if (polygonIssue(ring) || !ring.every(p => pointInRing(p, boundary))) return { message: 'Отверстие должно лежать строго внутри контура.', edges: [] }
      for (let k = 0; k < h; k++) {
        const other = rings[k]
        if (ring.some((a, i) => other.some((b, j) => crossesOrTouches(a, ring[(i + 1) % ring.length], b, other[(j + 1) % other.length])))
          || k > 0 && (pointInRing(ring[0], other) || pointInRing(other[0], ring))) return { message: 'Отверстия не должны касаться границ или пересекаться.', edges: [] }
      }
    }
  }
  if (polygon.smooth) return polygonIssue(sampleSpline(polygon.vertices, true))
  if (!polygon.vertices.some(({ bendMm, roundMm }) => bendMm || roundMm)) return polygonIssue(polygon.vertices)
  if (polygon.vertices.some(({ roundMm }, index) => roundMm && roundMm > maximumRadius(polygon.vertices, index) + 1e-8)) {
    return { message: 'Скругления выходят за границы соседних рёбер.', edges: [] }
  }
  const edges = shapeEdges(polygon)
  if (edges.length < 2) return { message: 'У контура должно быть не менее двух рёбер.', edges: [] }
  if (edges.some(({ arc }) => arc && !Number.isFinite(arc.radius ** 2))) {
    return { message: 'Радиус дуги слишком велик.', edges: [] }
  }
  const expanded = edges.flatMap(({ arc, start }) => {
    if (!arc || !Number.isFinite(arc.radius)) return [start]
    const count = Math.max(2, Math.min(Math.ceil(Math.abs(arc.sweep) / (Math.PI / 16)), Math.floor(Math.abs(arc.sweep) * arc.radius / .5)))
    return Array.from({ length: count }, (_, index) => arcPoint(arc, index / count))
  })
  const issue = polygonIssue(expanded)
  return issue && { message: issue.message, edges: [] }
}

export function buildPolygon(points: readonly Point[]): Result<Polygon> {
  const issue = polygonIssue(points)
  if (issue) return { ok: false, error: issue.message }
  return { ok: true, value: {
    id: crypto.randomUUID(), kind: 'polygon',
    vertices: points.map((point) => ({ id: crypto.randomUUID(), x: point.x, y: point.y })),
  } }
}

export function lineIssue(line: Line): string | undefined {
  if (line.vertices.length < 2) return 'У линии должно быть не менее двух вершин.'
  for (let i = 0; i < line.vertices.length - 1; i += 1) {
    const start = line.vertices[i]
    const end = line.vertices[i + 1]
    const len = distance(start, end)
    if (!Number.isFinite(len) || len <= geometryToleranceMm) {
      return 'Соседние вершины должны находиться на расстоянии друг от друга.'
    }
    if (start.bendMm) {
      const arc = arcFromBend(start, end, start.bendMm)
      if (!arc || !Number.isFinite(arc.radius ** 2)) {
        return 'Радиус дуги слишком велик.'
      }
    }
  }
  return undefined
}

export function editVertex(polygon: Polygon, vertexId: string, position: Point): Result<Polygon> {
  const vertices = polygon.vertices.map((vertex) => vertex.id === vertexId
    ? { ...vertex, x: position.x, y: position.y }
    : vertex)
  const value = { ...polygon, vertices }
  const issue = contourIssue(value)
  return issue ? { ok: false, error: issue.message } : { ok: true, value }
}

export function editLineVertex(line: Line, vertexId: string, position: Point): Result<Line> {
  const vertices = line.vertices.map((vertex) => vertex.id === vertexId
    ? { ...vertex, x: position.x, y: position.y }
    : vertex)
  const value = { ...line, vertices }
  const issue = lineIssue(value)
  return issue ? { ok: false, error: issue } : { ok: true, value }
}

export function makeShape(tool: DrawingTool, points: readonly Point[]): Result<Shape> {
  if (tool === 'polygon' || tool === 'triangle') return buildPolygon(points)
  if (tool === 'arc') {
    const [start, end, mid] = points
    if (!start || !end || !mid || ![start.x, start.y, end.x, end.y, mid.x, mid.y].every(Number.isFinite)) {
      return { ok: false, error: 'Укажите начало, конец и точку прогиба дуги.' }
    }
    const chord = distance(start, end)
    if (!Number.isFinite(chord) || chord <= geometryToleranceMm) {
      return { ok: false, error: 'Выберите две разные точки для концов дуги.' }
    }
    const rawBend = cross(start, end, mid) / chord
    const id = crypto.randomUUID()
    if (Math.abs(rawBend) <= geometryToleranceMm) {
      return {
        ok: true,
        value: {
          id,
          kind: 'line',
          vertices: [
            { id: crypto.randomUUID(), x: start.x, y: start.y },
            { id: crypto.randomUUID(), x: end.x, y: end.y },
          ],
        },
      }
    }
    const arc = arcFromBend(start, end, rawBend)
    if (!arc || !Number.isFinite(arc.radius ** 2)) {
      return { ok: false, error: 'Радиус дуги слишком велик.' }
    }
    return {
      ok: true,
      value: {
        id,
        kind: 'line',
        vertices: [
          { id: crypto.randomUUID(), x: start.x, y: start.y, bendMm: rawBend },
          { id: crypto.randomUUID(), x: end.x, y: end.y },
        ],
      },
    }
  }
  const [start, end] = points
  if (!start || !end || ![start.x, start.y, end.x, end.y].every(Number.isFinite)) {
    return { ok: false, error: 'Укажите две точки с конечными координатами.' }
  }
  const length = distance(start, end)
  if (!Number.isFinite(length) || length <= geometryToleranceMm) {
    return { ok: false, error: 'Выберите две разные точки.' }
  }
  const id = crypto.randomUUID()
  if (tool === 'circle') return { ok: true, value: { id, kind: 'circle', center: start, radiusMm: length } }
  if (tool === 'ellipse') {
    const { min, max } = boundsOf([start, end])
    const radiusXMm = (max.x - min.x) / 2
    const radiusYMm = (max.y - min.y) / 2
    if (radiusXMm <= geometryToleranceMm || radiusYMm <= geometryToleranceMm) {
      return { ok: false, error: 'Ширина и длина овала должны быть больше нуля.' }
    }
    return {
      ok: true,
      value: {
        id, kind: 'ellipse',
        center: { x: (min.x + max.x) / 2, y: (min.y + max.y) / 2 },
        radiusXMm, radiusYMm, angle: 0,
      },
    }
  }
  if (tool === 'line' || tool === 'path') return { ok: true, value: {
    id, kind: 'line', vertices: points.map((point) => ({ id: crypto.randomUUID(), ...point })),
  } }
  const { min, max } = boundsOf([start, end])
  const widthMm = max.x - min.x
  const lengthMm = max.y - min.y
  if (widthMm <= geometryToleranceMm || lengthMm <= geometryToleranceMm) {
    return { ok: false, error: 'Ширина и длина прямоугольника должны быть больше нуля.' }
  }
  return { ok: true, value: { id, kind: 'rectangle', origin: min, widthMm, lengthMm, angle: 0 } }
}
