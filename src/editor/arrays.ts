import type { SceneObject } from '../domain/scene'
import type { Result } from '../domain/units'
import { arcPoint } from '../geometry/arcs'
import { distance, shapeEdges } from '../geometry/primitives'
import { placeSample, sampleAnchor } from '../catalog/catalog'

const limit = 1000

export function arrayAlong(sample: SceneObject, axis: SceneObject, options: { count?: number; spacingMm?: number }): Result<SceneObject[]> {
  if (axis.kind !== 'line') return { ok: false, error: 'Для ряда выберите открытую линию, дугу или дорожку.' }
  const edges = shapeEdges(axis).map(e => ({ ...e, length: e.arc ? Math.abs(e.arc.sweep) * e.arc.radius : distance(e.start, e.end) }))
  const total = edges.reduce((s, e) => s + e.length, 0)
  if (!Number.isFinite(total) || total <= 0) return { ok: false, error: 'Ось ряда имеет нулевую длину.' }
  const spacing = options.spacingMm
  const count = spacing !== undefined ? Math.floor(total / spacing) + 1 : options.count ?? 0
  if ((spacing !== undefined && (!Number.isFinite(spacing) || spacing <= 0))
    || !Number.isInteger(count) || count < 1 || count > limit) return { ok: false, error: 'Количество должно быть от 1 до 1000, шаг — больше нуля.' }
  const step = spacing ?? (count > 1 ? total / (count - 1) : 0)
  return { ok: true, value: Array.from({ length: count }, (_, i) => {
    let offset = i * step
    let edge = edges[edges.length - 1]
    for (const candidate of edges) {
      edge = candidate
      if (offset <= candidate.length) break
      offset -= candidate.length
    }
    const t = Math.max(0, Math.min(1, offset / edge.length))
    const point = edge.arc ? arcPoint(edge.arc, t) : { x: edge.start.x + t * (edge.end.x - edge.start.x), y: edge.start.y + t * (edge.end.y - edge.start.y) }
    return placeSample(sample, { x: Math.round(point.x * 1e6) / 1e6, y: Math.round(point.y * 1e6) / 1e6 })
  }) }
}

export function arrayGrid(sample: SceneObject, options: { columns: number; rows: number; stepX: number; stepY: number }): Result<SceneObject[]> {
  const { columns, rows, stepX, stepY } = options
  if (![columns, rows].every(n => Number.isInteger(n) && n > 0) || columns * rows > limit
    || ![stepX, stepY].every(n => Number.isFinite(n) && n > 0)) return { ok: false, error: 'Задайте положительные шаги и не более 1000 объектов.' }
  const anchor = sampleAnchor(sample)
  return { ok: true, value: Array.from({ length: columns * rows }, (_, i) => placeSample(sample, {
    x: anchor.x + (i % columns) * stepX, y: anchor.y + Math.floor(i / columns) * stepY,
  })) }
}
