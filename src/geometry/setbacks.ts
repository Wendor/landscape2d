import { defaultSetbackSettings } from '../domain/project'
import type { ProjectDocument, SetbackSettings } from '../domain/project'
import { visibleObjects } from '../domain/scene'
import type { SceneObject } from '../domain/scene'
import type { Plot, Point } from '../domain/shapes'
import { pointInShape } from '../editor/selection'
import { arcPoint } from './arcs'
import { offsetPlot } from './offset'
import { distance, projectToEdge, rectangleVertices, rotatePoint, shapeEdges, shapeVertices } from './primitives'

export type SetbackCategory = 'house' | 'outbuilding' | 'tree' | 'shrub'

export const setbackCategoryLabels: Record<SetbackCategory, string> = {
  house: 'Жилой дом',
  outbuilding: 'Хозпостройка',
  tree: 'Высокое дерево',
  shrub: 'Кустарник',
}

export interface SetbackZone {
  distanceMm: number
  label: string
  shape: SceneObject
}

export interface SetbackViolation {
  objectId: string
  name: string
  category: SetbackCategory
  categoryLabel: string
  actualMm: number
  requiredMm: number
}

export interface SetbackEvaluation {
  enabled: boolean
  zones: SetbackZone[]
  violations: SetbackViolation[]
}

export function setbackCategory(object: SceneObject): SetbackCategory | undefined {
  if (object.kind === 'line') return undefined
  if (object.family === 'house') return 'house'
  if (object.family === 'shed' || object.family === 'bath' || object.family === 'gazebo' || object.family === 'greenhouse') {
    return 'outbuilding'
  }
  if (object.family === 'tree') return 'tree'
  if (object.family === 'shrub') return 'shrub'
  return undefined
}

export function requiredSetbackMm(category: SetbackCategory, settings: SetbackSettings): number {
  if (category === 'house') return settings.houseMm
  if (category === 'outbuilding') return settings.outbuildingMm
  if (category === 'tree') return settings.treeMm
  return settings.shrubMm
}

function minDistanceToPlotEdges(point: Point, plotEdges: ReturnType<typeof shapeEdges>): number {
  let best = Infinity
  for (const edge of plotEdges) {
    const projected = projectToEdge(point, edge)
    best = Math.min(best, distance(point, projected))
  }
  return best
}

function sampleClosedContourPoints(object: SceneObject): Point[] {
  if (object.kind === 'rectangle') {
    const verts = rectangleVertices(object)
    const pts: Point[] = []
    for (let i = 0; i < verts.length; i += 1) {
      const a = verts[i]
      const b = verts[(i + 1) % verts.length]
      const len = distance(a, b)
      const steps = Math.max(4, Math.ceil(len / 500))
      for (let s = 0; s < steps; s += 1) {
        const t = s / steps
        pts.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t })
      }
    }
    return pts
  }
  if (object.kind === 'ellipse') {
    const pts: Point[] = []
    for (let i = 0; i < 36; i += 1) {
      const a = (i / 36) * Math.PI * 2
      const local = {
        x: object.center.x + object.radiusXMm * Math.cos(a),
        y: object.center.y + object.radiusYMm * Math.sin(a),
      }
      pts.push(rotatePoint(local, object.center, object.angle))
    }
    return pts
  }
  if (object.kind === 'polygon') {
    const pts: Point[] = []
    for (const edge of shapeEdges(object)) {
      if (edge.arc) {
        for (let i = 0; i < 16; i += 1) pts.push(arcPoint(edge.arc, i / 16))
      } else {
        const len = distance(edge.start, edge.end)
        const steps = Math.max(4, Math.ceil(len / 500))
        for (let s = 0; s < steps; s += 1) {
          const t = s / steps
          pts.push({
            x: edge.start.x + (edge.end.x - edge.start.x) * t,
            y: edge.start.y + (edge.end.y - edge.start.y) * t,
          })
        }
      }
    }
    return pts
  }
  return []
}

