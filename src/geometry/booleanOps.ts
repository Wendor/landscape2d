import type { SceneObject } from '../domain/scene'
import type { Point, Polygon } from '../domain/shapes'
import type { Result } from '../domain/units'
import { arcPoint } from './arcs'
import { pathFootprint, unionFootprints } from './pathFootprint'
import { contourIssue, cross, distance, geometryToleranceMm as tolerance, rotatePoint, shapeEdges, signedArea } from './primitives'
import { mergeShapes, sharedBoundaries } from './topology'

type Contour = SceneObject & Polygon
export type BooleanOp = 'union' | 'difference' | 'intersection'

interface Segment {
  start: Point
  end: Point
}

interface DirectedEdge {
  from: number
  to: number
  used: boolean
}

const snapEps = 0.05

function pointsEqual(a: Point, b: Point, eps = snapEps) {
  return distance(a, b) <= eps
}

export function simplifyRing(points: readonly Point[], eps = tolerance): Point[] {
  const deduped: Point[] = []
  for (const point of points) {
    if (!deduped.length || !pointsEqual(deduped[deduped.length - 1], point, eps)) {
      deduped.push(point)
    }
  }
  if (deduped.length > 1 && pointsEqual(deduped[0], deduped[deduped.length - 1], eps)) {
    deduped.pop()
  }
  if (deduped.length < 3) return deduped
  let changed = true
  let current = deduped
  while (changed && current.length >= 3) {
    changed = false
    const next: Point[] = []
    for (let i = 0; i < current.length; i += 1) {
      const prev = current[(i + current.length - 1) % current.length]
      const curr = current[i]
      const after = current[(i + 1) % current.length]
      const segLen = distance(prev, after)
      if (segLen <= eps) {
        changed = true
        continue
      }
      const perp = Math.abs(cross(prev, after, curr)) / segLen
      const dot = (curr.x - prev.x) * (after.x - prev.x) + (curr.y - prev.y) * (after.y - prev.y)
      if (perp <= eps && dot >= -eps * segLen && dot <= segLen * segLen + eps * segLen) {
        changed = true
        continue
      }
      next.push(curr)
    }
    current = next
  }
  return current
}

export function ensureCcwRing(points: readonly Point[]): Point[] {
  const clean = simplifyRing(points)
  if (clean.length < 3) return clean
  return signedArea(clean) < 0 ? [...clean].reverse() : clean
}

export function toLinearRing(shape: SceneObject, curveSegments = 48): Point[] {
  if (shape.kind === 'circle') {
    const pts = Array.from({ length: curveSegments }, (_, i) => {
      const a = (2 * Math.PI * i) / curveSegments
      return { x: shape.center.x + shape.radiusMm * Math.cos(a), y: shape.center.y + shape.radiusMm * Math.sin(a) }
    })
    return ensureCcwRing(pts)
  }
  if (shape.kind === 'ellipse') {
    const pts = Array.from({ length: curveSegments }, (_, i) => {
      const a = (2 * Math.PI * i) / curveSegments
      const local = { x: shape.center.x + shape.radiusXMm * Math.cos(a), y: shape.center.y + shape.radiusYMm * Math.sin(a) }
      return shape.angle ? rotatePoint(local, shape.center, shape.angle) : local
    })
    return ensureCcwRing(pts)
  }
  if (shape.kind === 'line') return []
  const pts: Point[] = []
  for (const edge of shapeEdges(shape)) {
    if (!edge.arc) {
      pts.push(edge.start)
      continue
    }
    const count = Math.max(4, Math.min(36, Math.ceil(Math.abs(edge.arc.sweep) / (Math.PI / 18))))
    for (let i = 0; i < count; i += 1) {
      pts.push(arcPoint(edge.arc, i / count))
    }
  }
  return ensureCcwRing(pts)
}

