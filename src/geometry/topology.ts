import { subtractContourHoles } from './holes'
import type { LayerId, SceneObject } from '../domain/scene'
import type { Ellipse, Point, Polygon } from '../domain/shapes'
import type { Result } from '../domain/units'
import { arcFraction, arcFromBend, arcPoint, bendFromSweep, counterclockwise } from './arcs'
import { contourIssue, cross, distance, geometryToleranceMm as tolerance, rotatePoint, shapeBounds, shapeEdges } from './primitives'
import type { Edge } from './primitives'

type Contour = SceneObject & Polygon
interface CutHit {
  index: number
  fraction: number
  point: Point
}

export interface SharedBoundary {
  first: string
  second: string
  start: Point
  end: Point
}

export interface SharedSeamEntry {
  firstId: string
  secondId: string
  boundary: SharedBoundary
}

function failure<T>(error: string): Result<T> {
  return { ok: false, error }
}

function edgePoint(edge: Edge, fraction: number): Point {
  if (fraction <= 0) return edge.start
  if (fraction >= 1) return edge.end
  if (edge.arc) return arcPoint(edge.arc, fraction)
  return {
    x: edge.start.x + (edge.end.x - edge.start.x) * fraction,
    y: edge.start.y + (edge.end.y - edge.start.y) * fraction,
  }
}

function edgePart(edge: Edge, from: number, to: number): Edge | undefined {
  const start = edgePoint(edge, from)
  const end = edgePoint(edge, to)
  if (to <= from || distance(start, end) <= tolerance) return
  const arc = edge.arc && {
    ...edge.arc,
    startAngle: edge.arc.startAngle + edge.arc.sweep * from,
    sweep: edge.arc.sweep * (to - from),
  }
  return {
    id: edge.id, start, end, arc,
    startId: from === 0 ? edge.startId : undefined,
    endId: to === 1 ? edge.endId : undefined,
  }
}

function trace(edges: readonly Edge[], from: CutHit, to: CutHit): Edge[] {
  const result: Edge[] = []
  for (let step = 0; step <= edges.length; step += 1) {
    const index = (from.index + step) % edges.length
    const start = step === 0 ? from.fraction : 0
    const reached = index === to.index && (step > 0 || to.fraction > start)
    const part = edgePart(edges[index], start, reached ? to.fraction : 1)
    if (part) result.push(part)
    if (reached) break
  }
  return result
}

function fromEdges(shape: SceneObject, id: string, edges: readonly Edge[], used: Set<string>): Result<Contour> {
  if (edges.length < 2) return failure('Получившийся контур не замкнут.')
  const vertices = edges.map(({ start, end, arc, startId }, index) => {
    const previous = edges[(index + edges.length - 1) % edges.length]
    const existing = startId ?? previous.endId
    const id = existing && !used.has(existing) ? existing : crypto.randomUUID()
    used.add(id)
    const bendMm = arc ? bendFromSweep(start, end, arc.sweep) : 0
    return { x: start.x, y: start.y, id, ...(bendMm ? { bendMm } : {}) }
  })
  const { name, family, layerId, style } = shape
  const contour: Contour = { id, kind: 'polygon', name, family, layerId, style: { ...style }, vertices }
  const adjacent = edges.every((edge, index) => distance(edge.end, edges[(index + 1) % edges.length].start) <= tolerance)
  const issue = adjacent ? contourIssue(contour) : { message: 'Получившийся контур не замкнут.' }
  return issue ? failure(issue.message) : { ok: true, value: contour }
}

function cutLine(from: Point, to: Point) {
  const length = distance(from, to)
  const ux = (to.x - from.x) / length
  const uy = (to.y - from.y) / length
  return {
    length,
    across: (point: Point) => (point.y - from.y) * ux - (point.x - from.x) * uy,
    along: (point: Point) => (point.x - from.x) * ux + (point.y - from.y) * uy,
    point: (along: number) => ({ x: from.x + along * ux, y: from.y + along * uy }),
  }
}

function circleIntersections(guide: ReturnType<typeof cutLine>, center: Point, radius: number) {
  const across = Math.abs(guide.across(center))
  if (radius - across <= tolerance) return []
  const half = Math.sqrt((radius - across) * (radius + across))
  const projection = guide.along(center)
  return [projection - half, projection + half]
    .filter((along) => along >= -tolerance && along <= guide.length + tolerance)
    .map(guide.point)
}

