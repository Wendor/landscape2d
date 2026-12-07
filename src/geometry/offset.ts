import { createObject } from '../domain/scene'
import type { SceneObject } from '../domain/scene'
import type { Plot, Point, Polygon, Vertex } from '../domain/shapes'
import type { Result } from '../domain/units'
import { arcPoint, bendFromSweep, counterclockwise } from './arcs'
import type { CircularArc } from './arcs'
import {
  contourIssue, cross, distance, geometryToleranceMm as tolerance, rotatePoint, shapeBounds, shapeEdges, signedArea,
} from './primitives'
import type { Edge } from './primitives'
import { circleCircleIntersections } from './topology'

interface OffsetSegment {
  start: Point
  end: Point
  originStart: Point
  originEnd: Point
  arc?: CircularArc
}

function ccwEdges(polygon: Polygon): Edge[] {
  const edges = shapeEdges(polygon)
  const sample: Point[] = []
  for (const edge of edges) {
    sample.push(edge.start)
    if (edge.arc) sample.push(arcPoint(edge.arc, 0.5))
  }
  if (sample.length >= 3 && signedArea(sample) < 0) {
    return [...edges].reverse().map((edge) => ({
      ...edge,
      start: edge.end,
      end: edge.start,
      startId: edge.endId,
      endId: edge.startId,
      arc: edge.arc && {
        ...edge.arc,
        startAngle: edge.arc.startAngle + edge.arc.sweep,
        sweep: -edge.arc.sweep,
      },
    }))
  }
  return edges
}

function lineLineIntersection(a1: Point, a2: Point, b1: Point, b2: Point): Point | undefined {
  const ax = a2.x - a1.x
  const ay = a2.y - a1.y
  const bx = b2.x - b1.x
  const by = b2.y - b1.y
  const det = ax * by - ay * bx
  const scale = Math.hypot(ax, ay) * Math.hypot(bx, by)
  if (scale === 0 || Math.abs(det) <= 1e-6 * scale) return undefined
  const dx = b1.x - a1.x
  const dy = b1.y - a1.y
  const t = (dx * by - dy * bx) / det
  return { x: a1.x + ax * t, y: a1.y + ay * t }
}

function lineCircleNearest(p1: Point, p2: Point, center: Point, radius: number, reference: Point): Point | undefined {
  const len = distance(p1, p2)
  if (len <= tolerance) return undefined
  const ux = (p2.x - p1.x) / len
  const uy = (p2.y - p1.y) / len
  const across = (center.y - p1.y) * ux - (center.x - p1.x) * uy
  if (Math.abs(across) > radius - tolerance) return undefined
  const half = Math.sqrt(Math.max(0, radius ** 2 - across ** 2))
  const along = (center.x - p1.x) * ux + (center.y - p1.y) * uy
  const c1 = { x: p1.x + (along - half) * ux, y: p1.y + (along - half) * uy }
  const c2 = { x: p1.x + (along + half) * ux, y: p1.y + (along + half) * uy }
  return distance(c1, reference) <= distance(c2, reference) ? c1 : c2
}

function nearestIntersection(prev: OffsetSegment, curr: OffsetSegment, refVertex: Point, distanceMm: number): Point[] {
  if (!prev.arc && !curr.arc) {
    const pt = lineLineIntersection(prev.start, prev.end, curr.start, curr.end)
    if (!pt) return [{ x: (prev.end.x + curr.start.x) / 2, y: (prev.end.y + curr.start.y) / 2 }]
    if (distance(pt, refVertex) > Math.abs(distanceMm) * 4 + tolerance) {
      return [prev.end, curr.start]
    }
    return [pt]
  }
  if (!prev.arc && curr.arc) {
    const pt = lineCircleNearest(prev.start, prev.end, curr.arc.center, curr.arc.radius, refVertex)
    return pt ? [pt] : [prev.end, curr.start]
  }
  if (prev.arc && !curr.arc) {
    const pt = lineCircleNearest(curr.start, curr.end, prev.arc.center, prev.arc.radius, refVertex)
    return pt ? [pt] : [prev.end, curr.start]
  }
  const hits = circleCircleIntersections(prev.arc!.center, prev.arc!.radius, curr.arc!.center, curr.arc!.radius)
  if (!hits.length) return [prev.end, curr.start]
  return [distance(hits[0], refVertex) <= distance(hits[1], refVertex) ? hits[0] : hits[1]]
}

