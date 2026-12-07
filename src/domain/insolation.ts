import type { SceneObject } from './scene'
import type { Point } from './shapes'
import { arcPoint } from '../geometry/arcs'
import type { Bounds } from '../geometry/primitives'
import { cross, rectangleVertices, rotatePoint, shapeEdges } from '../geometry/primitives'

export type InsolationMode = 'off' | 'morning' | 'noon' | 'evening' | 'arc'
export type InsolationTimeMode = 'morning' | 'noon' | 'evening'

export interface InsolationPreset {
  id: InsolationMode
  label: string
  shortLabel: string
}

export const insolationPresets: readonly InsolationPreset[] = [
  { id: 'off', label: 'Выкл', shortLabel: 'Выкл' },
  { id: 'morning', label: 'Утро (9:00)', shortLabel: '9:00' },
  { id: 'noon', label: 'Полдень (13:00)', shortLabel: '13:00' },
  { id: 'evening', label: 'Вечер (18:00)', shortLabel: '18:00' },
  { id: 'arc', label: 'Дуга солнца', shortLabel: 'Дуга' },
]

const sunParameters: Record<InsolationTimeMode, { azimuthFromNorthDeg: number; shadowFactor: number; label: string }> = {
  morning: { azimuthFromNorthDeg: 120, shadowFactor: 1.4, label: '9:00' },
  noon: { azimuthFromNorthDeg: 180, shadowFactor: 0.7, label: '13:00' },
  evening: { azimuthFromNorthDeg: 255, shadowFactor: 1.8, label: '18:00' },
}

export interface SunVector {
  mode: InsolationTimeMode
  label: string
  azimuthDeg: number
  sunDir: Point
  shadowDir: Point
  shadowFactor: number
}

export function sunGeometry(northAngleDeg: number, mode: InsolationTimeMode): SunVector {
  const spec = sunParameters[mode]
  const azimuthDeg = ((northAngleDeg + spec.azimuthFromNorthDeg) % 360 + 360) % 360
  const rad = azimuthDeg * Math.PI / 180
  const sunDir = { x: Math.sin(rad), y: Math.cos(rad) }
  return {
    mode,
    label: spec.label,
    azimuthDeg,
    sunDir,
    shadowDir: { x: -sunDir.x, y: -sunDir.y },
    shadowFactor: spec.shadowFactor,
  }
}

export function objectShadowHeightMm(object: SceneObject): number {
  if (object.kind === 'line') return 0
  if (object.family === 'house') return 6000
  if (object.family === 'bath' || object.family === 'shed' || object.family === 'gazebo' || object.family === 'greenhouse') return 3200
  if (object.family === 'terrace') return 500
  if (object.family === 'tree') return 5000
  if (object.family === 'shrub') return 1500
  if (object.layerId === 'buildings') return 3000
  if (object.layerId === 'plants') return 2000
  return 0
}

function sampleObjectOutline(object: SceneObject): Point[] {
  if (object.kind === 'circle') {
    const pts: Point[] = []
    for (let i = 0; i < 24; i += 1) {
      const a = (i / 24) * Math.PI * 2
      pts.push({
        x: object.center.x + object.radiusMm * Math.cos(a),
        y: object.center.y + object.radiusMm * Math.sin(a),
      })
    }
    return pts
  }
  if (object.kind === 'ellipse') {
    const pts: Point[] = []
    for (let i = 0; i < 24; i += 1) {
      const a = (i / 24) * Math.PI * 2
      const local = {
        x: object.center.x + object.radiusXMm * Math.cos(a),
        y: object.center.y + object.radiusYMm * Math.sin(a),
      }
      pts.push(rotatePoint(local, object.center, object.angle))
    }
    return pts
  }
  if (object.kind === 'rectangle') {
    return rectangleVertices(object)
  }
  if (object.kind === 'polygon') {
    const pts: Point[] = []
    for (const edge of shapeEdges(object)) {
      if (edge.arc) {
        for (let i = 0; i < 12; i += 1) pts.push(arcPoint(edge.arc, i / 12))
      } else {
        pts.push(edge.start)
      }
    }
    return pts
  }
  return []
}

function convexHull(points: readonly Point[]): Point[] {
  if (points.length <= 3) return [...points]
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y)
  const lower: Point[] = []
  for (const p of sorted) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) {
      lower.pop()
    }
    lower.push(p)
  }
  const upper: Point[] = []
  for (let i = sorted.length - 1; i >= 0; i -= 1) {
    const p = sorted[i]
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) {
      upper.pop()
    }
    upper.push(p)
  }
  lower.pop()
  upper.pop()
  return [...lower, ...upper]
}

export function computeShadowPolygon(object: SceneObject, shadowVector: Point): Point[] | undefined {
  if (Math.hypot(shadowVector.x, shadowVector.y) < 1) return undefined
  const base = sampleObjectOutline(object)
  if (base.length < 3) return undefined
  const shifted = base.map((p) => ({ x: p.x + shadowVector.x, y: p.y + shadowVector.y }))
  const hull = convexHull([...base, ...shifted])
  return hull.length >= 3 ? hull : undefined
}

export interface SunRay {
  from: Point
  to: Point
}

export function computeSunRays(plotBounds: Bounds, sunDir: Point): SunRay[] {
  const cx = (plotBounds.min.x + plotBounds.max.x) / 2
  const cy = (plotBounds.min.y + plotBounds.max.y) / 2
  const span = Math.max(4000, Math.hypot(plotBounds.max.x - plotBounds.min.x, plotBounds.max.y - plotBounds.min.y))
  const perp = { x: -sunDir.y, y: sunDir.x }
  const outer = span * 0.72
  const inner = span * 0.42
  const offsets = [-span * 0.28, 0, span * 0.28]
  return offsets.map((offset) => ({
    from: { x: cx + perp.x * offset + sunDir.x * outer, y: cy + perp.y * offset + sunDir.y * outer },
    to: { x: cx + perp.x * offset + sunDir.x * inner, y: cy + perp.y * offset + sunDir.y * inner },
  }))
}

export interface SunArcData {
  arcPoints: Point[]
  markers: Array<{ mode: InsolationTimeMode; label: string; position: Point; rayEnd: Point }>
}

export function computeSunArc(plotBounds: Bounds, northAngleDeg: number): SunArcData {
  const cx = (plotBounds.min.x + plotBounds.max.x) / 2
  const cy = (plotBounds.min.y + plotBounds.max.y) / 2
  const radius = Math.hypot(plotBounds.max.x - plotBounds.min.x, plotBounds.max.y - plotBounds.min.y) * 0.56 + 2000
  const arcPoints: Point[] = []
  for (let deg = 65; deg <= 295; deg += 10) {
    const worldDeg = northAngleDeg + deg
    const rad = worldDeg * Math.PI / 180
    arcPoints.push({ x: cx + radius * Math.sin(rad), y: cy + radius * Math.cos(rad) })
  }
  const modes: InsolationTimeMode[] = ['morning', 'noon', 'evening']
  const markers = modes.map((mode) => {
    const sun = sunGeometry(northAngleDeg, mode)
    return {
      mode,
      label: sun.label,
      position: { x: cx + radius * sun.sunDir.x, y: cy + radius * sun.sunDir.y },
      rayEnd: { x: cx + (radius * 0.72) * sun.sunDir.x, y: cy + (radius * 0.72) * sun.sunDir.y },
    }
  })
  return { arcPoints, markers }
}
