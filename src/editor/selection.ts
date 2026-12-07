import { pointInRing } from '../geometry/primitives'
import type { ProjectDocument } from '../domain/project'
import { isObjectEditable, objectBounds } from '../domain/scene'
import type { SceneObject } from '../domain/scene'
import type { Point } from '../domain/shapes'
import { boundsOf, distance, projectToEdge, rotatePoint, shapeBounds, shapeEdges } from '../geometry/primitives'
import { arcPoint } from '../geometry/arcs'
import type { Bounds } from '../geometry/primitives'

export function selectableObjects(project: ProjectDocument) {
  return project.shapes.filter((shape) => isObjectEditable(project, shape))
}

export function groupMemberIds(project: ProjectDocument, groupId: string) {
  return selectableObjects(project)
    .filter((shape) => shape.groupId === groupId)
    .map(({ id }) => id)
}

export function pruneEmptyGroups(project: ProjectDocument): ProjectDocument {
  const used = new Set([
    ...project.shapes.flatMap((shape) => shape.groupId ? [shape.groupId] : []),
    ...project.annotations.flatMap((note) => note.groupId ? [note.groupId] : []),
  ])
  const groups = project.groups.filter((group) => used.has(group.id))
  return groups.length === project.groups.length ? project : { ...project, groups }
}

export function objectsInBounds(project: ProjectDocument, frame: Bounds) {
  return selectableObjects(project).filter((object) => {
    const { min, max } = objectBounds(object)
    return min.x >= frame.min.x && max.x <= frame.max.x && min.y >= frame.min.y && max.y <= frame.max.y
  }).map(({ id }) => id)
}

export function transformObject(shape: SceneObject, transform: (point: Point) => Point, rotation = 0): SceneObject {
  if (shape.kind === 'rectangle') return { ...shape, origin: transform(shape.origin), angle: (shape.angle + rotation) % 360 }
  if (shape.kind === 'ellipse') return { ...shape, center: transform(shape.center), angle: (shape.angle + rotation) % 360 }
  if (shape.kind === 'circle') return { ...shape, center: transform(shape.center) }
  return { ...shape, vertices: shape.vertices.map((vertex) => ({ ...vertex, ...transform(vertex) })),
    ...(shape.kind === 'polygon' && shape.holes ? { holes: shape.holes.map(r => r.map(transform)) } : {}) }
}

export function selectionBounds(objects: readonly SceneObject[]): Bounds {
  return boundsOf(objects.flatMap((object) => {
    const { min, max } = objectBounds(object)
    return [min, max]
  }))
}

export function transformSelection(
  project: ProjectDocument,
  ids: readonly string[],
  delta: Point,
  rotation = 0,
): ProjectDocument {
  if ((!rotation && !delta.x && !delta.y) || ![delta.x, delta.y, rotation].every(Number.isFinite)) return project
  const selected = selectableObjects(project).filter(({ id }) => ids.includes(id))
  if (!selected.length) return project
  const selectedIds = new Set(selected.map(({ id }) => id))
  const { min, max } = selectionBounds(selected)
  const center = { x: min.x + (max.x - min.x) / 2, y: min.y + (max.y - min.y) / 2 }
  function transform(point: Point) {
    const rotated = rotation ? rotatePoint(point, center, rotation) : point
    return { x: rotated.x + delta.x, y: rotated.y + delta.y }
  }
  return {
    ...project,
    shapes: project.shapes.map((shape) => selectedIds.has(shape.id) ? transformObject(shape, transform, rotation) : shape),
  }
}

export function cloneObject(shape: SceneObject, offset: Point): SceneObject {
  const copy = transformObject(shape, (point) => ({ x: point.x + offset.x, y: point.y + offset.y }))
  const id = crypto.randomUUID()
  const style = { ...copy.style }
  const plant = copy.plant ? { ...copy.plant } : undefined
  const { groupId: _groupId, ...base } = copy
  void _groupId
  if (base.kind === 'polygon' || base.kind === 'line') {
    return { ...base, id, style, ...(plant ? { plant } : {}), vertices: base.vertices.map((point) => ({ ...point, id: crypto.randomUUID() })) }
  }
  return { ...base, id, style, ...(plant ? { plant } : {}) }
}

