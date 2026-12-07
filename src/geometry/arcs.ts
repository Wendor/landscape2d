import type { Point } from '../domain/shapes'

export const turn = 2 * Math.PI

export interface CircularArc {
  center: Point
  radius: number
  startAngle: number
  sweep: number
}

export function counterclockwise(angle: number) {
  return ((angle % turn) + turn) % turn
}

export function arcFromBend(start: Point, end: Point, bendMm: number): CircularArc | undefined {
  const x = end.x - start.x
  const y = end.y - start.y
  const chord = Math.hypot(x, y)
  if (Math.abs(bendMm) < 1e-8 || !Number.isFinite(bendMm) || chord === 0) return
  const offset = bendMm / 2 - chord ** 2 / (8 * bendMm)
  const center = {
    x: start.x + x / 2 - y / chord * offset,
    y: start.y + y / 2 + x / chord * offset,
  }
  return {
    center,
    radius: Math.hypot(chord / 2, offset),
    startAngle: Math.atan2(start.y - center.y, start.x - center.x),
    sweep: -4 * Math.atan(2 * bendMm / chord),
  }
}

export function bendFromSweep(start: Point, end: Point, sweep: number) {
  return -Math.hypot(end.x - start.x, end.y - start.y) / 2 * Math.tan(sweep / 4)
}

export function arcPoint(arc: CircularArc, fraction: number): Point {
  const angle = arc.startAngle + arc.sweep * fraction
  return {
    x: arc.center.x + arc.radius * Math.cos(angle),
    y: arc.center.y + arc.radius * Math.sin(angle),
  }
}

export function arcFraction(arc: CircularArc, angle: number) {
  const normalized = arc.sweep > 0 ? counterclockwise(angle - arc.startAngle) : counterclockwise(arc.startAngle - angle)
  return Math.min(normalized, Math.abs(normalized - turn) < 1e-9 ? 0 : normalized) / Math.abs(arc.sweep)
}

export function arcExtrema(arc: CircularArc): Point[] {
  return [0, Math.PI / 2, Math.PI, 3 * Math.PI / 2].flatMap((angle) => {
    const fraction = arcFraction(arc, angle)
    return fraction <= 1 ? [arcPoint(arc, fraction)] : []
  })
}

export function arcCubicPieces(arc: CircularArc) {
  const pieces = Math.ceil(Math.abs(arc.sweep) / (Math.PI / 2))
  const sweep = arc.sweep / pieces
  const distance = 4 / 3 * Math.tan(sweep / 4) * arc.radius
  return Array.from({ length: pieces }, (_, index) => {
    const a = arc.startAngle + sweep * index
    const b = a + sweep
    const from = arcPoint(arc, index / pieces)
    const to = arcPoint(arc, (index + 1) / pieces)
    return {
      from, to,
      first: { x: from.x - Math.sin(a) * distance, y: from.y + Math.cos(a) * distance },
      second: { x: to.x + Math.sin(b) * distance, y: to.y - Math.cos(b) * distance },
    }
  })
}