export function circleCircleIntersections(c1: Point, r1: number, c2: Point, r2: number): Point[] {
  const d = distance(c1, c2)
  if (!Number.isFinite(d) || d <= tolerance || d >= r1 + r2 - tolerance || d <= Math.abs(r1 - r2) + tolerance) {
    return []
  }
  const a = (r1 ** 2 - r2 ** 2 + d ** 2) / (2 * d)
  const h = Math.sqrt(Math.max(0, r1 ** 2 - a ** 2))
  const ux = (c2.x - c1.x) / d
  const uy = (c2.y - c1.y) / d
  const px = c1.x + a * ux
  const py = c1.y + a * uy
  return [
    { x: px + h * uy, y: py - h * ux },
    { x: px - h * uy, y: py + h * ux },
  ]
}

export function ellipseToPolygon(shape: SceneObject & Ellipse, segments = 64): Contour {
  const vertices = Array.from({ length: segments }, (_, index) => {
    const theta = (2 * Math.PI * index) / segments
    const local = {
      x: shape.center.x + shape.radiusXMm * Math.cos(theta),
      y: shape.center.y + shape.radiusYMm * Math.sin(theta),
    }
    const point = shape.angle ? rotatePoint(local, shape.center, shape.angle) : local
    return { id: crypto.randomUUID(), x: point.x, y: point.y }
  })
  return {
    id: shape.id,
    kind: 'polygon',
    name: shape.name,
    family: shape.family,
    layerId: shape.layerId,
    style: { ...shape.style },
    vertices,
  }
}

function splitCircle(shape: SceneObject & { kind: 'circle' }, guide: ReturnType<typeof cutLine>): Result<Contour[]> {
  const hits = circleIntersections(guide, shape.center, shape.radiusMm)
  if (hits.length !== 2) return failure('Отрезок должен дважды пересечь окружность. Касание не разрезает фигуру.')
  const [a, b] = hits
  const angle = (point: Point) => Math.atan2(point.y - shape.center.y, point.x - shape.center.x)
  const startAngle = angle(a)
  const endAngle = angle(b)
  const sweep = counterclockwise(endAngle - startAngle)
  const arc = { center: shape.center, radius: shape.radiusMm, startAngle, sweep }
  const used = new Set<string>()
  const first = fromEdges(shape, shape.id, [
    { id: 'arc', start: a, end: b, arc }, { id: 'cut', start: b, end: a },
  ], used)
  const second = fromEdges(shape, crypto.randomUUID(), [
    { id: 'arc', start: b, end: a, arc: { ...arc, startAngle: endAngle, sweep: counterclockwise(-sweep) } },
    { id: 'cut', start: a, end: b },
  ], used)
  if (!first.ok) return first
  if (!second.ok) return second
  return { ok: true, value: [first.value, second.value] }
}