export function moveShapeInOrder(
  shapes: readonly SceneObject[],
  sourceId: string,
  targetId: string,
  position: 'before' | 'after',
): SceneObject[] {
  if (sourceId === targetId) return [...shapes]
  const sourceIndex = shapes.findIndex((shape) => shape.id === sourceId)
  if (sourceIndex < 0 || !shapes.some((shape) => shape.id === targetId)) return [...shapes]
  const moving = shapes[sourceIndex]
  const rest = shapes.filter((shape) => shape.id !== sourceId)
  const targetIndex = rest.findIndex((shape) => shape.id === targetId)
  const insertAt = position === 'after' ? targetIndex + 1 : targetIndex
  rest.splice(insertAt, 0, moving)
  return rest
}

export function shiftObjectOrder(shapes: readonly SceneObject[], id: string, direction: -1 | 1) {
  const index = shapes.findIndex((shape) => id === shape.id)
  if (index < 0) return [...shapes]
  const layerId = shapes[index].layerId
  for (let neighbour = index + direction; neighbour >= 0 && neighbour < shapes.length; neighbour += direction) {
    if (shapes[neighbour].layerId === layerId) {
      const updated = [...shapes]
      updated[index] = shapes[neighbour]
      updated[neighbour] = shapes[index]
      return updated
    }
  }
  return [...shapes]
}

export function moveObjectToLayerEdge(shapes: readonly SceneObject[], id: string, edge: 'front' | 'back') {
  const index = shapes.findIndex((shape) => id === shape.id)
  if (index < 0) return [...shapes]
  const layerId = shapes[index].layerId
  const layerIndices = shapes.reduce<number[]>((list, shape, i) => {
    if (shape.layerId === layerId) list.push(i)
    return list
  }, [])
  if (layerIndices.length < 2) return [...shapes]
  const targetPosition = edge === 'front' ? layerIndices[layerIndices.length - 1] : layerIndices[0]
  if (targetPosition === index) return [...shapes]
  const updated = [...shapes]
  const [removed] = updated.splice(index, 1)
  updated.splice(targetPosition, 0, removed)
  return updated
}

export function pointInShape(point: Point, shape: SceneObject): boolean {
  if (shape.kind === 'rectangle') {
    const local = shape.angle ? rotatePoint(point, shape.origin, -shape.angle) : point
    return local.x >= shape.origin.x
      && local.x <= shape.origin.x + shape.widthMm
      && local.y >= shape.origin.y
      && local.y <= shape.origin.y + shape.lengthMm
  }
  if (shape.kind === 'circle') {
    return distance(point, shape.center) <= shape.radiusMm
  }
  if (shape.kind === 'ellipse') {
    const local = shape.angle ? rotatePoint(point, shape.center, -shape.angle) : point
    return ((local.x - shape.center.x) / shape.radiusXMm) ** 2 + ((local.y - shape.center.y) / shape.radiusYMm) ** 2 <= 1
  }
  if (shape.kind === 'line') {
    const tolerance = Math.max(200, (shape.pathWidthMm ?? 0) / 2)
    return shapeEdges(shape).some((edge) => distance(point, projectToEdge(point, edge)) <= tolerance)
  }
  if (shape.kind === 'polygon' && shape.holes?.some(ring => pointInRing(point, ring))) return false
  const box = shapeBounds(shape)
  if (point.x < box.min.x || point.x > box.max.x || point.y < box.min.y || point.y > box.max.y) return false
  const points: Point[] = []
  for (const edge of shapeEdges(shape)) {
    if (edge.arc) {
      for (let i = 0; i < 16; i += 1) points.push(arcPoint(edge.arc, i / 16))
    } else {
      points.push(edge.start)
    }
  }
  let inside = false
  for (let i = 0, j = points.length - 1; i < points.length; j = i, i += 1) {
    const a = points[i]
    const b = points[j]
    const intersects = (a.y > point.y) !== (b.y > point.y)
      && point.x < (b.x - a.x) * (point.y - a.y) / (b.y - a.y) + a.x
    if (intersects) inside = !inside
  }
  return inside
}

export function findTopShapeAtPoint(
  shapes: readonly SceneObject[],
  selectable: ReadonlySet<string>,
  point: Point,
  preferredName?: string,
): SceneObject | undefined {
  const hits: SceneObject[] = []
  for (let i = shapes.length - 1; i >= 0; i -= 1) {
    const candidate = shapes[i]
    if (!selectable.has(candidate.id)) continue
    if (pointInShape(point, candidate)) hits.push(candidate)
  }
  if (!hits.length) return undefined
  const normalized = preferredName?.trim().toLowerCase()
  if (normalized) {
    const matched = hits.find((item) => item.name.trim().toLowerCase() === normalized)
    if (matched) return matched
  }
  return hits[0]
}
