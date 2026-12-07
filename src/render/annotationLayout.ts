import type { Annotation, TextFontFamily } from '../domain/annotations'
import { dimensionGeometry, dimensionTextSize } from '../domain/annotations'
import type { SceneObject } from '../domain/scene'
import type { Point, Shape } from '../domain/shapes'
import { formatMeasurement, formatMetres } from '../domain/units'
import { arcPoint } from '../geometry/arcs'
import { boundsOf, distance, rotatePoint, shapeBounds, shapeEdges, shapeMetrics, signedArea } from '../geometry/primitives'
import type { Bounds } from '../geometry/primitives'

export const automaticLabelSize = 2.8

export function labelFontStack(family?: TextFontFamily): string {
  if (family === 'serif') return "Georgia, 'Times New Roman', serif"
  if (family === 'mono') return "'SFMono-Regular', Menlo, Consolas, monospace"
  return "system-ui, -apple-system, 'Segoe UI', sans-serif"
}

export function objectLabelLines(shape: SceneObject): string[] {
  const name = shape.name.trim()
  return [
    ...(shape.showLabel && name ? [name] : []),
    ...(shape.showArea && shape.kind !== 'line' ? [`${formatMeasurement(shapeMetrics(shape).areaM2)} м²`] : []),
  ]
}

export function objectLabelPoint(shape: SceneObject): Point {
  const { min, max } = shapeBounds(shape)
  const offset = shape.labelLayout?.offset
  return { x: (min.x + max.x) / 2 + (offset?.x ?? 0), y: (min.y + max.y) / 2 + (offset?.y ?? 0) }
}

export function hasMeasurableEdges(shape: Shape): boolean {
  return shape.kind === 'rectangle' || shape.kind === 'polygon' || shape.kind === 'line'
}

export function edgeLabels(shape: Shape) {
  if (!hasMeasurableEdges(shape)) return []
  const edges = shapeEdges(shape)
  const sign = signedArea(edges.flatMap((edge) =>
    edge.arc ? [edge.start, arcPoint(edge.arc, .5)] : [edge.start],
  )) < 0 ? -1 : 1
  return edges.map((edge) => {
    const midpoint = edge.arc ? arcPoint(edge.arc, .5)
      : { x: (edge.start.x + edge.end.x) / 2, y: (edge.start.y + edge.end.y) / 2 }
    const length = edge.arc ? edge.arc.radius * Math.abs(edge.arc.sweep) : distance(edge.start, edge.end)
    const tangent = edge.arc
      ? {
          x: (edge.arc.center.y - midpoint.y) * Math.sign(edge.arc.sweep) / edge.arc.radius,
          y: (midpoint.x - edge.arc.center.x) * Math.sign(edge.arc.sweep) / edge.arc.radius,
        }
      : { x: (edge.end.x - edge.start.x) / length, y: (edge.end.y - edge.start.y) / length }
    const side = shape.kind === 'line' ? -1 : sign
    return { key: edge.id, midpoint, normal: { x: tangent.y * side, y: -tangent.x * side }, length, text: formatMetres(length) }
  }).filter(({ length }) => length > 0)
}

type Measure = (text: string, size: number) => number
type PlaceLabel = ReturnType<typeof createLabelPlacement>

export function annotationLabelSize(note: Annotation, scale: number, canvas = false) {
  const size = (note.kind === 'dimension' ? dimensionTextSize(note) : note.sizeMm) * scale
  return canvas ? Math.max(note.kind === 'dimension' ? 5 : 4, size) : size
}

export function dimensionLabelGap(size: number, canvas = false) {
  return canvas ? Math.max(4, size * .55) : size * .55
}

