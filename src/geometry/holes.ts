import polygonClipping from 'polygon-clipping'
import type { Polygon as ClippingPolygon } from 'polygon-clipping'
import type { SceneObject } from '../domain/scene'
import type { Point, Polygon } from '../domain/shapes'
import type { Result } from '../domain/units'
import { arcPoint } from './arcs'
import { contourIssue, shapeEdges } from './primitives'

export function subtractContourHoles(parts: (SceneObject & Polygon)[], holes: Point[][]): Result<(SceneObject & Polygon)[]> {
  const cutters: ClippingPolygon[] = holes.map(r => [r.map(p => [p.x, p.y])])
  const result: (SceneObject & Polygon)[] = []
  try {
    for (const part of parts) {
      const ring = shapeEdges(part).flatMap(e => e.arc
        ? Array.from({ length: 64 }, (_, i) => arcPoint(e.arc!, i / 64)) : [e.start])
      const polygons = polygonClipping.difference([ring.map(p => [p.x, p.y] as [number, number])], ...cutters)
      for (const [i, polygon] of polygons.entries()) {
        const rings = polygon.map(r => r.slice(0, -1).map(([x, y]) => ({ x, y })))
        const next = { ...part, id: i ? crypto.randomUUID() : part.id, smooth: undefined,
          vertices: rings[0].map(p => ({ ...p, id: crypto.randomUUID() })), holes: rings.slice(1) }
        const issue = contourIssue(next)
        if (issue) return { ok: false, error: issue.message }
        result.push(next)
      }
    }
    return { ok: true, value: result }
  } catch { return { ok: false, error: 'Не удалось сохранить отверстия при разрезе.' } }
}
