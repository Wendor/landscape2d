import type { PlotStyle, ProjectDocument } from '../domain/project'
import { visibleObjects } from '../domain/scene'
import type { SceneObject, ShapeStyle } from '../domain/scene'
import type { Line, Plot, Point, Polygon } from '../domain/shapes'
import { boundsOf, shapeBounds, shapeEdges, shapeVertices } from '../geometry/primitives'
import { splineSegments } from '../geometry/spline'

const thumbWidth = 120
const thumbHeight = 84
const thumbPad = 6

function n(value: number): string {
  return Number.isFinite(value) ? value.toFixed(1) : '0'
}

function esc(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}

function pathData(shape: Plot | Line | Polygon, sx: (x: number) => string, sy: (y: number) => string, scale: number): string {
  if (shape.kind === 'rectangle') {
    const pts = shapeVertices(shape)
    return `${pts.map((p, i) => `${i ? 'L' : 'M'}${sx(p.x)} ${sy(p.y)}`).join(' ')} Z`
  }
  if (shape.smooth) {
    const segments = splineSegments(shape.vertices, shape.kind === 'polygon')
    const cmds = segments.map((c, i) =>
      `${i ? '' : `M${sx(c.start.x)} ${sy(c.start.y)} `}C${sx(c.first.x)} ${sy(c.first.y)} ${sx(c.second.x)} ${sy(c.second.y)} ${sx(c.end.x)} ${sy(c.end.y)}`,
    )
    if (shape.kind === 'polygon') {
      cmds.push('Z')
      for (const ring of shape.holes ?? []) {
        if (ring.length) {
          cmds.push(`${ring.map((p, i) => `${i ? 'L' : 'M'}${sx(p.x)} ${sy(p.y)}`).join(' ')} Z`)
        }
      }
    }
    return cmds.join(' ')
  }
  const hasCurves = shape.kind === 'polygon'
    ? shape.vertices.some(({ bendMm, roundMm }) => bendMm || roundMm)
    : shape.vertices.slice(0, -1).some(({ bendMm }) => bendMm)
  if (hasCurves) {
    const edges = shapeEdges(shape)
    if (!edges.length) return ''
    const cmds = [`M${sx(edges[0].start.x)} ${sy(edges[0].start.y)}`, ...edges.map((edge) => {
      if (!edge.arc) return `L${sx(edge.end.x)} ${sy(edge.end.y)}`
      const r = n(edge.arc.radius * scale)
      return `A${r} ${r} 0 ${Number(Math.abs(edge.arc.sweep) > Math.PI)} ${Number(edge.arc.sweep < 0)} ${sx(edge.end.x)} ${sy(edge.end.y)}`
    })]
    if (shape.kind === 'polygon') {
      cmds.push('Z')
      for (const ring of shape.holes ?? []) {
        if (ring.length) {
          cmds.push(`${ring.map((p, i) => `${i ? 'L' : 'M'}${sx(p.x)} ${sy(p.y)}`).join(' ')} Z`)
        }
      }
    }
    return cmds.join(' ')
  }
  const pts = shape.vertices.map((p, i) => `${i ? 'L' : 'M'}${sx(p.x)} ${sy(p.y)}`).join(' ')
  if (shape.kind === 'line') return pts
  const holes = (shape.holes ?? []).filter((ring) => ring.length).map((ring) =>
    `${ring.map((p, i) => `${i ? 'L' : 'M'}${sx(p.x)} ${sy(p.y)}`).join(' ')} Z`,
  )
  return [`${pts} Z`, ...holes].join(' ')
}

function plotElement(plot: Plot, plotStyle: PlotStyle | undefined, sx: (x: number) => string, sy: (y: number) => string, scale: number): string {
  const fill = plotStyle ? (plotStyle.fillEnabled ? plotStyle.fill : 'none') : '#7ea77e'
  const fillOpacity = plotStyle ? (plotStyle.fillEnabled ? plotStyle.opacity : 0) : 0.25
  const stroke = plotStyle?.stroke ?? '#3d7158'
  const strokeWidth = plotStyle && plotStyle.strokeMm === 0 ? 0 : 1.2
  if (plot.kind === 'rectangle' && plot.angle === 0) {
    return `<rect x="${sx(plot.origin.x)}" y="${sy(plot.origin.y + plot.lengthMm)}" width="${n(plot.widthMm * scale)}" height="${n(plot.lengthMm * scale)}" fill="${esc(fill)}" fill-opacity="${fillOpacity}" stroke="${esc(stroke)}" stroke-width="${strokeWidth}"/>`
  }
  const d = pathData(plot, sx, sy, scale)
  return `<path d="${d}" fill-rule="evenodd" fill="${esc(fill)}" fill-opacity="${fillOpacity}" stroke="${esc(stroke)}" stroke-width="${strokeWidth}"/>`
}

