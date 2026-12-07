import type { SceneObject } from '../domain/scene'
import type { Circle, Point } from '../domain/shapes'
import { distance, projectToEdge, shapeBounds, shapeVertices } from '../geometry/primitives'
import type { Edge } from '../geometry/primitives'
import { selectionBounds } from './selection'

export interface Anchor {
  id: string
  point: Point
}

export interface SnapGuide {
  axis: 'x' | 'y'
  value: number
  from: Point
  to: Point
}

export interface UserGuide {
  id: string
  axis: 'x' | 'y'
  value: number
}

export interface Snap {
  point: Point
  kind: 'anchor' | 'guide' | 'edge' | 'grid' | 'length'
  guides?: SnapGuide[]
}

export interface DeltaSnap {
  delta: Point
  target?: Point
  kind: Snap['kind']
  guides?: SnapGuide[]
}

function nearestEntry(point: Point, entries: readonly Anchor[], maxDistance: number) {
  let nearestCandidate: Anchor | undefined
  let nearestDistance = maxDistance
  for (const entry of entries) {
    const gap = distance(entry.point, point)
    if (gap < nearestDistance || (gap === nearestDistance && (!nearestCandidate || entry.id < nearestCandidate.id))) {
      nearestCandidate = entry
      nearestDistance = gap
    }
  }
  return nearestCandidate
}

function nearest(point: Point, entries: readonly Anchor[], maxDistance: number) {
  return nearestEntry(point, entries, maxDistance)?.point
}

function nearestAxisAnchor(value: number, entries: readonly Anchor[], axis: 'x' | 'y', maxDistance: number) {
  let best: Anchor | undefined
  let bestGap = maxDistance
  for (const entry of entries) {
    const gap = Math.abs(entry.point[axis] - value)
    if (gap < bestGap || (gap === bestGap && (!best || entry.id < best.id))) {
      best = entry
      bestGap = gap
    }
  }
  return best
}

export function quantize(value: number, step: number) {
  return step > 0 ? Math.round(value / step) * step : value
}

export function gridStep(scale: number) {
  const ideal = 70 / scale
  const base = 10 ** Math.floor(Math.log10(ideal))
  return ([1, 2, 5, 10].find((factor) => base * factor >= ideal) ?? 10) * base
}

function edgeCandidates(pointer: Point, edges: readonly Edge[], circles: readonly Circle[]): Anchor[] {
  const arcs = circles.flatMap((circle) => {
    const length = distance(circle.center, pointer)
    if (!length) return []
    const factor = circle.radiusMm / length
    return [{
      id: circle.id,
      point: {
        x: circle.center.x + (pointer.x - circle.center.x) * factor,
        y: circle.center.y + (pointer.y - circle.center.y) * factor,
      },
    }]
  })
  return [
    ...edges.map((candidate) => ({ id: candidate.id, point: projectToEdge(pointer, candidate) })),
    ...arcs,
  ]
}