function offsetPolygon(polygon: Polygon, distanceMm: number): Result<Polygon> {
  const edges = ccwEdges(polygon)
  if (edges.length < 3) return { ok: false, error: 'Недостаточно рёбер для отступа.' }

  const shifted: OffsetSegment[] = []
  for (const edge of edges) {
    if (edge.arc) {
      const sign = edge.arc.sweep > 0 ? 1 : -1
      const nextRadius = edge.arc.radius + sign * distanceMm
      if (!Number.isFinite(nextRadius) || nextRadius <= tolerance) {
        return { ok: false, error: 'Слишком большой отступ внутрь: контур вырождается.' }
      }
      const nextArc: CircularArc = { ...edge.arc, radius: nextRadius }
      shifted.push({
        start: arcPoint(nextArc, 0),
        end: arcPoint(nextArc, 1),
        originStart: edge.start,
        originEnd: edge.end,
        arc: nextArc,
      })
    } else {
      const len = distance(edge.start, edge.end)
      if (len <= tolerance) return { ok: false, error: 'Контур содержит слишком короткое ребро.' }
      const nx = (edge.end.y - edge.start.y) / len
      const ny = -(edge.end.x - edge.start.x) / len
      shifted.push({
        start: { x: edge.start.x + nx * distanceMm, y: edge.start.y + ny * distanceMm },
        end: { x: edge.end.x + nx * distanceMm, y: edge.end.y + ny * distanceMm },
        originStart: edge.start,
        originEnd: edge.end,
      })
    }
  }

  const corners: Array<{ points: Point[]; arcAfter?: CircularArc }> = []
  for (let i = 0; i < shifted.length; i += 1) {
    const prev = shifted[(i + shifted.length - 1) % shifted.length]
    const curr = shifted[i]
    const pts = nearestIntersection(prev, curr, curr.originStart, distanceMm)
    corners.push({ points: pts, arcAfter: curr.arc })
  }

  const vertices: Vertex[] = []
  for (let i = 0; i < corners.length; i += 1) {
    const currCorner = corners[i]
    const nextCorner = corners[(i + 1) % corners.length]
    if (currCorner.points.length === 2) {
      vertices.push({ id: crypto.randomUUID(), x: currCorner.points[0].x, y: currCorner.points[0].y })
    }
    const startPt = currCorner.points[currCorner.points.length - 1]
    const endPt = nextCorner.points[0]
    let bendMm: number | undefined
    if (currCorner.arcAfter) {
      const arc = currCorner.arcAfter
      const a0 = Math.atan2(startPt.y - arc.center.y, startPt.x - arc.center.x)
      const a1 = Math.atan2(endPt.y - arc.center.y, endPt.x - arc.center.x)
      const sweep = arc.sweep > 0 ? counterclockwise(a1 - a0) : -counterclockwise(a0 - a1)
      if (Math.abs(sweep) > 1e-6 && Math.abs(sweep) < 2 * Math.PI - 1e-6) {
        const computedBend = bendFromSweep(startPt, endPt, sweep)
        if (Math.abs(computedBend) > tolerance) bendMm = computedBend
      }
    }
    vertices.push({
      id: crypto.randomUUID(),
      x: startPt.x,
      y: startPt.y,
      ...(bendMm !== undefined ? { bendMm } : {}),
    })
  }

  const cleanVertices: Vertex[] = []
  for (let i = 0; i < vertices.length; i += 1) {
    const prev = cleanVertices[cleanVertices.length - 1]
    const curr = vertices[i]
    if (prev && distance(prev, curr) <= tolerance) {
      if (curr.bendMm && !prev.bendMm) prev.bendMm = curr.bendMm
      continue
    }
    cleanVertices.push(curr)
  }
  if (cleanVertices.length > 1 && distance(cleanVertices[0], cleanVertices[cleanVertices.length - 1]) <= tolerance) {
    cleanVertices.pop()
  }

  const result: Polygon = { id: crypto.randomUUID(), kind: 'polygon', vertices: cleanVertices }
  if (contourIssue(result)) {
    return { ok: false, error: 'Слишком большой отступ внутрь: контур вырождается.' }
  }
  const origSign = Math.sign(edges.reduce((acc, e) => acc + cross(edges[0].start, e.start, e.end), 0))
  const newEdges = shapeEdges(result)
  const newSign = Math.sign(newEdges.reduce((acc, e) => acc + cross(newEdges[0].start, e.start, e.end), 0))
  if (origSign && newSign && origSign !== newSign) {
    return { ok: false, error: 'Слишком большой отступ внутрь: контур вырождается.' }
  }
  return { ok: true, value: result }
}

