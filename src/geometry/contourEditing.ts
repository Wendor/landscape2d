import type { SceneObject } from '../domain/scene'
import type { Line, Point, Polygon, Vertex } from '../domain/shapes'
import type { Result } from '../domain/units'
import { maximumRadius } from './fillets'
import { contourIssue, distance, geometryToleranceMm, lineIssue, projectToEdge } from './primitives'

export type EditableContour = Polygon | Line

function checked(polygon: Polygon): Result<Polygon> {
  const issue = contourIssue(polygon)
  return issue ? { ok: false, error: issue.message } : { ok: true, value: polygon }
}

function checkedContour<T extends EditableContour>(contour: T): Result<T> {
  if (contour.kind === 'polygon') {
    const issue = contourIssue(contour)
    return issue ? { ok: false, error: issue.message } : { ok: true, value: contour }
  }
  const issue = lineIssue(contour)
  return issue ? { ok: false, error: issue } : { ok: true, value: contour }
}

export function cornerLimit(polygon: Polygon, cornerId: string) {
  return maximumRadius(polygon.vertices, polygon.vertices.findIndex(({ id }) => id === cornerId))
}

export function bendEdge<T extends EditableContour>(contour: T, edgeStart: string, bendMm: number): Result<T> {
  if (contour.smooth) return { ok: false, error: 'Отключите «Плавная кривая» перед настройкой круговой дуги.' }
  const index = contour.vertices.findIndex(({ id }) => id === edgeStart)
  const count = contour.vertices.length
  if (index < 0 || (contour.kind === 'line' && index >= count - 1)) {
    return { ok: false, error: 'Укажите ребро и величину прогиба.' }
  }
  const start = contour.vertices[index]
  const end = contour.vertices[(index + 1) % count]
  if (!start || !end || !Number.isFinite(bendMm)) return { ok: false, error: 'Укажите ребро и величину прогиба.' }
  if (bendMm && (start.roundMm || end.roundMm)) {
    return { ok: false, error: 'Уберите скругления в концах ребра перед изгибом.' }
  }
  return checkedContour({
    ...contour,
    vertices: contour.vertices.map((vertex) => {
      if (vertex.id !== edgeStart) return vertex
      const next = { ...vertex }
      if (bendMm) next.bendMm = bendMm
      else delete next.bendMm
      return next
    }),
  } as T)
}

export function roundCorner(polygon: Polygon, cornerId: string, roundMm: number): Result<Polygon> {
  if (polygon.smooth) return { ok: false, error: 'Отключите «Плавная кривая» перед скруглением угла.' }
  if (!polygon.vertices.some(({ id }) => id === cornerId) || !Number.isFinite(roundMm) || roundMm < 0) {
    return { ok: false, error: 'Укажите вершину и неотрицательный радиус.' }
  }
  if (roundMm > cornerLimit(polygon, cornerId)) {
    return { ok: false, error: 'Радиус превышает предел для этой вершины.' }
  }
  return checked({
    ...polygon,
    vertices: polygon.vertices.map((vertex) => {
      if (vertex.id !== cornerId) return vertex
      const next = { ...vertex }
      if (roundMm) next.roundMm = roundMm
      else delete next.roundMm
      return next
    }),
  })
}

export function insertVertex<T extends EditableContour>(contour: T, edgeStart: string, position?: Point): Result<T> {
  const index = contour.vertices.findIndex(({ id }) => id === edgeStart)
  const count = contour.vertices.length
  if (index < 0 || (contour.kind === 'line' && index >= count - 1)) {
    return { ok: false, error: 'Добавление вершины доступно на прямом ребре без скруглений.' }
  }
  const start = contour.vertices[index]
  const end = contour.vertices[(index + 1) % count]
  if (!start || !end || start.bendMm || start.roundMm || end.roundMm) {
    return { ok: false, error: 'Добавление вершины доступно на прямом ребре без скруглений.' }
  }
  const point = position ? projectToEdge(position, { start, end }) : {
    x: start.x + (end.x - start.x) / 2, y: start.y + (end.y - start.y) / 2,
  }
  if (distance(start, point) <= geometryToleranceMm || distance(end, point) <= geometryToleranceMm) {
    return { ok: false, error: 'Выберите точку между концами ребра.' }
  }
  const vertex: Vertex = { ...point, id: crypto.randomUUID() }
  const vertices = [...contour.vertices]
  vertices.splice(index + 1, 0, vertex)
  return checkedContour({ ...contour, vertices } as T)
}