export function splitShape(shape: SceneObject, start: Point, end: Point): Result<Contour[]> {
  if (shape.kind === 'polygon' && shape.holes?.length) {
    const result = splitShape({ ...shape, holes: undefined }, start, end)
    return result.ok ? subtractContourHoles(result.value, shape.holes) : result
  }
  const guide = cutLine(start, end)
  if (!Number.isFinite(guide.length) || guide.length <= tolerance) return failure('Проведите отрезок через фигуру.')
  if (shape.plant) return failure('Этот условный знак нельзя разделить.')
  if (shape.kind === 'circle') return splitCircle(shape, guide)
  if (shape.kind === 'ellipse') return splitShape(ellipseToPolygon(shape), start, end)
  if (shape.kind === 'line') return failure('Разрез доступен для замкнутых фигур.')

  const edges = shapeEdges(shape)
  const hits: CutHit[] = []
  for (const [index, edge] of edges.entries()) {
    const a = guide.across(edge.start)
    const b = guide.across(edge.end)
    const arc = edge.arc
    if (!arc && Math.abs(a) <= tolerance && Math.abs(b) <= tolerance) {
      const along = [guide.along(edge.start), guide.along(edge.end)]
      if (Math.max(...along) > tolerance && Math.min(...along) < guide.length - tolerance) {
        return failure('Линия разреза совпадает с ребром.')
      }
      continue
    }
    const fractions = arc
      ? circleIntersections(guide, arc.center, arc.radius).map((point) =>
        arcFraction(arc, Math.atan2(point.y - arc.center.y, point.x - arc.center.x)))
      : [a / (a - b)]
    for (const fraction of fractions) {
      if (!(fraction >= -1e-8 && fraction < 1 - 1e-8)) continue
      const t = Math.max(0, fraction)
      const point = edgePoint(edge, t)
      const along = guide.along(point)
      if (along < -tolerance || along > guide.length + tolerance) continue
      if (t <= 1e-8) {
        const previous = edges[(index + edges.length - 1) % edges.length]
        const before = guide.across(edgePoint(previous, 0.99))
        const after = guide.across(edgePoint(edge, 0.01))
        if (before * after >= 0) continue
      }
      hits.push({ index, fraction: t, point })
    }
  }
  if (hits.length !== 2) return failure(hits.length > 2
    ? 'Отрезок пересекает контур более двух раз. Проведите один поперечный разрез.'
    : 'Отрезок должен дважды пересечь контур. Касание и незавершённый разрез не меняют фигуру.')
  const [a, b] = hits.sort((one, two) => one.index - two.index || one.fraction - two.fraction)
  const used = new Set<string>()
  const first = fromEdges(shape, shape.id, [...trace(edges, a, b), { id: 'cut', start: b.point, end: a.point }], used)
  const second = fromEdges(shape, crypto.randomUUID(), [...trace(edges, b, a), { id: 'cut', start: a.point, end: b.point }], used)
  if (!first.ok) return first
  if (!second.ok) return second
  return { ok: true, value: [first.value, second.value] }
}