export function chooseSnap(
  pointer: Point,
  scale: number,
  step: number,
  anchors: readonly Anchor[],
  edges: readonly Edge[],
  circles: readonly Circle[] = [],
  lengthFrom?: Point,
  userGuides: readonly UserGuide[] = [],
): Snap | undefined {
  const limit = 8 / scale
  const anchor = nearest(pointer, anchors, limit)
  if (anchor) return { point: anchor, kind: 'anchor' }

  const edge = nearest(pointer, edgeCandidates(pointer, edges, circles), limit)
  if (edge) return { point: edge, kind: 'edge' }

  const matchX = nearestAxisAnchor(pointer.x, anchors, 'x', limit)
  const matchY = nearestAxisAnchor(pointer.y, anchors, 'y', limit)
  let guideX: UserGuide | undefined
  let guideXGap = matchX ? Math.abs(matchX.point.x - pointer.x) : limit
  for (const item of userGuides) {
    if (item.axis !== 'x') continue
    const gap = Math.abs(item.value - pointer.x)
    if (gap < guideXGap) {
      guideXGap = gap
      guideX = item
    }
  }
  let guideY: UserGuide | undefined
  let guideYGap = matchY ? Math.abs(matchY.point.y - pointer.y) : limit
  for (const item of userGuides) {
    if (item.axis !== 'y') continue
    const gap = Math.abs(item.value - pointer.y)
    if (gap < guideYGap) {
      guideYGap = gap
      guideY = item
    }
  }

  if (matchX || matchY || guideX || guideY) {
    const snapX = guideX ? guideX.value : matchX?.point.x
    const snapY = guideY ? guideY.value : matchY?.point.y
    const point = {
      x: snapX !== undefined ? snapX : quantize(pointer.x, step),
      y: snapY !== undefined ? snapY : quantize(pointer.y, step),
    }
    const guides: SnapGuide[] = []
    if (snapX !== undefined) {
      guides.push({ axis: 'x', value: snapX, from: matchX && !guideX ? matchX.point : point, to: point })
    }
    if (snapY !== undefined) {
      guides.push({ axis: 'y', value: snapY, from: matchY && !guideY ? matchY.point : point, to: point })
    }
    return { point, kind: 'guide', guides }
  }

  if (lengthFrom) {
    const length = distance(lengthFrom, pointer)
    const rounded = Math.max(step, quantize(length, step))
    if (length > 0 && Number.isFinite(rounded)) {
      return {
        point: {
          x: lengthFrom.x + (pointer.x - lengthFrom.x) * rounded / length,
          y: lengthFrom.y + (pointer.y - lengthFrom.y) * rounded / length,
        },
        kind: 'length',
      }
    }
  }

  return {
    point: { x: quantize(pointer.x, step), y: quantize(pointer.y, step) },
    kind: 'grid',
  }
}