export function removeVertex<T extends EditableContour>(contour: T, id: string): Result<T> {
  const index = contour.vertices.findIndex((vertex) => vertex.id === id)
  const count = contour.vertices.length
  if (index < 0) return { ok: false, error: 'Вершина не найдена.' }
  if (contour.kind === 'line' && count <= 2) {
    return { ok: false, error: 'У линии должно оставаться не менее двух вершин.' }
  }
  const vertex = contour.vertices[index]
  const prevIndex = contour.kind === 'line' ? index - 1 : (index + count - 1) % count
  const previous = prevIndex >= 0 ? contour.vertices[prevIndex] : undefined
  const hasOutgoingBend = (contour.kind === 'polygon' || index < count - 1) && !!vertex.bendMm
  if (hasOutgoingBend || previous?.bendMm) {
    return { ok: false, error: 'Удаление вершины доступно между прямыми рёбрами.' }
  }
  return checkedContour({ ...contour, vertices: contour.vertices.filter((item) => item.id !== id) } as T)
}

function alignOrthogonalVertices(
  vertices: readonly Vertex[],
  edgePairs: ReadonlyArray<readonly [number, number]>,
  toleranceDeg: number,
): Vertex[] {
  const count = vertices.length
  const parentX = Array.from({ length: count }, (_, i) => i)
  const parentY = Array.from({ length: count }, (_, i) => i)

  function find(parent: number[], index: number): number {
    let cur = index
    while (parent[cur] !== cur) {
      parent[cur] = parent[parent[cur]]
      cur = parent[cur]
    }
    return cur
  }

  function unite(parent: number[], a: number, b: number) {
    const ra = find(parent, a)
    const rb = find(parent, b)
    if (ra !== rb) parent[rb] = ra
  }

  for (const [i, j] of edgePairs) {
    const a = vertices[i]
    const b = vertices[j]
    const dx = Math.abs(b.x - a.x)
    const dy = Math.abs(b.y - a.y)
    if (dx === 0 && dy === 0) continue
    const degH = Math.atan2(dy, dx) * 180 / Math.PI
    const degV = 90 - degH
    if (degH <= toleranceDeg) unite(parentY, i, j)
    if (degV <= toleranceDeg) unite(parentX, i, j)
  }

  const sumX = new Map<number, { total: number; count: number }>()
  const sumY = new Map<number, { total: number; count: number }>()
  for (let i = 0; i < count; i += 1) {
    const rx = find(parentX, i)
    const gx = sumX.get(rx)
    if (gx) {
      gx.total += vertices[i].x
      gx.count += 1
    } else {
      sumX.set(rx, { total: vertices[i].x, count: 1 })
    }

    const ry = find(parentY, i)
    const gy = sumY.get(ry)
    if (gy) {
      gy.total += vertices[i].y
      gy.count += 1
    } else {
      sumY.set(ry, { total: vertices[i].y, count: 1 })
    }
  }

  return vertices.map((vertex, i) => {
    const gx = sumX.get(find(parentX, i))!
    const gy = sumY.get(find(parentY, i))!
    return {
      ...vertex,
      x: Math.round((gx.total / gx.count) * 100) / 100,
      y: Math.round((gy.total / gy.count) * 100) / 100,
    }
  })
}

export function rectifyPolygon(polygon: Polygon, toleranceDeg = 8): Result<Polygon> {
  const n = polygon.vertices.length
  const pairs: Array<readonly [number, number]> = []
  for (let i = 0; i < n; i += 1) {
    if (polygon.vertices[i].bendMm) continue
    pairs.push([i, (i + 1) % n])
  }
  const vertices = alignOrthogonalVertices(polygon.vertices, pairs, toleranceDeg)
  return checked({ ...polygon, vertices })
}

export function rectifyLine(line: Line, toleranceDeg = 8): Result<Line> {
  const pairs: Array<readonly [number, number]> = []
  for (let i = 0; i < line.vertices.length - 1; i += 1) {
    if (line.vertices[i].bendMm) continue
    pairs.push([i, i + 1])
  }
  const vertices = alignOrthogonalVertices(line.vertices, pairs, toleranceDeg)
  const issue = lineIssue({ ...line, vertices })
  return issue ? { ok: false, error: 'Выравнивание сделало один из сегментов слишком коротким.' } : { ok: true, value: { ...line, vertices } }
}

export function rectifyObject(object: SceneObject, toleranceDeg = 8): Result<SceneObject> {
  if (object.kind === 'polygon') {
    const result = rectifyPolygon(object, toleranceDeg)
    return result.ok ? { ok: true, value: { ...object, vertices: result.value.vertices } } : result
  }
  if (object.kind === 'rectangle' || object.kind === 'ellipse') {
    const snapped = ((Math.round(object.angle / 45) * 45) % 360 + 360) % 360
    return { ok: true, value: { ...object, angle: snapped } }
  }
  if (object.kind === 'line') {
    const result = rectifyLine(object, toleranceDeg)
    return result.ok ? { ok: true, value: { ...object, vertices: result.value.vertices } } : result
  }
  return { ok: true, value: object }
}