function shapeAttrs(style: ShapeStyle, open = false): string {
  const fill = open || style.fillEnabled === false ? 'none' : style.fill
  const fillOpacity = open || style.fillEnabled === false ? 0 : style.opacity
  const strokeWidth = style.strokeMm === 0 ? 0 : Math.max(0.7, Math.min(2, style.strokeMm * 2.2))
  const strokeOpacity = style.strokeOpacity ?? 1
  return `fill="${esc(fill)}" fill-opacity="${fillOpacity}" stroke="${esc(style.stroke)}" stroke-opacity="${strokeOpacity}" stroke-width="${n(strokeWidth)}"`
}

function shapeElement(object: SceneObject, sx: (x: number) => string, sy: (y: number) => string, scale: number): string {
  if (object.kind === 'rectangle' && object.angle === 0) {
    return `<rect x="${sx(object.origin.x)}" y="${sy(object.origin.y + object.lengthMm)}" width="${n(object.widthMm * scale)}" height="${n(object.lengthMm * scale)}" ${shapeAttrs(object.style)}/>`
  }
  if (object.kind === 'circle') {
    return `<circle cx="${sx(object.center.x)}" cy="${sy(object.center.y)}" r="${n(Math.max(1.2, object.radiusMm * scale))}" ${shapeAttrs(object.style)}/>`
  }
  if (object.kind === 'ellipse') {
    const cx = sx(object.center.x)
    const cy = sy(object.center.y)
    const rotate = object.angle ? ` transform="rotate(${-object.angle} ${cx} ${cy})"` : ''
    return `<ellipse cx="${cx}" cy="${cy}" rx="${n(Math.max(1, object.radiusXMm * scale))}" ry="${n(Math.max(1, object.radiusYMm * scale))}"${rotate} ${shapeAttrs(object.style)}/>`
  }
  const d = pathData(object, sx, sy, scale)
  if (!d) return ''
  if (object.kind === 'line' && object.pathWidthMm) {
    const color = object.style.fillEnabled === false ? object.style.stroke : object.style.fill
    const opacity = object.style.fillEnabled === false ? (object.style.strokeOpacity ?? 1) : object.style.opacity
    const width = Math.max(1.4, object.pathWidthMm * scale)
    return `<path d="${d}" fill="none" stroke="${esc(color)}" stroke-opacity="${opacity}" stroke-width="${n(width)}" stroke-linecap="round" stroke-linejoin="round"/>`
  }
  if (object.kind === 'line') {
    return `<path d="${d}" ${shapeAttrs(object.style, true)} stroke-linecap="round" stroke-linejoin="round"/>`
  }
  return `<path d="${d}" fill-rule="evenodd" ${shapeAttrs(object.style)}/>`
}

export function renderProjectThumbnail(document: ProjectDocument): string {
  const objects = visibleObjects(document)
  const plotBounds = shapeBounds(document.plot)
  const points: Point[] = [plotBounds.min, plotBounds.max]
  for (const item of objects) {
    const box = shapeBounds(item)
    points.push(box.min, box.max)
  }
  const bounds = boundsOf(points)
  const spanX = Math.max(1, bounds.max.x - bounds.min.x)
  const spanY = Math.max(1, bounds.max.y - bounds.min.y)
  const scale = Math.min((thumbWidth - 2 * thumbPad) / spanX, (thumbHeight - 2 * thumbPad) / spanY)
  const offsetX = (thumbWidth - spanX * scale) / 2 - bounds.min.x * scale
  const offsetY = (thumbHeight - spanY * scale) / 2 + bounds.max.y * scale
  const sx = (x: number) => n(offsetX + x * scale)
  const sy = (y: number) => n(offsetY - y * scale)

  const parts = [
    plotElement(document.plot, document.plotStyle, sx, sy, scale),
    ...objects.map((object) => shapeElement(object, sx, sy, scale)),
  ].filter(Boolean)

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${thumbWidth} ${thumbHeight}">${parts.join('')}</svg>`
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}