function isPointInsideOrOnPlot(point: Point, plotAsObject: SceneObject, plotEdges: ReturnType<typeof shapeEdges>): {
  inside: boolean
  edgeDistance: number
} {
  const edgeDistance = minDistanceToPlotEdges(point, plotEdges)
  if (edgeDistance <= 0.5) return { inside: true, edgeDistance: 0 }
  return { inside: pointInShape(point, plotAsObject), edgeDistance }
}

export function distanceToPlotBoundaryMm(plot: Plot, object: SceneObject): number {
  const plotEdges = shapeEdges(plot)
  const plotAsObject = plot as SceneObject

  if (object.kind === 'circle') {
    const check = isPointInsideOrOnPlot(object.center, plotAsObject, plotEdges)
    return check.inside ? check.edgeDistance - object.radiusMm : -check.edgeDistance - object.radiusMm
  }

  const pts = sampleClosedContourPoints(object)
  if (!pts.length) return 0

  let minInsideDist = Infinity
  let maxOutsideDist = 0
  let anyOutside = false

  for (const pt of pts) {
    const check = isPointInsideOrOnPlot(pt, plotAsObject, plotEdges)
    if (!check.inside) {
      anyOutside = true
      maxOutsideDist = Math.max(maxOutsideDist, check.edgeDistance)
    } else {
      minInsideDist = Math.min(minInsideDist, check.edgeDistance)
    }
  }

  if (anyOutside) return -maxOutsideDist

  const objEdges = shapeEdges(object)
  if (objEdges.length) {
    for (const pv of shapeVertices(plot)) {
      if (pointInShape(pv, object)) return -1
      for (const edge of objEdges) {
        const projected = projectToEdge(pv, edge)
        minInsideDist = Math.min(minInsideDist, distance(pv, projected))
      }
    }
  }

  return Number.isFinite(minInsideDist) ? minInsideDist : 0
}

export function buildSetbackZones(plot: Plot, settings: SetbackSettings): SetbackZone[] {
  const entries: Array<{ distanceMm: number; label: string }> = [
    { distanceMm: settings.houseMm, label: 'дом' },
    { distanceMm: settings.outbuildingMm, label: 'хозпостройки' },
    { distanceMm: settings.treeMm, label: 'деревья' },
    { distanceMm: settings.shrubMm, label: 'кустарники' },
  ]
  const grouped = new Map<number, string[]>()
  for (const entry of entries) {
    if (!Number.isFinite(entry.distanceMm) || entry.distanceMm <= 0) continue
    const list = grouped.get(entry.distanceMm) ?? []
    list.push(entry.label)
    grouped.set(entry.distanceMm, list)
  }

  const zones: SetbackZone[] = []
  for (const [distanceMm, labels] of [...grouped.entries()].sort((a, b) => a[0] - b[0])) {
    const offset = offsetPlot(plot, -distanceMm)
    if (!offset.ok) continue
    const metres = `${(distanceMm / 1000).toFixed(1).replace(/\.0$/u, '').replace('.', ',')} м`
    zones.push({
      distanceMm,
      label: `${metres} (${labels.join(', ')})`,
      shape: offset.value,
    })
  }
  return zones
}

export function evaluateSetbacks(project: ProjectDocument): SetbackEvaluation {
  const settings = project.setbacks ?? defaultSetbackSettings
  if (!settings.enabled) {
    return { enabled: false, zones: [], violations: [] }
  }
  const zones = buildSetbackZones(project.plot, settings)
  const violations: SetbackViolation[] = []
  for (const object of visibleObjects(project)) {
    const category = setbackCategory(object)
    if (!category) continue
    const requiredMm = requiredSetbackMm(category, settings)
    if (requiredMm <= 0) continue
    const rawDist = distanceToPlotBoundaryMm(project.plot, object)
    if (rawDist < requiredMm - 1) {
      violations.push({
        objectId: object.id,
        name: object.name,
        category,
        categoryLabel: setbackCategoryLabels[category],
        actualMm: Math.max(0, rawDist),
        requiredMm,
      })
    }
  }
  return { enabled: true, zones, violations }
}