export function offsetShape(shape: SceneObject, distanceMm: number): Result<SceneObject> {
  if (!Number.isFinite(distanceMm) || Math.abs(distanceMm) <= tolerance) {
    return { ok: false, error: 'Укажите ненулевое расстояние отступа.' }
  }
  if (shape.kind === 'line' || shape.plant) {
    return { ok: false, error: 'Отступ доступен только для замкнутых фигур.' }
  }
  const id = crypto.randomUUID()
  const baseMeta = {
    name: `${shape.name} (отступ)`,
    family: shape.family,
    layerId: shape.layerId,
    style: { ...shape.style },
  }

  if (shape.kind === 'circle') {
    const radiusMm = shape.radiusMm + distanceMm
    if (!Number.isFinite(radiusMm) || radiusMm <= tolerance) {
      return { ok: false, error: 'Слишком большой отступ внутрь: радиус стал неположительным.' }
    }
    return { ok: true, value: { ...baseMeta, id, kind: 'circle', center: { ...shape.center }, radiusMm } }
  }

  if (shape.kind === 'ellipse') {
    const radiusXMm = shape.radiusXMm + distanceMm
    const radiusYMm = shape.radiusYMm + distanceMm
    if (!Number.isFinite(radiusXMm) || !Number.isFinite(radiusYMm) || radiusXMm <= tolerance || radiusYMm <= tolerance) {
      return { ok: false, error: 'Слишком большой отступ внутрь: овал вырождается.' }
    }
    return {
      ok: true,
      value: { ...baseMeta, id, kind: 'ellipse', center: { ...shape.center }, radiusXMm, radiusYMm, angle: shape.angle },
    }
  }

  if (shape.kind === 'rectangle') {
    const widthMm = shape.widthMm + 2 * distanceMm
    const lengthMm = shape.lengthMm + 2 * distanceMm
    if (!Number.isFinite(widthMm) || !Number.isFinite(lengthMm) || widthMm <= tolerance || lengthMm <= tolerance) {
      return { ok: false, error: 'Слишком большой отступ внутрь: прямоугольник вырождается.' }
    }
    const shifted = rotatePoint({ x: shape.origin.x - distanceMm, y: shape.origin.y - distanceMm }, shape.origin, shape.angle)
    return {
      ok: true,
      value: { ...baseMeta, id, kind: 'rectangle', origin: shifted, widthMm, lengthMm, angle: shape.angle },
    }
  }

  const polyResult = offsetPolygon(shape, distanceMm)
  if (!polyResult.ok) return polyResult
  const holes: Point[][] = []
  for (const ring of shape.holes ?? []) {
    const hole = { id: crypto.randomUUID(), kind: 'polygon' as const, vertices: ring.map(p => ({ ...p, id: crypto.randomUUID() })) }
    const bounds = shapeBounds(hole)
    if (distanceMm > 0 && Math.min(bounds.max.x - bounds.min.x, bounds.max.y - bounds.min.y) <= 2 * distanceMm) continue
    const result = offsetPolygon(hole, -distanceMm)
    if (!result.ok) return result
    holes.push(result.value.vertices.map(({ x, y }) => ({ x, y })))
  }
  const value = { ...baseMeta, ...polyResult.value, ...(holes.length ? { holes } : {}), id }
  const issue = contourIssue(value)
  return issue ? { ok: false, error: issue.message } : { ok: true, value }
}

export function offsetPlot(plot: Plot, distanceMm: number): Result<SceneObject> {
  const source = {
    ...createObject(plot, 'surfaces'),
    name: 'Участок',
  }
  const result = offsetShape(source, distanceMm)
  if (!result.ok) return result
  return {
    ok: true,
    value: {
      ...result.value,
      name: 'Отступ участка',
      style: { ...result.value.style, fillEnabled: false, strokeType: 'dashed' },
    },
  }
}