export function splitShapeByArc(shape: SceneObject, start: Point, end: Point, bendMm: number): Result<Contour[]> {
  if (shape.kind === 'polygon' && shape.holes?.length) {
    const result = splitShapeByArc({ ...shape, holes: undefined }, start, end, bendMm)
    return result.ok ? subtractContourHoles(result.value, shape.holes) : result
  }
  if (!Number.isFinite(bendMm)) return failure('Некорректный прогиб дуги разреза.')
  if (Math.abs(bendMm) <= tolerance) return splitShape(shape, start, end)
  if (shape.plant) return failure('Этот условный знак нельзя разделить.')
  if (shape.kind === 'line') return failure('Разрез доступен для замкнутых фигур.')
  const chord = distance(start, end)
  if (!Number.isFinite(chord) || chord <= tolerance) return failure('Укажите концы дуги разреза.')
  const cutArc = arcFromBend(start, end, bendMm)
  if (!cutArc || !Number.isFinite(cutArc.radius ** 2)) return failure('Радиус дуги разреза слишком велик.')

  const onCutArc = (point: Point): number | undefined => {
    const f = arcFraction(cutArc, Math.atan2(point.y - cutArc.center.y, point.x - cutArc.center.x))
    return f >= -1e-6 && f <= 1 + 1e-6 ? Math.max(0, Math.min(1, f)) : undefined
  }

  if (shape.kind === 'circle') {
    const rawHits = circleCircleIntersections(shape.center, shape.radiusMm, cutArc.center, cutArc.radius)
      .map((point) => ({ point, f: onCutArc(point) }))
      .filter((item): item is { point: Point; f: number } => item.f !== undefined)
      .sort((one, two) => one.f - two.f)
    if (rawHits.length !== 2) return failure('Дуга должна дважды пересечь окружность. Касание не разрезает фигуру.')
    const [a, b] = rawHits
    const angle = (point: Point) => Math.atan2(point.y - shape.center.y, point.x - shape.center.x)
    const startAngle = angle(a.point)
    const endAngle = angle(b.point)
    const sweep = counterclockwise(endAngle - startAngle)
    const arc = { center: shape.center, radius: shape.radiusMm, startAngle, sweep }
    const cutAB = {
      ...cutArc,
      startAngle: cutArc.startAngle + cutArc.sweep * a.f,
      sweep: cutArc.sweep * (b.f - a.f),
    }
    const cutBA = {
      ...cutArc,
      startAngle: cutArc.startAngle + cutArc.sweep * b.f,
      sweep: cutArc.sweep * (a.f - b.f),
    }
    const used = new Set<string>()
    const first = fromEdges(shape, shape.id, [
      { id: 'arc', start: a.point, end: b.point, arc },
      { id: 'cut', start: b.point, end: a.point, arc: cutBA },
    ], used)
    const second = fromEdges(shape, crypto.randomUUID(), [
      { id: 'arc', start: b.point, end: a.point, arc: { ...arc, startAngle: endAngle, sweep: counterclockwise(-sweep) } },
      { id: 'cut', start: a.point, end: b.point, arc: cutAB },
    ], used)
    if (!first.ok) return first
    if (!second.ok) return second
    return { ok: true, value: [first.value, second.value] }
  }

  const targetShape = shape.kind === 'ellipse' ? ellipseToPolygon(shape) : shape
  const edges = shapeEdges(targetShape)
  const hits: Array<CutHit & { arcFraction: number }> = []
  for (const [index, edge] of edges.entries()) {
    const candidates: Array<{ fraction: number; point: Point; cutFrac: number }> = []
    if (edge.arc) {
      for (const point of circleCircleIntersections(edge.arc.center, edge.arc.radius, cutArc.center, cutArc.radius)) {
        const cutFrac = onCutArc(point)
        if (cutFrac === undefined) continue
        const fraction = arcFraction(edge.arc, Math.atan2(point.y - edge.arc.center.y, point.x - edge.arc.center.x))
        if (fraction >= -1e-6 && fraction < 1 - 1e-6) {
          candidates.push({ fraction: Math.max(0, fraction), point, cutFrac })
        }
      }
    } else {
      const line = cutLine(edge.start, edge.end)
      for (const point of circleIntersections(line, cutArc.center, cutArc.radius)) {
        const cutFrac = onCutArc(point)
        if (cutFrac === undefined) continue
        const fraction = line.along(point) / line.length
        if (fraction >= -1e-6 && fraction < 1 - 1e-6) {
          candidates.push({ fraction: Math.max(0, fraction), point, cutFrac })
        }
      }
    }
    for (const candidate of candidates) {
      if (candidate.fraction <= 1e-6) {
        const previous = edges[(index + edges.length - 1) % edges.length]
        const before = distance(edgePoint(previous, 0.99), cutArc.center) - cutArc.radius
        const after = distance(edgePoint(edge, 0.01), cutArc.center) - cutArc.radius
        if (before * after >= 0) continue
      }
      if (hits.some((existing) => distance(existing.point, candidate.point) <= tolerance)) continue
      hits.push({ index, fraction: candidate.fraction, point: candidate.point, arcFraction: candidate.cutFrac })
    }
  }

  if (hits.length !== 2) {
    return failure(hits.length > 2
      ? 'Дуга пересекает контур более двух раз. Проведите один поперечный разрез.'
      : 'Дуга должна дважды пересечь контур. Касание и незавершённый разрез не меняют фигуру.')
  }
  const [a, b] = hits.sort((one, two) => one.index - two.index || one.fraction - two.fraction)
  const cutAB = {
    ...cutArc,
    startAngle: cutArc.startAngle + cutArc.sweep * a.arcFraction,
    sweep: cutArc.sweep * (b.arcFraction - a.arcFraction),
  }
  const cutBA = {
    ...cutArc,
    startAngle: cutArc.startAngle + cutArc.sweep * b.arcFraction,
    sweep: cutArc.sweep * (a.arcFraction - b.arcFraction),
  }
  const used = new Set<string>()
  const first = fromEdges(shape, shape.id, [
    ...trace(edges, a, b),
    { id: 'cut', start: b.point, end: a.point, arc: cutBA },
  ], used)
  const second = fromEdges(shape, crypto.randomUUID(), [
    ...trace(edges, b, a),
    { id: 'cut', start: a.point, end: b.point, arc: cutAB },
  ], used)
  if (!first.ok) return first
  if (!second.ok) return second
  return { ok: true, value: [first.value, second.value] }
}

