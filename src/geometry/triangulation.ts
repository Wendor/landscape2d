import type { Point } from '../domain/shapes'
import type { Result } from '../domain/units'

export function triangulate(a: Point, b: Point, radiusA: number, radiusB: number): Result<Point[]> {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const d = Math.hypot(dx, dy)
  if (![a.x, a.y, b.x, b.y, radiusA, radiusB, d].every(Number.isFinite) || radiusA <= 0 || radiusB <= 0 || d < .001) {
    return { ok: false, error: 'Выберите две разные точки и введите положительные расстояния.' }
  }
  if (d > radiusA + radiusB || d < Math.abs(radiusA - radiusB)) return { ok: false, error: 'Окружности не пересекаются. Проверьте расстояния.' }
  const x = (radiusA ** 2 - radiusB ** 2 + d ** 2) / (2 * d)
  const h = Math.sqrt(Math.max(0, radiusA ** 2 - x ** 2))
  const center = { x: a.x + dx / d * x, y: a.y + dy / d * x }
  const points = [1, -1].map(sign => ({ x: center.x - sign * dy / d * h, y: center.y + sign * dx / d * h }))
  if (!points.every(p => Number.isFinite(p.x) && Number.isFinite(p.y))) return { ok: false, error: 'Расстояния слишком велики.' }
  return { ok: true, value: h < .001 ? [center] : points }
}
