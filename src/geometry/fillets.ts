import type { Point, Vertex } from '../domain/shapes'
import type { CircularArc } from './arcs'

function corner(vertices: readonly Vertex[], index: number) {
  const count = vertices.length
  if (index < 0 || count < 3) return
  const previous = vertices[(index + count - 1) % count]
  const at = vertices[index]
  const next = vertices[(index + 1) % count]
  if (previous.bendMm || at.bendMm) return
  const before = { x: previous.x - at.x, y: previous.y - at.y }
  const after = { x: next.x - at.x, y: next.y - at.y }
  const oldLength = Math.hypot(before.x, before.y)
  const newLength = Math.hypot(after.x, after.y)
  if (!oldLength || !newLength) return
  const from = { x: before.x / oldLength, y: before.y / oldLength }
  const to = { x: after.x / newLength, y: after.y / newLength }
  const product = from.x * to.y - from.y * to.x
  if (Math.abs(product) < 1e-10) return
  const angle = Math.acos(Math.max(-1, Math.min(1, from.x * to.x + from.y * to.y)))
  return { at, from, to, angle, oldLength, newLength, sweep: -Math.sign(product) * (Math.PI - angle) }
}

export function maximumRadius(vertices: readonly Vertex[], index: number, tolerance = 0.1) {
  const existing = corner(vertices, index)
  if (!existing) return 0
  const count = vertices.length
  function neighbourTrim(neighbour: number) {
    const adjacent = corner(vertices, neighbour)
    return adjacent?.at.roundMm ? adjacent.at.roundMm / Math.tan(adjacent.angle / 2) : 0
  }
  const space = Math.min(
    existing.oldLength - neighbourTrim((index + count - 1) % count),
    existing.newLength - neighbourTrim((index + 1) % count),
  )
  return Math.max(0, (space - tolerance) * Math.tan(existing.angle / 2))
}

export function resolveCorner(vertices: readonly Vertex[], index: number): {
  before: Point; after: Point; arc?: CircularArc
} {
  const point = vertices[index]
  const radius = point.roundMm
  const geometry = radius ? corner(vertices, index) : undefined
  if (!geometry || !radius) return { before: point, after: point }

  const { from, to, angle, sweep } = geometry
  const trim = radius / Math.tan(angle / 2)
  const before = { x: point.x + from.x * trim, y: point.y + from.y * trim }
  const after = { x: point.x + to.x * trim, y: point.y + to.y * trim }
  const direction = { x: from.x + to.x, y: from.y + to.y }
  const factor = radius / Math.sin(angle / 2) / Math.hypot(direction.x, direction.y)
  const center = { x: point.x + direction.x * factor, y: point.y + direction.y * factor }
  return {
    before, after,
    arc: { center, radius, sweep, startAngle: Math.atan2(before.y - center.y, before.x - center.x) },
  }
}