export function annotationLabelBounds(note: Annotation, locate: (point: Point) => Point,
  textScale: number, measure: Measure, canvas = false): Bounds {
  const size = annotationLabelSize(note, textScale, canvas)
  if (note.kind === 'dimension') {
    const { textAt, text } = dimensionGeometry(note)
    const point = locate(textAt)
    const width = measure(text, size)
    const baseline = point.y - dimensionLabelGap(size, canvas)
    return { min: { x: point.x - width / 2, y: baseline - size }, max: { x: point.x + width / 2, y: baseline + size * .24 } }
  }
  const point = locate(note.position)
  const lines = note.text.split('\n')
  const width = Math.max(...lines.map((line) => measure(line, size)))
  const top = point.y - size
  const bottom = point.y + ((lines.length - 1) * 1.25 + .24) * size
  return boundsOf([
    { x: point.x, y: top }, { x: point.x + width, y: top },
    { x: point.x + width, y: bottom }, { x: point.x, y: bottom },
  ].map((corner) => rotatePoint(corner, point, -note.angle)))
}

export function createLabelPlacement(reserved: Bounds[], measure: Measure) {
  return (point: Point, lines: string[], size: number, options?: { fixed?: boolean; keep?: boolean }): Point | undefined => {
    const halfWidth = Math.max(...lines.map((line) => measure(line, size))) / 2 + size * .2
    const halfHeight = lines.length * size * .65
    const dx = halfWidth + size
    const dy = halfHeight + size
    const offsets = [
      [0, 0], [0, -dy], [0, dy], [-dx, 0], [dx, 0],
      [-dx, -dy], [dx, -dy], [-dx, dy], [dx, dy], [0, -2 * dy], [0, 2 * dy],
    ]
    if (options?.keep && reserved.length) {
      const top = reserved.reduce((min, box) => Math.min(min, box.min.y), point.y)
      const bottom = reserved.reduce((max, box) => Math.max(max, box.max.y), point.y)
      const edge = point.y - top < bottom - point.y ? top - dy : bottom + dy
      offsets.push([0, edge - point.y])
    }
    for (const [x, y] of offsets) {
      const position = { x: point.x + x, y: point.y + y }
      const min = { x: position.x - halfWidth, y: position.y - halfHeight }
      const max = { x: position.x + halfWidth, y: position.y + halfHeight }
      if (options?.fixed || !reserved.some((box) =>
        min.x < box.max.x && max.x > box.min.x && min.y < box.max.y && max.y > box.min.y,
      )) {
        reserved.push({ min, max })
        return position
      }
    }
  }
}

export function placeObjectLabels(shapes: readonly SceneObject[], locate: (point: Point, id: string) => Point,
  fontSize: (shape: SceneObject) => number, place: PlaceLabel) {
  const labeled = shapes.filter((shape) => shape.showLabel || shape.showArea)
  const fixed = labeled.filter((shape) => shape.labelLayout?.offset)
  const automatic = labeled.filter((shape) => !shape.labelLayout?.offset)
  return [...fixed, ...automatic].flatMap((shape) => {
    const lines = objectLabelLines(shape)
    if (!lines.length) return []
    const size = fontSize(shape)
    const position = place(locate(objectLabelPoint(shape), shape.id), lines, size, {
      fixed: !!shape.labelLayout?.offset || !!shape.labelLayout?.angle, keep: true,
    })
    return position ? [{
      id: shape.id,
      position,
      size,
      lines,
      angle: shape.labelLayout?.angle ?? 0,
      ...(shape.labelLayout?.color ? { color: shape.labelLayout.color } : {}),
      ...(shape.labelLayout?.fontFamily && shape.labelLayout.fontFamily !== 'sans' ? { fontFamily: shape.labelLayout.fontFamily } : {}),
      ...(shape.labelLayout?.bold ? { bold: true } : {}),
      ...(shape.labelLayout?.italic ? { italic: true } : {}),
    }] : []
  })
}

export function placeEdgeLabel(label: ReturnType<typeof edgeLabels>[number], locate: (point: Point) => Point,
  size: number, place: PlaceLabel, keep = false) {
  const center = locate(label.midpoint)
  const gap = size * 1.15
  return place({ x: center.x + label.normal.x * gap, y: center.y - label.normal.y * gap }, [label.text], size, { keep })
}