function pointOnSegment(p: Point, a: Point, b: Point, eps = snapEps): boolean {
  const len = distance(a, b)
  if (len <= eps) return pointsEqual(p, a, eps)
  const perp = Math.abs(cross(a, b, p)) / len
  if (perp > eps) return false
  const proj = ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / (len * len)
  return proj >= -eps / len && proj <= 1 + eps / len
}

function pointInRing(point: Point, ring: readonly Point[]): boolean {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const a = ring[i]
    const b = ring[j]
    const intersects = (a.y > point.y) !== (b.y > point.y)
      && point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x
    if (intersects) inside = !inside
  }
  return inside
}

function splitSegmentsByIntersections(ringA: readonly Point[], ringB: readonly Point[]) {
  const edgesA: Segment[] = ringA.map((start, i) => ({ start, end: ringA[(i + 1) % ringA.length] }))
  const edgesB: Segment[] = ringB.map((start, i) => ({ start, end: ringB[(i + 1) % ringB.length] }))

  const splitsA: number[][] = edgesA.map(() => [0, 1])
  const splitsB: number[][] = edgesB.map(() => [0, 1])

  const projectFraction = (p: Point, seg: Segment) => {
    const dx = seg.end.x - seg.start.x
    const dy = seg.end.y - seg.start.y
    const lenSq = dx * dx + dy * dy
    if (lenSq === 0) return 0
    return ((p.x - seg.start.x) * dx + (p.y - seg.start.y) * dy) / lenSq
  }

  for (let i = 0; i < edgesA.length; i += 1) {
    const a = edgesA[i]
    const ax = a.end.x - a.start.x
    const ay = a.end.y - a.start.y
    const lenA = Math.hypot(ax, ay)
    if (lenA <= snapEps) continue

    for (let j = 0; j < edgesB.length; j += 1) {
      const b = edgesB[j]
      const bx = b.end.x - b.start.x
      const by = b.end.y - b.start.y
      const lenB = Math.hypot(bx, by)
      if (lenB <= snapEps) continue

      const det = ax * by - ay * bx
      const scaleDet = lenA * lenB
      if (Math.abs(det) > 1e-7 * scaleDet) {
        const dx = b.start.x - a.start.x
        const dy = b.start.y - a.start.y
        const t = (dx * by - dy * bx) / det
        const u = (dx * ay - dy * ax) / det
        const epsT = snapEps / lenA
        const epsU = snapEps / lenB
        if (t >= -epsT && t <= 1 + epsT && u >= -epsU && u <= 1 + epsU) {
          splitsA[i].push(Math.max(0, Math.min(1, t)))
          splitsB[j].push(Math.max(0, Math.min(1, u)))
        }
      } else {
        const dist = Math.abs(cross(a.start, a.end, b.start)) / lenA
        if (dist <= snapEps) {
          for (const pt of [b.start, b.end]) {
            const t = projectFraction(pt, a)
            if (t > snapEps / lenA && t < 1 - snapEps / lenA) splitsA[i].push(t)
          }
          for (const pt of [a.start, a.end]) {
            const u = projectFraction(pt, b)
            if (u > snapEps / lenB && u < 1 - snapEps / lenB) splitsB[j].push(u)
          }
        }
      }
    }
  }

  function buildSubsegments(edges: readonly Segment[], splits: number[][]): Segment[] {
    const result: Segment[] = []
    for (let i = 0; i < edges.length; i += 1) {
      const seg = edges[i]
      const len = distance(seg.start, seg.end)
      if (len <= snapEps) continue
      const sorted = [...splits[i]].sort((x, y) => x - y)
      const unique: number[] = [0]
      for (const t of sorted) {
        if (t * len - unique[unique.length - 1] * len > snapEps) unique.push(t)
      }
      if (unique[unique.length - 1] < 1) {
        if ((1 - unique[unique.length - 1]) * len <= snapEps) unique[unique.length - 1] = 1
        else unique.push(1)
      }
      for (let k = 0; k < unique.length - 1; k += 1) {
        const t0 = unique[k]
        const t1 = unique[k + 1]
        const start = t0 === 0 ? seg.start : { x: seg.start.x + (seg.end.x - seg.start.x) * t0, y: seg.start.y + (seg.end.y - seg.start.y) * t0 }
        const end = t1 === 1 ? seg.end : { x: seg.start.x + (seg.end.x - seg.start.x) * t1, y: seg.start.y + (seg.end.y - seg.start.y) * t1 }
        if (distance(start, end) > snapEps) result.push({ start, end })
      }
    }
    return result
  }

  return {
    subsA: buildSubsegments(edgesA, splitsA),
    subsB: buildSubsegments(edgesB, splitsB),
  }
}

