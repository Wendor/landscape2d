import type { Point } from '../domain/shapes'

export interface CubicSegment { start: Point; first: Point; second: Point; end: Point }

export function splineSegments(points: readonly Point[], closed: boolean): CubicSegment[] {
  const count = points.length
  if (count < 2) return []
  const at = (i: number) => points[closed ? (i + count) % count : Math.max(0, Math.min(count - 1, i))]
  return Array.from({ length: closed ? count : count - 1 }, (_, i) => {
    const a = at(i - 1), b = at(i), c = at(i + 1), d = at(i + 2)
    return { start: b, end: c,
      first: { x: b.x + (c.x - a.x) / 6, y: b.y + (c.y - a.y) / 6 },
      second: { x: c.x - (d.x - b.x) / 6, y: c.y - (d.y - b.y) / 6 } }
  })
}

export function cubicPoint(c: CubicSegment, t: number): Point {
  const u = 1 - t
  return { x: u ** 3 * c.start.x + 3 * u ** 2 * t * c.first.x + 3 * u * t ** 2 * c.second.x + t ** 3 * c.end.x,
    y: u ** 3 * c.start.y + 3 * u ** 2 * t * c.first.y + 3 * u * t ** 2 * c.second.y + t ** 3 * c.end.y }
}

export function sampleSpline(points: readonly Point[], closed: boolean): Point[] {
  const curves = splineSegments(points, closed)
  return [...curves.flatMap(c => Array.from({ length: 32 }, (_, i) => cubicPoint(c, i / 32))),
    ...(!closed && curves.length ? [curves.at(-1)!.end] : [])]
}
