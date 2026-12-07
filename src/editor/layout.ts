import { objectBounds } from '../domain/scene'
import type { SceneObject } from '../domain/scene'
import type { Point } from '../domain/shapes'
import { rectangleVertices } from '../geometry/primitives'
import { selectionBounds, transformObject } from './selection'

export type AlignKind = 'left' | 'centerX' | 'right' | 'top' | 'centerY' | 'bottom'
export type DistributeKind = 'horizontal' | 'vertical'
export type FlipAxis = 'horizontal' | 'vertical'

export function alignObjects(objects: readonly SceneObject[], kind: AlignKind): SceneObject[] {
  if (objects.length < 2) return [...objects]
  const overall = selectionBounds(objects)
  const overallCenterX = (overall.min.x + overall.max.x) / 2
  const overallCenterY = (overall.min.y + overall.max.y) / 2

  return objects.map((object) => {
    const box = objectBounds(object)
    let dx = 0
    let dy = 0
    if (kind === 'left') dx = overall.min.x - box.min.x
    else if (kind === 'centerX') dx = overallCenterX - (box.min.x + box.max.x) / 2
    else if (kind === 'right') dx = overall.max.x - box.max.x
    else if (kind === 'top') dy = overall.max.y - box.max.y
    else if (kind === 'centerY') dy = overallCenterY - (box.min.y + box.max.y) / 2
    else if (kind === 'bottom') dy = overall.min.y - box.min.y
    if (!dx && !dy) return object
    return transformObject(object, (p) => ({ x: p.x + dx, y: p.y + dy }))
  })
}

export function distributeObjects(objects: readonly SceneObject[], kind: DistributeKind): SceneObject[] {
  if (objects.length < 3) return [...objects]
  const entries = objects.map((object, index) => {
    const box = objectBounds(object)
    const min = kind === 'horizontal' ? box.min.x : box.min.y
    const max = kind === 'horizontal' ? box.max.x : box.max.y
    return { object, index, min, max, size: max - min, center: (min + max) / 2 }
  })
  const sorted = [...entries].sort((a, b) => a.center - b.center || a.min - b.min)
  const first = sorted[0]
  const last = sorted[sorted.length - 1]
  const span = last.max - first.min
  const totalSize = sorted.reduce((acc, item) => acc + item.size, 0)
  const offsets = new Array<number>(objects.length).fill(0)

  if (span - totalSize >= -1e-4) {
    const gap = (span - totalSize) / (sorted.length - 1)
    let cursor = first.max + gap
    for (let i = 1; i < sorted.length - 1; i += 1) {
      const item = sorted[i]
      offsets[item.index] = cursor - item.min
      cursor += item.size + gap
    }
  } else {
    const step = (last.center - first.center) / (sorted.length - 1)
    for (let i = 1; i < sorted.length - 1; i += 1) {
      const item = sorted[i]
      offsets[item.index] = first.center + step * i - item.center
    }
  }

  return objects.map((object, index) => {
    const delta = offsets[index]
    if (!delta) return object
    return transformObject(
      object,
      kind === 'horizontal' ? (p) => ({ x: p.x + delta, y: p.y }) : (p) => ({ x: p.x, y: p.y + delta }),
    )
  })
}

export function flipObjects(objects: readonly SceneObject[], axis: FlipAxis): SceneObject[] {
  if (!objects.length) return []
  const bounds = selectionBounds(objects)
  const cx = (bounds.min.x + bounds.max.x) / 2
  const cy = (bounds.min.y + bounds.max.y) / 2
  const mirror = (point: Point): Point => axis === 'horizontal'
    ? { x: 2 * cx - point.x, y: point.y }
    : { x: point.x, y: 2 * cy - point.y }

  return objects.map((object) => {
    if (object.kind === 'circle') {
      return { ...object, center: mirror(object.center) }
    }
    if (object.kind === 'ellipse') {
      const nextAngle = ((-object.angle % 360) + 360) % 360
      return { ...object, center: mirror(object.center), angle: nextAngle }
    }
    if (object.kind === 'rectangle') {
      const verts = rectangleVertices(object)
      const nextOrigin = mirror(axis === 'horizontal' ? verts[1] : verts[3])
      const nextAngle = ((-object.angle % 360) + 360) % 360
      return { ...object, origin: { x: nextOrigin.x, y: nextOrigin.y }, angle: nextAngle }
    }
    return {
      ...object,
      ...(object.kind === 'polygon' && object.holes ? { holes: object.holes.map(r => r.map(mirror)) } : {}),
      vertices: object.vertices.map((vertex) => ({
        ...vertex,
        ...mirror(vertex),
        ...(vertex.bendMm !== undefined ? { bendMm: -vertex.bendMm } : {}),
      })),
    }
  })
}
