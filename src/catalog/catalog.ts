import { createObject, defaultStyle } from '../domain/scene'
import type { LayerId, ObjectFamily, SceneObject, ShapeStyle } from '../domain/scene'
import type { Point, Shape } from '../domain/shapes'
import type { Result } from '../domain/units'
import { validatePlotSize } from '../domain/project'
import { shapeBounds } from '../geometry/primitives'
import { cloneObject, transformObject } from '../editor/selection'

const rectangle = (id: string, widthMm: number, lengthMm: number): Shape => ({
  id, kind: 'rectangle', widthMm, lengthMm, origin: { x: -widthMm / 2, y: -lengthMm / 2 }, angle: 0,
})
const circle = (id: string, radiusMm: number): Shape => ({ id, kind: 'circle', center: { x: 0, y: 0 }, radiusMm })
const line = (id: string): Shape => ({
  id, kind: 'line', vertices: [{ id: `${id}:a`, x: -2000, y: 0 }, { id: `${id}:b`, x: 2000, y: 0 }],
})

function sample(
  shape: Shape, family: ObjectFamily, name: string, layer: LayerId, style: Partial<ShapeStyle>,
): SceneObject {
  return { ...createObject(shape, layer), name, family, style: { ...defaultStyle, ...style } }
}

export const catalog: readonly SceneObject[] = [
  sample(rectangle('house', 6000, 8000), 'house', 'Дом', 'buildings', { fill: '#eac4a9', stroke: '#784a39' }),
  sample(rectangle('shed', 4000, 5000), 'shed', 'Сарай', 'buildings', { fill: '#dfb7a3', stroke: '#784a39' }),
  sample(rectangle('terrace', 4500, 3000), 'terrace', 'Терраса', 'buildings', { fill: '#d8b695', stroke: '#826447', pattern: 'diagonal' }),
  sample(rectangle('lawn', 5000, 4000), 'lawn', 'Газон', 'surfaces', { fill: '#b8d5a2', stroke: '#427552' }),
  sample(rectangle('flowerbed', 3500, 2500), 'flowerbed', 'Клумба', 'surfaces', { fill: '#ebc2cf', stroke: '#9e6377', pattern: 'dots' }),
  sample(circle('water', 2000), 'water', 'Водоём', 'surfaces', { fill: '#a6d9e7', stroke: '#3d7c97' }),
  sample(rectangle('paving', 4500, 4000), 'paving', 'Мощение', 'surfaces', { fill: '#dad5cd', stroke: '#6f6860', pattern: 'pavers' }),
  { ...sample(circle('tree', 1500), 'tree', 'Дерево', 'plants', { fill: '#91bd89', stroke: '#327553' }),
    plant: { species: 'Дерево', symbol: 'canopy' } },
  { ...sample(circle('shrub', 650), 'shrub', 'Куст', 'plants', { fill: '#a7cc8e', stroke: '#517a49' }),
    plant: { species: 'Куст', symbol: 'round' } },
  { ...sample(line('path'), 'path', 'Дорожка', 'surfaces', { fill: '#ded0b8', stroke: '#796651' }), pathWidthMm: 1200 },
  sample(line('fence'), 'fence', 'Ограда', 'surfaces', { stroke: '#5d584d', strokeType: 'dashed' }),
]

export function sampleAnchor(shape: SceneObject) {
  const { min, max } = shapeBounds(shape)
  return { x: min.x + (max.x - min.x) / 2, y: min.y + (max.y - min.y) / 2 }
}

function deltaTo(shape: SceneObject, location: Point) {
  const anchor = sampleAnchor(shape)
  return { x: location.x - anchor.x, y: location.y - anchor.y }
}

export function previewSample(shape: SceneObject, location: Point) {
  const delta = deltaTo(shape, location)
  return transformObject(shape, (point) => ({ x: point.x + delta.x, y: point.y + delta.y }))
}

export function placeSample(shape: SceneObject, location: Point) {
  return cloneObject(shape, deltaTo(shape, location))
}

export function saveSample(shape: SceneObject, name: string) {
  return { ...placeSample(shape, { x: 0, y: 0 }), name }
}

export function availableFamilies(shape: SceneObject) {
  return catalog.filter(({ family }) => {
    if (family === 'path' || family === 'fence') return shape.kind === 'line'
    if (family === 'tree' || family === 'shrub') return shape.kind === 'circle'
    return shape.kind !== 'line'
  })
}

export function assignFamily(shape: SceneObject, family: ObjectFamily): SceneObject {
  const sample = availableFamilies(shape).find((candidate) => candidate.family === family)
  if (!sample && family !== 'figure') return shape
  const next = { ...shape, family }
  if (sample?.plant) next.plant = shape.plant ?? { ...sample.plant }
  else delete next.plant
  if (sample?.pathWidthMm) next.pathWidthMm = shape.pathWidthMm ?? sample.pathWidthMm
  else delete next.pathWidthMm
  return next
}

export interface ObjectDimensions {
  widthMm?: number
  lengthMm?: number
  diameterMm?: number
  pathWidthMm?: number
  angle?: number
}

export function resizeObject(shape: SceneObject, changes: ObjectDimensions): Result<SceneObject> {
  const issue = { ok: false, error: 'Размеры должны быть положительными, а угол должен быть конечным числом.' } as const
  if (shape.kind === 'rectangle') {
    const { widthMm = shape.widthMm, lengthMm = shape.lengthMm, angle = shape.angle } = changes
    if (!validatePlotSize(widthMm, lengthMm).ok || !Number.isFinite(angle)) return issue
    return { ok: true, value: { ...shape, widthMm, lengthMm, angle: angle % 360 } }
  }
  if (shape.kind === 'circle') {
    const radiusMm = changes.diameterMm === undefined ? shape.radiusMm : changes.diameterMm / 2
    if (radiusMm <= 0 || !Number.isFinite(radiusMm ** 2)) return issue
    return { ok: true, value: { ...shape, radiusMm } }
  }
  if (shape.kind === 'ellipse') {
    const { widthMm = shape.radiusXMm * 2, lengthMm = shape.radiusYMm * 2, angle = shape.angle } = changes
    if (!validatePlotSize(widthMm, lengthMm).ok || !Number.isFinite(angle)) return issue
    return { ok: true, value: { ...shape, radiusXMm: widthMm / 2, radiusYMm: lengthMm / 2, angle: angle % 360 } }
  }
  if (shape.kind === 'line' && shape.family === 'path' && changes.pathWidthMm !== undefined) {
    if (changes.pathWidthMm <= 0 || !Number.isFinite(changes.pathWidthMm)) return issue
    return { ok: true, value: { ...shape, pathWidthMm: changes.pathWidthMm } }
  }
  return { ok: true, value: shape }
}
