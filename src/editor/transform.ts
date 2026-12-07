import { validatePlotSize } from '../domain/project'
import type { SceneObject } from '../domain/scene'
import type { Point, Rectangle } from '../domain/shapes'
import { contourIssue, distance, rotatePoint, shapeBounds } from '../geometry/primitives'
import { selectionBounds, transformObject } from './selection'
import { quantize } from './snapping'

export type ScaleHandle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w'
export type TransformHandle = ScaleHandle | 'rotate'

export interface ResizeOptions {
  keepRatio?: boolean
  step?: number
}

const minExtentMm = 100

function resizeLocalBox(
  widthMm: number,
  lengthMm: number,
  handle: ScaleHandle,
  localPointer: Point,
  keepRatio: boolean,
  step?: number,
) {
  const hasLeft = handle.includes('w')
  const hasRight = handle.includes('e')
  const hasTop = handle.includes('n')
  const hasBottom = handle.includes('s')

  const snapValue = (value: number) => step ? quantize(value, step) : value

  let minX = 0
  let maxX = widthMm
  let minY = 0
  let maxY = lengthMm

  if (hasLeft) minX = Math.min(maxX - minExtentMm, snapValue(localPointer.x))
  if (hasRight) maxX = Math.max(minX + minExtentMm, snapValue(localPointer.x))
  if (hasBottom) minY = Math.min(maxY - minExtentMm, snapValue(localPointer.y))
  if (hasTop) maxY = Math.max(minY + minExtentMm, snapValue(localPointer.y))

  if (keepRatio && (hasLeft || hasRight) && (hasTop || hasBottom) && widthMm > 0 && lengthMm > 0) {
    const ratio = widthMm / lengthMm
    const nextWidth = maxX - minX
    const nextLength = maxY - minY
    if (nextWidth / ratio > nextLength) {
      const targetLength = Math.max(minExtentMm, nextWidth / ratio)
      if (hasBottom) minY = maxY - targetLength
      else maxY = minY + targetLength
    } else {
      const targetWidth = Math.max(minExtentMm, nextLength * ratio)
      if (hasLeft) minX = maxX - targetWidth
      else maxX = minX + targetWidth
    }
  }

  return {
    dx: minX,
    dy: minY,
    widthMm: maxX - minX,
    lengthMm: maxY - minY,
  }
}

export function resizeRectangle(
  rect: Rectangle,
  handle: ScaleHandle,
  pointer: Point,
  options: ResizeOptions = {},
): Rectangle | undefined {
  const local = rotatePoint(pointer, rect.origin, -rect.angle)
  const localPointer = { x: local.x - rect.origin.x, y: local.y - rect.origin.y }
  const resized = resizeLocalBox(rect.widthMm, rect.lengthMm, handle, localPointer, !!options.keepRatio, options.step)
  if (!validatePlotSize(resized.widthMm, resized.lengthMm).ok) return undefined
  const originShift = rotatePoint({ x: rect.origin.x + resized.dx, y: rect.origin.y + resized.dy }, rect.origin, rect.angle)
  return {
    ...rect,
    origin: originShift,
    widthMm: resized.widthMm,
    lengthMm: resized.lengthMm,
  }
}

export function resizeShapeByHandle(
  shape: SceneObject,
  handle: ScaleHandle,
  pointer: Point,
  options: ResizeOptions = {},
): SceneObject | undefined {
  if (shape.kind === 'rectangle') {
    const next = resizeRectangle(shape, handle, pointer, options)
    return next ? { ...shape, ...next } : undefined
  }

  if (shape.kind === 'circle') {
    const rawRadius = handle.length === 2
      ? Math.max(Math.abs(pointer.x - shape.center.x), Math.abs(pointer.y - shape.center.y))
      : handle === 'e' || handle === 'w'
        ? Math.abs(pointer.x - shape.center.x)
        : Math.abs(pointer.y - shape.center.y)
    const snapped = options.step ? quantize(rawRadius, options.step) : rawRadius
    const radiusMm = Math.max(50, snapped)
    if (!Number.isFinite(radiusMm)) return undefined
    return { ...shape, radiusMm }
  }

  if (shape.kind === 'ellipse') {
    const unrotated = rotatePoint(pointer, shape.center, -shape.angle)
    const localPointer = { x: unrotated.x - shape.center.x + shape.radiusXMm, y: unrotated.y - shape.center.y + shape.radiusYMm }
    const resized = resizeLocalBox(shape.radiusXMm * 2, shape.radiusYMm * 2, handle, localPointer, !!options.keepRatio, options.step)
    const radiusXMm = Math.max(50, resized.widthMm / 2)
    const radiusYMm = Math.max(50, resized.lengthMm / 2)
    if (!Number.isFinite(radiusXMm) || !Number.isFinite(radiusYMm)) return undefined
    const deltaCenterLocal = {
      x: resized.dx + radiusXMm - shape.radiusXMm,
      y: resized.dy + radiusYMm - shape.radiusYMm,
    }
    const rad = shape.angle * Math.PI / 180
    const center = {
      x: shape.center.x + deltaCenterLocal.x * Math.cos(rad) - deltaCenterLocal.y * Math.sin(rad),
      y: shape.center.y + deltaCenterLocal.x * Math.sin(rad) + deltaCenterLocal.y * Math.cos(rad),
    }
    return { ...shape, center, radiusXMm, radiusYMm }
  }

  const bounds = shapeBounds(shape)
  const oldWidth = Math.max(1, bounds.max.x - bounds.min.x)
  const oldLength = Math.max(1, bounds.max.y - bounds.min.y)
  const localPointer = { x: pointer.x - bounds.min.x, y: pointer.y - bounds.min.y }
  const resized = resizeLocalBox(oldWidth, oldLength, handle, localPointer, !!options.keepRatio, options.step)
  const sx = resized.widthMm / oldWidth
  const sy = resized.lengthMm / oldLength
  const anchorX = bounds.min.x + resized.dx
  const anchorY = bounds.min.y + resized.dy
  const uniform = Math.abs(sx - sy) < 1e-4

  const vertices = shape.vertices.map((vertex) => {
    const x = anchorX + (vertex.x - bounds.min.x) * sx
    const y = anchorY + (vertex.y - bounds.min.y) * sy
    if (uniform) {
      return {
        ...vertex,
        x,
        y,
        ...(vertex.bendMm ? { bendMm: vertex.bendMm * sx } : {}),
        ...(vertex.roundMm ? { roundMm: vertex.roundMm * sx } : {}),
      }
    }
    const { bendMm: _bend, roundMm: _round, ...plain } = vertex
    void _bend
    void _round
    return { ...plain, x, y }
  })

  if (shape.kind === 'polygon') {
    const nextPolygon = { ...shape, vertices, ...(shape.holes ? { holes: shape.holes.map(r => r.map(p => ({ x: anchorX + (p.x - bounds.min.x) * sx, y: anchorY + (p.y - bounds.min.y) * sy }))) } : {}) }
    if (contourIssue(nextPolygon)) return undefined
    return nextPolygon
  }

  return { ...shape, vertices }
}