export function snapObjectDelta(
  moving: readonly SceneObject[],
  rawDelta: Point,
  scale: number,
  step: number,
  anchors: readonly Anchor[],
  edges: readonly Edge[],
  circles: readonly Circle[] = [],
  userGuides: readonly UserGuide[] = [],
): DeltaSnap {
  if (!moving.length) return { delta: rawDelta, kind: 'grid' }
  const limit = 8 / scale
  const bounds = selectionBounds(moving)
  const shiftedBounds = {
    min: { x: bounds.min.x + rawDelta.x, y: bounds.min.y + rawDelta.y },
    max: { x: bounds.max.x + rawDelta.x, y: bounds.max.y + rawDelta.y },
  }
  const boxCenter = {
    x: (shiftedBounds.min.x + shiftedBounds.max.x) / 2,
    y: (shiftedBounds.min.y + shiftedBounds.max.y) / 2,
  }
  const controlPoints: Point[] = [
    shiftedBounds.min,
    { x: shiftedBounds.max.x, y: shiftedBounds.min.y },
    shiftedBounds.max,
    { x: shiftedBounds.min.x, y: shiftedBounds.max.y },
    boxCenter,
    ...moving.flatMap((object) => shapeVertices(object).map((vertex) => ({
      x: vertex.x + rawDelta.x,
      y: vertex.y + rawDelta.y,
    }))),
  ]

  let bestAnchorGap = limit
  let bestAnchorShift: { shift: Point; target: Point } | undefined
  for (const probe of controlPoints) {
    const candidate = nearestEntry(probe, anchors, bestAnchorGap)
    if (candidate) {
      const gap = distance(probe, candidate.point)
      if (gap < bestAnchorGap) {
        bestAnchorGap = gap
        bestAnchorShift = {
          shift: { x: candidate.point.x - probe.x, y: candidate.point.y - probe.y },
          target: candidate.point,
        }
      }
    }
  }
  if (bestAnchorShift) {
    return {
      delta: { x: rawDelta.x + bestAnchorShift.shift.x, y: rawDelta.y + bestAnchorShift.shift.y },
      target: bestAnchorShift.target,
      kind: 'anchor',
    }
  }

  const xProbes = [shiftedBounds.min.x, boxCenter.x, shiftedBounds.max.x]
  const yProbes = [shiftedBounds.min.y, boxCenter.y, shiftedBounds.max.y]
  let bestX: { delta: number; anchor: Anchor; gap: number } | undefined
  for (const probeX of xProbes) {
    const candidate = nearestAxisAnchor(probeX, anchors, 'x', limit)
    if (candidate) {
      const gap = Math.abs(candidate.point.x - probeX)
      if (!bestX || gap < bestX.gap) bestX = { delta: candidate.point.x - probeX, anchor: candidate, gap }
    }
    for (const guide of userGuides) {
      if (guide.axis !== 'x') continue
      const gap = Math.abs(guide.value - probeX)
      if (gap < limit && (!bestX || gap < bestX.gap)) {
        bestX = { delta: guide.value - probeX, anchor: { id: guide.id, point: { x: guide.value, y: boxCenter.y } }, gap }
      }
    }
  }
  let bestY: { delta: number; anchor: Anchor; gap: number } | undefined
  for (const probeY of yProbes) {
    const candidate = nearestAxisAnchor(probeY, anchors, 'y', limit)
    if (candidate) {
      const gap = Math.abs(candidate.point.y - probeY)
      if (!bestY || gap < bestY.gap) bestY = { delta: candidate.point.y - probeY, anchor: candidate, gap }
    }
    for (const guide of userGuides) {
      if (guide.axis !== 'y') continue
      const gap = Math.abs(guide.value - probeY)
      if (gap < limit && (!bestY || gap < bestY.gap)) {
        bestY = { delta: guide.value - probeY, anchor: { id: guide.id, point: { x: boxCenter.x, y: guide.value } }, gap }
      }
    }
  }

  if (bestX || bestY) {
    const reference = moving.length === 1 && moving[0].kind === 'circle'
      ? { x: moving[0].center.x + rawDelta.x, y: moving[0].center.y + rawDelta.y }
      : shiftedBounds.min
    const dx = bestX ? bestX.delta : quantize(reference.x, step) - reference.x
    const dy = bestY ? bestY.delta : quantize(reference.y, step) - reference.y
    const target = { x: reference.x + dx, y: reference.y + dy }
    const guides: SnapGuide[] = []
    if (bestX) {
      const probeY = bestY ? bestY.anchor.point.y : boxCenter.y + dy
      guides.push({ axis: 'x', value: bestX.anchor.point.x, from: bestX.anchor.point, to: { x: bestX.anchor.point.x, y: probeY } })
    }
    if (bestY) {
      const probeX = bestX ? bestX.anchor.point.x : boxCenter.x + dx
      guides.push({ axis: 'y', value: bestY.anchor.point.y, from: bestY.anchor.point, to: { x: probeX, y: bestY.anchor.point.y } })
    }
    return {
      delta: { x: rawDelta.x + dx, y: rawDelta.y + dy },
      target,
      kind: 'guide',
      guides,
    }
  }

  let bestEdgeGap = limit
  let bestEdgeShift: { shift: Point; target: Point } | undefined
  for (const probe of controlPoints) {
    const candidate = nearestEntry(probe, edgeCandidates(probe, edges, circles), bestEdgeGap)
    if (candidate) {
      const gap = distance(probe, candidate.point)
      if (gap < bestEdgeGap) {
        bestEdgeGap = gap
        bestEdgeShift = {
          shift: { x: candidate.point.x - probe.x, y: candidate.point.y - probe.y },
          target: candidate.point,
        }
      }
    }
  }
  if (bestEdgeShift) {
    return {
      delta: { x: rawDelta.x + bestEdgeShift.shift.x, y: rawDelta.y + bestEdgeShift.shift.y },
      target: bestEdgeShift.target,
      kind: 'edge',
    }
  }

  const anchorPoint = moving.length === 1 && moving[0].kind === 'circle'
    ? moving[0].center
    : shapeBounds(moving[0]).min
  const basePoint = moving.length === 1 ? anchorPoint : bounds.min
  const movedBase = { x: basePoint.x + rawDelta.x, y: basePoint.y + rawDelta.y }
  const snappedBase = { x: quantize(movedBase.x, step), y: quantize(movedBase.y, step) }
  return {
    delta: { x: snappedBase.x - basePoint.x, y: snappedBase.y - basePoint.y },
    target: snappedBase,
    kind: 'grid',
  }
}

export function constrainAngle(from: Point, to: Point) {
  const angle = Math.atan2(to.y - from.y, to.x - from.x)
  const nearest = Math.round(angle / (Math.PI / 4)) * (Math.PI / 4)
  const length = distance(from, to)
  return { x: from.x + length * Math.cos(nearest), y: from.y + length * Math.sin(nearest) }
}
