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
  { ...sample(rectangle('car', 2000, 5000), 'parking', 'Парковка / авто', 'buildings', { fill: '#c4cbd0' }), symbol: 'car' },
  { ...sample(rectangle('gate', 4000, 2000), 'gate', 'Ворота распашные', 'buildings', { fillEnabled: false }), symbol: 'gate' },
  { ...sample(rectangle('sliding-gate', 4000, 500), 'gate', 'Ворота откатные', 'buildings', { fillEnabled: false }), symbol: 'wicket' },
  { ...sample(rectangle('wicket', 1000, 1000), 'gate', 'Калитка', 'buildings', { fillEnabled: false }), symbol: 'wicket' },
  sample(rectangle('bath', 4000, 5000), 'bath', 'Баня', 'buildings', { fill: '#d8b695', pattern: 'boardsH' }),
  { ...sample(circle('gazebo', 2000), 'gazebo', 'Беседка', 'buildings', { fill: '#ddceb5' }), symbol: 'gazebo' },
  { ...sample(rectangle('pool', 4000, 7000), 'water', 'Бассейн', 'surfaces', { fill: '#a6d9e7', stroke: '#3d7c97' }), symbol: 'pool' },
  { ...sample(rectangle('bbq', 1500, 2000), 'bbq', 'Барбекю', 'buildings', { fill: '#d9b29d' }), symbol: 'bbq' },
  { ...sample(rectangle('swing', 2500, 1800), 'swing', 'Качели', 'buildings', { fillEnabled: false }), symbol: 'swing' },
  { ...sample(rectangle('greenhouse', 3000, 6000), 'greenhouse', 'Теплица', 'buildings', { fill: '#c4dfdb' }), symbol: 'greenhouse' },
  { ...sample(rectangle('bed', 1000, 3000), 'bed', 'Высокая грядка', 'surfaces', { fill: '#aa8263', pattern: 'boardsH' }), symbol: 'bed' },
  { ...sample(rectangle('steps', 1500, 2500), 'steps', 'Ступени', 'surfaces', { fill: '#d6d1c9', pattern: 'boardsH' }), symbol: 'steps' },
  { ...sample(circle('well', 600), 'well', 'Колодец / септик', 'buildings', { fill: '#dbd6ca' }), symbol: 'well' },
  { ...sample(circle('light', 250), 'light', 'Светильник', 'buildings', { fill: '#f4dd8a' }), symbol: 'light' },
  { ...sample(circle('sprinkler', 3000), 'sprinkler', 'Дождеватель (радиус 3 м)', 'surfaces', { fill: '#a6d9e7', opacity: .2, strokeType: 'dashed' }), symbol: 'sprinkler' },
  ...([
    ['thuja', 'Туя Смарагд', 700, 'spiky', 'tree'],
    ['pine', 'Сосна горная', 2000, 'conifer', 'tree'],
    ['apple', 'Яблоня плодовая', 2500, 'branched', 'tree'],
    ['birch', 'Берёза', 3500, 'radiant', 'tree'],
    ['hydrangea', 'Гортензия', 900, 'cloud', 'shrub'],
    ['spirea', 'Спирея', 600, 'round', 'shrub'],
    ['boxwood', 'Самшит / топиар', 500, 'topiary', 'shrub'],
    ['juniper', 'Можжевельник', 1200, 'spiky', 'shrub'],
  ] as const).map(([id, name, radius, symbol, family]): SceneObject => ({
    ...sample(circle(id, radius), family, name, 'plants', { fill: '#9dc38f', stroke: '#427552' }),
    plant: { species: name, symbol },
  })),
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
  return catalog.filter((entry, index) => catalog.findIndex(s => s.family === entry.family) === index).filter(({ family }) => {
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
