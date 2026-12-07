import type { Point } from './shapes'
import type { Result } from './units'

export interface RasterBackdrop {
  dataUrl: string
  widthPx: number
  heightPx: number
  origin: Point
  mmPerPixel: number
  angle: number
  opacity: number
  visible: boolean
  locked: boolean
}

export function backdropPoint(image: RasterBackdrop, pixel: Point): Point {
  const a = image.angle * Math.PI / 180
  const x = pixel.x * image.mmPerPixel, y = -pixel.y * image.mmPerPixel
  return { x: image.origin.x + x * Math.cos(a) - y * Math.sin(a),
    y: image.origin.y + x * Math.sin(a) + y * Math.cos(a) }
}

export function calibrateBackdrop(image: RasterBackdrop, a: Point, b: Point, distanceMm: number): Result<RasterBackdrop> {
  const pixels = Math.hypot(b.x - a.x, b.y - a.y)
  if (![a.x, a.y, b.x, b.y, pixels, distanceMm].every(Number.isFinite) || pixels <= 0 || distanceMm <= 0
    || [a, b].some(p => p.x < 0 || p.y < 0 || p.x > image.widthPx || p.y > image.heightPx)) {
    return { ok: false, error: 'Укажите две разные точки изображения и положительное расстояние.' }
  }
  const fixed = backdropPoint(image, a)
  const next = { ...image, mmPerPixel: distanceMm / pixels }
  const moved = backdropPoint(next, a)
  next.origin = { x: image.origin.x + fixed.x - moved.x, y: image.origin.y + fixed.y - moved.y }
  return { ok: true, value: next }
}
