import type { Plot, Point } from '../domain/shapes'
import { arcFraction } from '../geometry/arcs'
import { shapeEdges } from '../geometry/primitives'
import type { Bounds } from '../geometry/primitives'

export interface SpacingLine {
  axis: 'x' | 'y'
  from: Point
  to: Point
  distanceMm: number
}

export function plotClearances(movingBounds: Bounds, plot: Plot): SpacingLine[] {
  const { min, max } = movingBounds
  const midX = (min.x + max.x) / 2
  const midY = (min.y + max.y) / 2
  const edges = shapeEdges(plot)

  let left: SpacingLine | undefined
  let right: SpacingLine | undefined
  let bottom: SpacingLine | undefined
  let top: SpacingLine | undefined

  const considerX = (ix: number) => {
    if (ix < min.x - 1) {
      const dist = min.x - ix
      if (!left || dist < left.distanceMm) {
        left = { axis: 'x', from: { x: ix, y: midY }, to: { x: min.x, y: midY }, distanceMm: dist }
      }
    } else if (ix > max.x + 1) {
      const dist = ix - max.x
      if (!right || dist < right.distanceMm) {
        right = { axis: 'x', from: { x: max.x, y: midY }, to: { x: ix, y: midY }, distanceMm: dist }
      }
    }
  }

  const considerY = (iy: number) => {
    if (iy < min.y - 1) {
      const dist = min.y - iy
      if (!bottom || dist < bottom.distanceMm) {
        bottom = { axis: 'y', from: { x: midX, y: iy }, to: { x: midX, y: min.y }, distanceMm: dist }
      }
    } else if (iy > max.y + 1) {
      const dist = iy - max.y
      if (!top || dist < top.distanceMm) {
        top = { axis: 'y', from: { x: midX, y: max.y }, to: { x: midX, y: iy }, distanceMm: dist }
      }
    }
  }

  for (const edge of edges) {
    if (!edge.arc) {
      const dy = edge.end.y - edge.start.y
      if (Math.abs(dy) > 1e-6 && ((edge.start.y <= midY && edge.end.y >= midY) || (edge.end.y <= midY && edge.start.y >= midY))) {
        const t = (midY - edge.start.y) / dy
        if (t >= -1e-6 && t <= 1 + 1e-6) considerX(edge.start.x + t * (edge.end.x - edge.start.x))
      }
      const dx = edge.end.x - edge.start.x
      if (Math.abs(dx) > 1e-6 && ((edge.start.x <= midX && edge.end.x >= midX) || (edge.end.x <= midX && edge.start.x >= midX))) {
        const t = (midX - edge.start.x) / dx
        if (t >= -1e-6 && t <= 1 + 1e-6) considerY(edge.start.y + t * (edge.end.y - edge.start.y))
      }
      continue
    }

    const { arc } = edge
    const dy = midY - arc.center.y
    if (Math.abs(dy) <= arc.radius) {
      const dx = Math.sqrt(Math.max(0, arc.radius ** 2 - dy ** 2))
      for (const ix of [arc.center.x - dx, arc.center.x + dx]) {
        const frac = arcFraction(arc, Math.atan2(midY - arc.center.y, ix - arc.center.x))
        if (frac <= 1 + 1e-6) considerX(ix)
      }
    }
    const dx = midX - arc.center.x
    if (Math.abs(dx) <= arc.radius) {
      const ry = Math.sqrt(Math.max(0, arc.radius ** 2 - dx ** 2))
      for (const iy of [arc.center.y - ry, arc.center.y + ry]) {
        const frac = arcFraction(arc, Math.atan2(iy - arc.center.y, midX - arc.center.x))
        if (frac <= 1 + 1e-6) considerY(iy)
      }
    }
  }

  return [left, right, bottom, top].filter((item): item is SpacingLine => !!item)
}