export function booleanRings(
  rawA: readonly Point[],
  rawB: readonly Point[],
  op: BooleanOp,
): { outers: Point[][]; holes: Point[][] } {
  const ringA = ensureCcwRing(rawA)
  const ringB = ensureCcwRing(rawB)
  if (ringA.length < 3 || ringB.length < 3) return { outers: [], holes: [] }

  const { subsA, subsB } = splitSegmentsByIntersections(ringA, ringB)
  const nodes: Point[] = []

  function intern(point: Point): number {
    for (let i = 0; i < nodes.length; i += 1) {
      if (pointsEqual(nodes[i], point, snapEps)) return i
    }
    nodes.push(point)
    return nodes.length - 1
  }

  const edgesA = subsA.map((seg) => ({ from: intern(seg.start), to: intern(seg.end) })).filter((e) => e.from !== e.to)
  const edgesB = subsB.map((seg) => ({ from: intern(seg.start), to: intern(seg.end) })).filter((e) => e.from !== e.to)

  const key = (u: number, v: number) => `${u}:${v}`
  const setA = new Set(edgesA.map((e) => key(e.from, e.to)))
  const setB = new Set(edgesB.map((e) => key(e.from, e.to)))

  const selected: DirectedEdge[] = []
  const seenDirected = new Set<string>()
  const pushEdge = (from: number, to: number) => {
    const k = key(from, to)
    if (seenDirected.has(k)) return
    seenDirected.add(k)
    selected.push({ from, to, used: false })
  }

  for (const edge of edgesA) {
    const mid = { x: (nodes[edge.from].x + nodes[edge.to].x) / 2, y: (nodes[edge.from].y + nodes[edge.to].y) / 2 }
    const same = setB.has(key(edge.from, edge.to))
    const opposite = setB.has(key(edge.to, edge.from))
    if (same) {
      if (op === 'union' || op === 'intersection') pushEdge(edge.from, edge.to)
      continue
    }
    if (opposite) {
      if (op === 'difference') pushEdge(edge.from, edge.to)
      continue
    }
    const insideB = pointInRing(mid, ringB)
    if (op === 'union' && !insideB) pushEdge(edge.from, edge.to)
    else if (op === 'difference' && !insideB) pushEdge(edge.from, edge.to)
    else if (op === 'intersection' && insideB) pushEdge(edge.from, edge.to)
  }

  for (const edge of edgesB) {
    if (setA.has(key(edge.from, edge.to)) || setA.has(key(edge.to, edge.from))) continue
    const mid = { x: (nodes[edge.from].x + nodes[edge.to].x) / 2, y: (nodes[edge.from].y + nodes[edge.to].y) / 2 }
    const insideA = pointInRing(mid, ringA)
    if (op === 'union' && !insideA) pushEdge(edge.from, edge.to)
    else if (op === 'difference' && insideA) pushEdge(edge.to, edge.from)
    else if (op === 'intersection' && insideA) pushEdge(edge.from, edge.to)
  }

  const outgoing = new Map<number, DirectedEdge[]>()
  for (const edge of selected) {
    const list = outgoing.get(edge.from)
    if (list) list.push(edge)
    else outgoing.set(edge.from, [edge])
  }

  const turnAngle = (prevNode: number, currNode: number, nextNode: number) => {
    const p0 = nodes[prevNode]
    const p1 = nodes[currNode]
    const p2 = nodes[nextNode]
    const back = Math.atan2(p0.y - p1.y, p0.x - p1.x)
    const out = Math.atan2(p2.y - p1.y, p2.x - p1.x)
    const diff = (((out - back) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)
    return diff <= 1e-9 ? 2 * Math.PI : diff
  }

  const outers: Point[][] = []
  const holes: Point[][] = []

  for (const startEdge of selected) {
    if (startEdge.used) continue
    const cycle: Point[] = []
    let current: DirectedEdge | undefined = startEdge
    let guard = 0
    while (current && !current.used && guard <= selected.length + 2) {
      guard += 1
      current.used = true
      cycle.push(nodes[current.from])
      if (current.to === startEdge.from) break
      const candidates: DirectedEdge[] = (outgoing.get(current.to) ?? []).filter((e) => !e.used)
      if (!candidates.length) {
        current = undefined
        break
      }
      if (candidates.length === 1) {
        current = candidates[0]
      } else {
        const prevNode: number = current.from
        const currNode: number = current.to
        let bestEdge: DirectedEdge = candidates[0]
        let bestTurn = turnAngle(prevNode, currNode, bestEdge.to)
        for (const item of candidates.slice(1)) {
          const turn = turnAngle(prevNode, currNode, item.to)
          if (turn < bestTurn) {
            bestTurn = turn
            bestEdge = item
          }
        }
        current = bestEdge
      }
    }
    if (!current || current.to !== startEdge.from) continue
    const clean = simplifyRing(cycle)
    if (clean.length < 3) continue
    const area = signedArea(clean)
    if (Math.abs(area) <= tolerance * tolerance) continue
    if (area > 0) outers.push(clean)
    else holes.push(clean)
  }

  return { outers, holes }
}

function contourLabels({ showLabel, showArea, showDimensions, labelLayout }: SceneObject) {
  return {
    ...(showLabel ? { showLabel: true } : {}),
    ...(showArea ? { showArea: true } : {}),
    ...(showDimensions ? { showDimensions: true } : {}),
    ...(labelLayout ? { labelLayout } : {}),
  }
}

function ringToContour(template: SceneObject, id: string, ring: readonly Point[]): Result<Contour> {
  const vertices = simplifyRing(ring).map((point) => ({ id: crypto.randomUUID(), x: point.x, y: point.y }))
  const contour: Contour = {
    id,
    kind: 'polygon',
    name: template.name,
    family: template.family === 'path' ? 'figure' : template.family,
    layerId: template.layerId,
    style: { ...template.style },
    ...contourLabels(template),
    vertices,
  }
  const issue = contourIssue(contour)
  return issue ? { ok: false, error: issue.message } : { ok: true, value: contour }
}

export function ringsOverlapOrTouch(ringA: readonly Point[], ringB: readonly Point[]): boolean {
  for (const pt of ringA) {
    if (pointInRing(pt, ringB)) return true
  }
  for (const pt of ringB) {
    if (pointInRing(pt, ringA)) return true
  }
  for (let i = 0; i < ringA.length; i += 1) {
    const a1 = ringA[i]
    const a2 = ringA[(i + 1) % ringA.length]
    for (let j = 0; j < ringB.length; j += 1) {
      const b1 = ringB[j]
      const b2 = ringB[(j + 1) % ringB.length]
      if (pointOnSegment(a1, b1, b2) || pointOnSegment(b1, a1, a2)) return true
      const d1 = cross(a1, a2, b1)
      const d2 = cross(a1, a2, b2)
      const d3 = cross(b1, b2, a1)
      const d4 = cross(b1, b2, a2)
      if (d1 * d2 < 0 && d3 * d4 < 0) return true
    }
  }
  return false
}

export function canUnionShapes(shapes: readonly SceneObject[]): boolean {
  return shapes.length >= 2 && shapes.every(({ kind, plant, pathWidthMm }) =>
    !plant && (kind !== 'line' || Number.isFinite(pathWidthMm) && (pathWidthMm ?? 0) > 0),
  )
}

export function unionShapes(shapes: readonly SceneObject[]): Result<Contour> {
  if (!canUnionShapes(shapes)) {
    return { ok: false, error: 'Выберите две или более замкнутых фигур или дорожек.' }
  }
  const primary = shapes[0]
  if (shapes.some(({ kind }) => kind === 'line')) {
    const footprints = shapes.map((shape) => shape.kind === 'line'
      ? pathFootprint(shape, shape.pathWidthMm ?? 0)
      : [toLinearRing(shape)],
    )
    if (footprints.some(([outer]) => !outer || outer.length < 3)) {
      return { ok: false, error: 'Не удалось построить контур одной из дорожек или фигур.' }
    }
    try {
      const polygons = unionFootprints(footprints)
      if (polygons.length !== 1) {
        return { ok: false, error: 'Для общего контура фигуры должны перекрываться или иметь общий отрезок.' }
      }
      if (polygons[0].length > 1) {
        return { ok: false, error: 'Общий контур образует внутреннее отверстие.' }
      }
      return ringToContour(primary, primary.id, polygons[0][0])
    } catch {
      return { ok: false, error: 'Не удалось объединить контуры дорожек и фигур.' }
    }
  }
  if (shapes.length === 2) {
    const inter = booleanRings(toLinearRing(shapes[0]), toLinearRing(shapes[1]), 'intersection')
    if (!inter.outers.length) {
      const seams = sharedBoundaries(shapes[0], shapes[1])
      if (seams.length) {
        const merged = mergeShapes(shapes[0], shapes[1], seams[0], 'first')
        if (merged.ok) return { ok: true, value: { ...merged.value, ...contourLabels(primary) } }
      }
    }
  }

  let currentRing = toLinearRing(primary)
  const pending = shapes.slice(1).map((shape) => toLinearRing(shape))
  let progressed = true
  while (pending.length && progressed) {
    progressed = false
    for (let i = 0; i < pending.length; i += 1) {
      const candidate = pending[i]
      if (!ringsOverlapOrTouch(currentRing, candidate)) continue
      const result = booleanRings(currentRing, candidate, 'union')
      if (result.holes.length > 0) {
        return { ok: false, error: 'Объединение образует внутреннее отверстие (поддержка отверстий запланирована в следующем этапе).' }
      }
      if (result.outers.length === 1) {
        currentRing = result.outers[0]
        pending.splice(i, 1)
        progressed = true
        break
      }
    }
  }

  if (pending.length > 0) {
    return { ok: false, error: 'Фигуры не перекрываются и не соприкасаются.' }
  }
  return ringToContour(primary, primary.id, currentRing)
}

export function splitShapeByShape(target: SceneObject, cutter: SceneObject): Result<Contour[]> {
  if (target.kind === 'line' || cutter.kind === 'line' || target.plant || cutter.plant) {
    return { ok: false, error: 'Разделение по контуру доступно только для замкнутых фигур.' }
  }
  const ringTarget = toLinearRing(target)
  const ringCutter = toLinearRing(cutter)
  const inter = booleanRings(ringTarget, ringCutter, 'intersection')
  if (!inter.outers.length) {
    return { ok: false, error: 'Фигура-резак не пересекает целевой объект.' }
  }
  const diff = booleanRings(ringTarget, ringCutter, 'difference')
  if (diff.holes.length > 0) {
    return { ok: false, error: 'Фигура-резак целиком внутри объекта без касания границы. Вырез внутренних отверстий появится в следующем этапе (02.5).' }
  }
  if (!diff.outers.length) {
    return { ok: false, error: 'Фигура-резак полностью накрывает целевой объект.' }
  }
  const allRings = [...diff.outers, ...inter.outers]
  const contours: Contour[] = []
  for (let i = 0; i < allRings.length; i += 1) {
    const res = ringToContour(target, i === 0 ? target.id : crypto.randomUUID(), allRings[i])
    if (!res.ok) return res
    contours.push(res.value)
  }
  return { ok: true, value: contours }
}