export function sharedBoundaries(first: SceneObject, second: SceneObject): SharedBoundary[] {
  if (first.kind === 'line' || second.kind === 'line' || first.layerId !== second.layerId) return []
  const shared: SharedBoundary[] = []
  for (const a of shapeEdges(first)) {
    if (a.arc) continue
    const line = cutLine(a.start, a.end)
    for (const b of shapeEdges(second)) {
      if (b.arc || Math.abs(line.across(b.start)) > tolerance || Math.abs(line.across(b.end)) > tolerance) continue
      const start = Math.max(0, Math.min(line.along(b.start), line.along(b.end)))
      const end = Math.min(line.length, Math.max(line.along(b.start), line.along(b.end)))
      if (end - start > tolerance) shared.push({
        first: a.id, second: b.id, start: line.point(start), end: line.point(end),
      })
    }
  }
  return shared
}

function wound(edges: Edge[]) {
  const origin = edges[0].start
  return Math.sign(edges.reduce((area, { start, end, arc }) =>
    area + cross(origin, start, end) + (arc ? arc.radius ** 2 * (arc.sweep - Math.sin(arc.sweep)) : 0), 0))
}

function hitAt(edges: readonly Edge[], id: string, point: Point): CutHit {
  const index = edges.findIndex((edge) => edge.id === id)
  const line = cutLine(edges[index].start, edges[index].end)
  return { index, point, fraction: Math.min(1, Math.max(0, line.along(point) / line.length)) }
}

export function mergeShapes(
  first: SceneObject,
  second: SceneObject,
  requested: SharedBoundary,
  appearance: 'first' | 'second' = 'first',
): Result<Contour> {
  const shared = sharedBoundaries(first, second).find(({ first, second }) =>
    first === requested.first && second === requested.second)
  if (!shared) return failure('У фигур нет совпадающего прямого ребра.')
  const a = shapeEdges(first)
  let b = shapeEdges(second)
  if (wound(a) !== wound(b)) {
    b = [...b].reverse().map((edge) => ({
      ...edge, start: edge.end, end: edge.start, startId: edge.endId, endId: edge.startId,
      arc: edge.arc && { ...edge.arc, startAngle: edge.arc.startAngle + edge.arc.sweep, sweep: -edge.arc.sweep },
    }))
  }
  const firstStart = hitAt(a, shared.first, shared.start)
  const firstEnd = hitAt(a, shared.first, shared.end)
  const secondStart = hitAt(b, shared.second, shared.end)
  const secondEnd = hitAt(b, shared.second, shared.start)
  if (secondStart.fraction >= secondEnd.fraction) return failure('Фигуры лежат по одну сторону общей границы.')
  const result = fromEdges(appearance === 'first' ? first : second, first.id,
    [...trace(a, firstEnd, firstStart), ...trace(b, secondEnd, secondStart)], new Set<string>())
  const holes = [first, second].flatMap(s => s.kind === 'polygon' ? s.holes ?? [] : [])
  if (!result.ok || !holes.length) return result
  const withHoles = { ...result.value, holes }
  const issue = contourIssue(withHoles)
  return issue ? failure(issue.message) : { ok: true, value: withHoles }
}

export function allSharedBoundaries(
  shapes: readonly SceneObject[],
  allowedLayers: ReadonlySet<LayerId>,
): SharedSeamEntry[] {
  const candidates = shapes.filter((shape) =>
    shape.kind !== 'line' && !shape.plant && allowedLayers.has(shape.layerId),
  )
  const boxes = candidates.map((shape) => shapeBounds(shape))
  const result: SharedSeamEntry[] = []
  for (let i = 0; i < candidates.length; i += 1) {
    const a = candidates[i]
    const boxA = boxes[i]
    for (let j = i + 1; j < candidates.length; j += 1) {
      const b = candidates[j]
      if (a.layerId !== b.layerId) continue
      const boxB = boxes[j]
      if (
        boxA.max.x + 1 < boxB.min.x || boxB.max.x + 1 < boxA.min.x
        || boxA.max.y + 1 < boxB.min.y || boxB.max.y + 1 < boxA.min.y
      ) continue
      for (const boundary of sharedBoundaries(a, b)) {
        result.push({ firstId: a.id, secondId: b.id, boundary })
      }
    }
  }
  return result
}
