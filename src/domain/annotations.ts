import type { ProjectDocument } from './project'
import type { Point } from './shapes'
import { distance, shapeVertices } from '../geometry/primitives'
import { formatMetres } from './units'

export interface DimensionAnchor {
  point: Point
  vertexId?: string
  lost?: boolean
}

export interface Dimension {
  kind: 'dimension'
  id: string
  first: DimensionAnchor
  second: DimensionAnchor
  offsetMm: number
  sizeMm?: number
  visible?: boolean
  locked?: boolean
  groupId?: string
}

export type TextFontFamily = 'sans' | 'serif' | 'mono'

export interface TextNote {
  kind: 'text'
  id: string
  text: string
  position: Point
  sizeMm: number
  angle: number
  leader?: Point
  color?: string
  fontFamily?: TextFontFamily
  bold?: boolean
  italic?: boolean
  visible?: boolean
  locked?: boolean
  groupId?: string
}

export type Annotation = Dimension | TextNote
export type AnnotationDragPart = 'body' | 'leader' | 'offset'

export function shiftAnnotation(note: Annotation, delta: Point, part: AnnotationDragPart): Annotation {
  if (note.kind === 'dimension') {
    if (!distance(note.first.point, note.second.point)) return note
    const { normal } = dimensionGeometry(note)
    return { ...note, offsetMm: note.offsetMm + delta.x * normal.x + delta.y * normal.y }
  }
  const shift = (point: Point) => ({ x: point.x + delta.x, y: point.y + delta.y })
  if (part === 'leader' && note.leader) return { ...note, leader: shift(note.leader) }
  return {
    ...note, position: shift(note.position),
    ...(note.leader ? { leader: shift(note.leader) } : {}),
  }
}

export function dimensionTextSize(note: Dimension): number {
  return note.sizeMm ?? 2.9
}

export function notesLayerVisible(project: ProjectDocument): boolean {
  return project.layers.some(({ id, visible }) => id === 'notes' && visible)
}

export function isAnnotationVisible(project: ProjectDocument, note: Annotation): boolean {
  if (!notesLayerVisible(project) || note.visible === false) return false
  if (note.groupId) {
    const group = project.groups.find(({ id }) => id === note.groupId)
    if (group && !group.visible) return false
  }
  return true
}

export function isAnnotationEditable(project: ProjectDocument, note: Annotation): boolean {
  const layer = project.layers.find(({ id }) => id === 'notes')
  if (!layer?.visible || layer.locked || note.visible === false || note.locked) return false
  if (note.groupId) {
    const group = project.groups.find(({ id }) => id === note.groupId)
    if (group && (!group.visible || group.locked)) return false
  }
  return true
}

export function visibleAnnotations(project: ProjectDocument): Annotation[] {
  return project.annotations.filter((note) => isAnnotationVisible(project, note))
}

export function refreshAnchors(project: ProjectDocument): ProjectDocument {
  if (!project.annotations.some(({ kind }) => kind === 'dimension')) return project
  const byId = new Map([project.plot, ...project.shapes].flatMap(shapeVertices).map((vertex) => [vertex.id, vertex]))
  function refresh(anchor: DimensionAnchor): DimensionAnchor {
    if (!anchor.vertexId) return anchor
    const vertex = byId.get(anchor.vertexId)
    return vertex
      ? { point: { x: vertex.x, y: vertex.y }, vertexId: anchor.vertexId }
      : { ...anchor, lost: true }
  }
  return {
    ...project,
    annotations: project.annotations.map((annotation) => annotation.kind === 'text' ? annotation : {
      ...annotation, first: refresh(annotation.first), second: refresh(annotation.second),
    }),
  }
}

export function dimensionGeometry(dimension: Dimension) {
  const { first, second, offsetMm } = dimension
  const a = first.point
  const b = second.point
  const length = distance(a, b)
  const normal = length > 0 ? { x: -(b.y - a.y) / length, y: (b.x - a.x) / length } : { x: 0, y: 1 }
  const start = { x: a.x + normal.x * offsetMm, y: a.y + normal.y * offsetMm }
  const end = { x: b.x + normal.x * offsetMm, y: b.y + normal.y * offsetMm }
  return {
    start, end, normal,
    textAt: { x: start.x + (end.x - start.x) / 2, y: start.y + (end.y - start.y) / 2 },
    text: formatMetres(length),
    broken: !!(first.lost || second.lost),
    lines: [{ start: a, end: start }, { start, end }, { start: b, end }],
  }
}