export function scaleObjectsByHandle(
  objects: readonly SceneObject[],
  handle: ScaleHandle,
  pointer: Point,
  options: ResizeOptions = {},
): SceneObject[] | undefined {
  if (!objects.length) return undefined
  if (objects.length === 1) {
    const single = resizeShapeByHandle(objects[0], handle, pointer, options)
    return single ? [single] : undefined
  }

  const bounds = selectionBounds(objects)
  const oldWidth = Math.max(1, bounds.max.x - bounds.min.x)
  const oldLength = Math.max(1, bounds.max.y - bounds.min.y)
  const localPointer = { x: pointer.x - bounds.min.x, y: pointer.y - bounds.min.y }
  const resized = resizeLocalBox(oldWidth, oldLength, handle, localPointer, !!options.keepRatio, options.step)
  const sx = resized.widthMm / oldWidth
  const sy = resized.lengthMm / oldLength
  const anchorX = bounds.min.x + resized.dx
  const anchorY = bounds.min.y + resized.dy
  const uniform = Math.abs(sx - sy) < 1e-4

  const mapPoint = (point: Point): Point => ({
    x: anchorX + (point.x - bounds.min.x) * sx,
    y: anchorY + (point.y - bounds.min.y) * sy,
  })

  const updated: SceneObject[] = []
  for (const shape of objects) {
    if (shape.kind === 'rectangle') {
      if (Math.abs(shape.angle % 90) < 1e-4) {
        const shapeBox = shapeBounds(shape)
        const min = mapPoint(shapeBox.min)
        const max = mapPoint(shapeBox.max)
        const nextWidth = max.x - min.x
        const nextLength = max.y - min.y
        if (!validatePlotSize(nextWidth, nextLength).ok) return undefined
        updated.push({ ...shape, origin: min, widthMm: nextWidth, lengthMm: nextLength, angle: 0 })
      } else {
        const factor = uniform ? sx : (sx + sy) / 2
        const nextWidth = shape.widthMm * factor
        const nextLength = shape.lengthMm * factor
        if (!validatePlotSize(nextWidth, nextLength).ok) return undefined
        updated.push({ ...shape, origin: mapPoint(shape.origin), widthMm: nextWidth, lengthMm: nextLength })
      }
    } else if (shape.kind === 'circle') {
      const factor = uniform ? sx : (sx + sy) / 2
      const radiusMm = Math.max(50, shape.radiusMm * factor)
      if (!Number.isFinite(radiusMm)) return undefined
      updated.push({ ...shape, center: mapPoint(shape.center), radiusMm })
    } else if (shape.kind === 'ellipse') {
      const aligned = Math.abs(shape.angle % 90) < 1e-4
      const swap = aligned && Math.abs(Math.abs(shape.angle % 180) - 90) < 1e-4
      const factor = uniform ? sx : (sx + sy) / 2
      const radiusXMm = Math.max(50, shape.radiusXMm * (aligned ? (swap ? sy : sx) : factor))
      const radiusYMm = Math.max(50, shape.radiusYMm * (aligned ? (swap ? sx : sy) : factor))
      if (!Number.isFinite(radiusXMm) || !Number.isFinite(radiusYMm)) return undefined
      updated.push({ ...shape, center: mapPoint(shape.center), radiusXMm, radiusYMm })
    } else {
      const next = transformObject(shape, mapPoint)
      if (next.kind === 'polygon' && contourIssue(next)) return undefined
      updated.push(next)
    }
  }
  return updated
}

export function computeRotationDelta(center: Point, startPointer: Point, currentPointer: Point, snap15: boolean) {
  if (distance(center, startPointer) < 1e-4 || distance(center, currentPointer) < 1e-4) return 0
  const startAngle = Math.atan2(startPointer.y - center.y, startPointer.x - center.x)
  const currentAngle = Math.atan2(currentPointer.y - center.y, currentPointer.x - center.x)
  let delta = (currentAngle - startAngle) * 180 / Math.PI
  if (delta > 180) delta -= 360
  if (delta < -180) delta += 360
  if (snap15) delta = Math.round(delta / 15) * 15
  return delta
}
