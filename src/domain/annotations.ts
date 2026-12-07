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
  visible?: boolean
  locked?: boolean
  groupId?: string
}

export interface TextNote {
  kind: 'text'
  id: string
  text: string
  position: Point
  sizeMm: number
  angle: number
  leader?: Point
  visible?: boolean
  locked?: boolean
  groupId?: string
}

export type Annotation = Dimension | TextNote

export function isAnnotationVisible(project: ProjectDocument, note: Annotation): boolean {
  const layer = project.layers.find(({ id }) => id === 'notes')
  if (!layer?.visible || note.visible === false) return false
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
