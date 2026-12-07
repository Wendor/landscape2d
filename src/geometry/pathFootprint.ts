import polygonClipping from 'polygon-clipping'
import type { Polygon as ClippingPolygon } from 'polygon-clipping'
import type { Line, Point } from '../domain/shapes'
import { arcPoint, turn } from './arcs'
import type { CircularArc } from './arcs'
import { shapeEdges } from './primitives'

// Keep curved outlines smooth at drawing scales while bounding work for very large radii.
function sampleArc(arc: CircularArc, closed = false): Point[] {
  const maxAngle = Math.min(Math.PI / 12, 2 * Math.acos(Math.max(0, 1 - 1 / arc.radius)))
  const count = Math.min(256, Math.ceil(Math.abs(arc.sweep) / maxAngle))
  return Array.from({ length: count + Number(!closed) }, (_, index) => arcPoint(arc, index / count))
}

export function unionFootprints(polygons: readonly (readonly (readonly Point[])[])[]): Point[][][] {
  const [first, ...rest] = polygons.map((polygon): ClippingPolygon =>
    polygon.map((ring) => ring.map(({ x, y }) => [x, y])),
  )
  if (!first) return []
  return polygonClipping.union(first, ...rest).map((polygon) =>
    polygon.map((ring) => ring.slice(0, -1).map(([x, y]) => ({ x, y }))),
  )
}

export function pathFootprint(line: Line, widthMm: number): Point[][] {
  const radius = widthMm / 2
  if (!Number.isFinite(radius) || radius <= 0) return []
  const edges = shapeEdges(line)
  if (!edges.length) return []

  const strips = edges.map(({ start, end, arc }): Point[] => {
    if (arc) {
      const outer = sampleArc({ ...arc, radius: arc.radius + radius })
      const innerRadius = arc.radius - radius
      const inner = innerRadius > 0
        ? sampleArc({ ...arc, radius: innerRadius }).reverse()
        : [arc.center]
      return [...outer, ...inner]
    }

    const dx = end.x - start.x
    const dy = end.y - start.y
    const length = Math.hypot(dx, dy)
    if (!length) return []
    const nx = -dy / length * radius
    const ny = dx / length * radius
    return [
      { x: start.x + nx, y: start.y + ny },
      { x: end.x + nx, y: end.y + ny },
      { x: end.x - nx, y: end.y - ny },
      { x: start.x - nx, y: start.y - ny },
    ]
  })
  const joints = [edges[0].start, ...edges.map(({ end }) => end)]
    .map((center) => sampleArc({ center, radius, startAngle: 0, sweep: turn }, true))
  const pieces = [...strips, ...joints].filter((ring) => ring.length >= 3)
  if (pieces.some((ring) => ring.some(({ x, y }) => !Number.isFinite(x) || !Number.isFinite(y)))) return []

  try {
    const polygons = unionFootprints(pieces.map((ring) => [ring]))
    return polygons.length === 1 ? polygons[0] : []
  } catch {
    return []
  }
}
