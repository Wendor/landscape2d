import type { TextFontFamily } from './annotations'
import type { ProjectDocument } from './project'
import type { Point, Shape } from './shapes'
import { shapeBounds } from '../geometry/primitives'

export const layerNames = {
  site: 'Участок',
  surfaces: 'Покрытия',
  buildings: 'Постройки',
  plants: 'Растения',
  notes: 'Размеры и подписи',
} as const

export type LayerId = keyof typeof layerNames
export interface Layer {
  id: LayerId
  visible: boolean
  locked: boolean
}

export interface ObjectGroup {
  id: string
  name: string
  visible: boolean
  locked: boolean
  collapsed?: boolean
}

export const patterns = ['solid', 'diagonal', 'cross', 'grid', 'dots', 'pavers', 'boardsH', 'boardsV', 'diamonds'] as const
export const strokeTypes = ['solid', 'dashed', 'dotted', 'scalloped'] as const

export interface ShapeStyle {
  fill: string
  fillEnabled?: boolean
  opacity: number
  pattern: typeof patterns[number]
  stroke: string
  strokeOpacity?: number
  strokeMm: number
  strokeType: typeof strokeTypes[number]
}

export const families = ['figure', 'lawn', 'flowerbed', 'water', 'paving', 'house', 'shed', 'terrace',
  'tree', 'shrub', 'path', 'fence', 'parking', 'gate', 'bath', 'gazebo', 'bbq', 'swing', 'greenhouse', 'bed', 'steps', 'well', 'light', 'sprinkler'] as const
export type ObjectFamily = typeof families[number]
export const plantSymbols = ['canopy', 'round', 'conifer', 'hedge', 'cloud', 'radiant', 'spiky', 'branched', 'topiary'] as const
export type PlantSymbol = typeof plantSymbols[number]

export interface PlantStyle {
  species: string
  symbol: PlantSymbol
}

export const fixtureSymbols = ['car', 'gate', 'wicket', 'gazebo', 'pool', 'bbq', 'swing', 'greenhouse', 'bed', 'steps', 'well', 'light', 'sprinkler'] as const
export type FixtureSymbol = typeof fixtureSymbols[number]

export interface ObjectLabelLayout {
  sizeMm: number
  offset?: Point
  angle?: number
  color?: string
  fontFamily?: TextFontFamily
  bold?: boolean
  italic?: boolean
}

export interface Appearance {
  symbol?: FixtureSymbol
  family: ObjectFamily
  plant?: PlantStyle
  pathWidthMm?: number
  showLabel?: boolean
  showArea?: boolean
  showDimensions?: boolean
  labelLayout?: ObjectLabelLayout
  visible?: boolean
  locked?: boolean
  groupId?: string
  name: string
  layerId: LayerId
  style: ShapeStyle
}

export type SceneObject = Shape & Appearance
export type ObjectLabelOptions = Pick<Appearance, 'showLabel' | 'showArea' | 'showDimensions' | 'labelLayout'>

export const defaultStyle: ShapeStyle = {
  fill: '#c3d6c1', opacity: .8, pattern: 'solid', stroke: '#3d7158', strokeMm: .35, strokeType: 'solid',
}

export const shapeNames = {
  rectangle: 'Прямоугольник', circle: 'Круг', ellipse: 'Овал', line: 'Отрезок', polygon: 'Многоугольник',
} as const

export function defaultLayers(): Layer[] {
  return (Object.keys(layerNames) as LayerId[]).map((id) => ({ id, visible: true, locked: false }))
}

export function createObject<T extends Shape>(shape: T, layerId: LayerId = 'surfaces'): T & Appearance {
  return { ...shape, family: 'figure', name: shapeNames[shape.kind], layerId, style: { ...defaultStyle } }
}

export function isObjectVisible(project: ProjectDocument, object: SceneObject): boolean {
  const layer = project.layers.find((entry) => entry.id === object.layerId)
  if (!layer?.visible || object.visible === false) return false
  if (object.groupId) {
    const group = project.groups.find((entry) => entry.id === object.groupId)
    if (group && !group.visible) return false
  }
  return true
}

export function isObjectEditable(project: ProjectDocument, object: SceneObject): boolean {
  const layer = project.layers.find((entry) => entry.id === object.layerId)
  if (!layer?.visible || layer.locked || object.visible === false || object.locked) return false
  if (object.groupId) {
    const group = project.groups.find((entry) => entry.id === object.groupId)
    if (group && (!group.visible || group.locked)) return false
  }
  return true
}

export function visibleObjects(project: ProjectDocument) {
  return project.layers.flatMap((layer) => layer.visible
    ? project.shapes.filter((shape) => shape.layerId === layer.id && isObjectVisible(project, shape))
    : [])
}

export function objectBounds(object: SceneObject) {
  const { min, max } = shapeBounds(object)
  const pad = (object.pathWidthMm ?? 0) / 2
  return { min: { x: min.x - pad, y: min.y - pad }, max: { x: max.x + pad, y: max.y + pad } }
}
