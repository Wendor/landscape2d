import { backdropPoint } from '../domain/backdrop'
import type { TextFontFamily } from '../domain/annotations'
import { dimensionGeometry, dimensionTextSize, notesLayerVisible, visibleAnnotations } from '../domain/annotations'
import type { ProjectDocument } from '../domain/project'
import { createObject, visibleObjects } from '../domain/scene'
import type { SceneObject, ShapeStyle } from '../domain/scene'
import type { Point } from '../domain/shapes'
import { arcCubicPieces, arcExtrema } from '../geometry/arcs'
import { boundsOf, rotatePoint, shapeBounds, shapeEdges } from '../geometry/primitives'
import type { Bounds } from '../geometry/primitives'
import { annotationLabelBounds, automaticLabelSize, createLabelPlacement, dimensionLabelGap, edgeLabels, placeEdgeLabel, placeObjectLabels } from '../render/annotationLayout'
import { splineSegments } from '../geometry/spline'
import { scallopedOutline, fixtureLines } from '../render/decorations'
import { plantLines } from '../render/plantSymbol'
import { plantingLegend } from '../render/legend'

export type MeasureText = (text: string, sizeMm: number) => number

export interface PaperLine {
  kind: 'line'
  start: Point
  end: Point
  width: number
  color?: string
}

export interface PaperText {
  kind: 'text'
  position: Point
  text: string
  size: number
  angle?: number
  color?: string
  fontFamily?: TextFontFamily
  bold?: boolean
  italic?: boolean
}

export interface PaperNode {
  point: Point
  controls?: [Point, Point]
}

export interface PaperPath {
  kind: 'path'
  nodes: PaperNode[]
  holes?: PaperNode[][]
  outline?: PaperNode[]
  closed: boolean
  bounds: Bounds
  style: ShapeStyle
  width?: number
}

export interface PaperImage {
  kind: 'image'
  dataUrl: string
  origin: Point
  width: number
  height: number
  angle: number
  opacity: number
  bounds: Bounds
}

export type PaperMark = PaperLine | PaperText | PaperPath | PaperImage
export const ink = '#24342d'
export const dimensionInk = '#425c65'

export function paperLine(start: Point, end: Point, width = .25, color = ink): PaperLine {
  return { kind: 'line', start, end, width, color }
}

export function paperText(
  text: string,
  position: Point,
  size = 3.2,
  options?: { angle?: number; color?: string; fontFamily?: TextFontFamily; bold?: boolean; italic?: boolean },
): PaperText {
  return { kind: 'text', text, position, size, ...options }
}

function paperStyle(style: ShapeStyle, monochrome: boolean) {
  return monochrome ? {
    ...style,
    fill: style.pattern === 'solid' ? '#e5e5e5' : '#f6f6f6',
    stroke: '#1e1e1e',
  } : style
}

export function paperPath(object: SceneObject, locate: (world: Point) => Point, denominator: number, monochrome = false): PaperPath {
  const shape = shapeBounds(object)
  const bounds = boundsOf([locate(shape.min), locate(shape.max)])
  let nodes: PaperNode[]
  if (object.kind === 'circle') {
    const arc = { center: object.center, radius: object.radiusMm, startAngle: 0, sweep: 2 * Math.PI }
    nodes = arcCubicPieces(arc).flatMap(({ from, to, first, second }, index) => [
      ...(index === 0 ? [{ point: locate(from) }] : []),
      { point: locate(to), controls: [locate(first), locate(second)] as [Point, Point] },
    ])
  } else if (object.kind === 'ellipse') {
    const { center, radiusXMm: rx, radiusYMm: ry, angle } = object
    const k = 4 / 3 * (Math.SQRT2 - 1)
    const at = (lx: number, ly: number) =>
      locate(rotatePoint({ x: center.x + lx, y: center.y + ly }, center, angle))
    nodes = [
      { point: at(rx, 0) },
      { point: at(0, ry), controls: [at(rx, ry * k), at(rx * k, ry)] },
      { point: at(-rx, 0), controls: [at(-rx * k, ry), at(-rx, ry * k)] },
      { point: at(0, -ry), controls: [at(-rx, -ry * k), at(-rx * k, -ry)] },
      { point: at(rx, 0), controls: [at(rx * k, -ry), at(rx, -ry * k)] },
    ]
  } else if ((object.kind === 'polygon' || object.kind === 'line') && object.smooth) {
    nodes = splineSegments(object.vertices, object.kind === 'polygon').flatMap((c, i): PaperNode[] => [
      ...(i === 0 ? [{ point: locate(c.start) }] : []),
      { point: locate(c.end), controls: [locate(c.first), locate(c.second)] },
    ])
  } else {
    nodes = shapeEdges(object).flatMap((edge, index): PaperNode[] => {
      const first = index === 0 ? [{ point: locate(edge.start) }] : []
      return [...first, ...(edge.arc
        ? arcCubicPieces(edge.arc).map((piece): PaperNode => ({
          point: locate(piece.to), controls: [locate(piece.first), locate(piece.second)],
        }))
        : [{ point: locate(edge.end) }])]
    })
  }
  return {
    kind: 'path', nodes,
    ...(object.style.strokeType === 'scalloped' ? { outline: scallopedOutline(object).map(p => ({ point: locate(p) })) } : {}),
    ...(object.kind === 'polygon' && object.holes?.length ? { holes: object.holes.map(r => r.map(p => ({ point: locate(p) }))) } : {}),
    closed: object.kind !== 'line', bounds, style: paperStyle(object.style, monochrome),
    width: object.pathWidthMm ? object.pathWidthMm / denominator : undefined,
  }
}

export function plantMarks(
  object: SceneObject,
  center: Point,
  radius: number,
  code: string | undefined,
  measure: MeasureText,
  monochrome: boolean,
): PaperMark[] {
  if (!object.plant) return []
  const color = monochrome ? '#232323' : object.style.stroke
  const lines = plantLines(center, radius, object.plant.symbol).map(({ start, end }) => paperLine(start, end, .16, color))
  if (!code) return lines
  const size = 2.4
  return [...lines, paperText(code, { x: center.x - measure(code, size) / 2, y: center.y - Math.max(radius, 1) - .55 }, size)]
}

export function planMarks(project: ProjectDocument, denominator: number, measure: MeasureText, monochrome: boolean) {
  const anchor = shapeBounds(project.plot).min
  const locate = (point: Point) => ({ x: (point.x - anchor.x) / denominator, y: (anchor.y - point.y) / denominator })
  const objects = visibleObjects(project)
  const marks: PaperMark[] = []
  const image = project.backdrop
  if (image?.visible) {
    const corners = [{ x: 0, y: 0 }, { x: image.widthPx, y: 0 }, { x: image.widthPx, y: image.heightPx }, { x: 0, y: image.heightPx }]
    marks.push({ kind: 'image', dataUrl: image.dataUrl, origin: locate(image.origin), width: image.widthPx * image.mmPerPixel / denominator,
      height: image.heightPx * image.mmPerPixel / denominator, angle: image.angle, opacity: image.opacity,
      bounds: boundsOf(corners.map(p => locate(backdropPoint(image, p)))) })
  }
  const codes = new Map(plantingLegend(project).flatMap((group) => group.objectIds.map((id) => [id, group.code] as const)))
  const color = monochrome ? '#242424' : dimensionInk

  if (project.layers.some((layer) => layer.id === 'site' && layer.visible)) {
    const plotStyle = project.plotStyle
    if (plotStyle?.fillEnabled && plotStyle.printFill) {
      const plotObject: SceneObject = {
        ...createObject(project.plot, 'site'),
        style: {
          fill: plotStyle.fill,
          fillEnabled: plotStyle.fillEnabled,
          opacity: plotStyle.opacity,
          pattern: plotStyle.pattern,
          stroke: plotStyle.stroke,
          strokeMm: plotStyle.strokeMm,
          strokeType: plotStyle.strokeType,
        },
      }
      marks.push(paperPath(plotObject, locate, denominator, monochrome))
    } else {
      const siteColor = !monochrome && plotStyle ? plotStyle.stroke : ink
      const siteWidth = plotStyle ? plotStyle.strokeMm : .35
      if (siteWidth > 0) {
        for (const edge of shapeEdges(project.plot)) {
          if (!edge.arc) {
            marks.push(paperLine(locate(edge.start), locate(edge.end), siteWidth, siteColor))
            continue
          }
          const pieces = arcCubicPieces(edge.arc)
          const bounds = boundsOf([edge.start, edge.end, ...arcExtrema(edge.arc)].map(locate))
          marks.push({
            kind: 'path', closed: false, bounds,
            nodes: [{ point: locate(edge.start) }, ...pieces.map((piece): PaperNode => ({
              point: locate(piece.to), controls: [locate(piece.first), locate(piece.second)],
            }))],
            style: {
              fill: '#ffffff', fillEnabled: false, opacity: 0, pattern: 'solid',
              stroke: siteColor, strokeMm: siteWidth, strokeType: plotStyle?.strokeType ?? 'solid',
            },
          })
        }
      }
    }
  }

  for (const object of objects) {
    marks.push(paperPath(object, locate, denominator, monochrome))
    marks.push(...fixtureLines(object).map(l => paperLine(locate(l.start), locate(l.end), .2, monochrome ? ink : object.style.stroke)))
    if (object.kind === 'circle' && object.plant) {
      marks.push(...plantMarks(object, locate(object.center), object.radiusMm / denominator, codes.get(object.id), measure, monochrome))
    }
  }

  if (notesLayerVisible(project)) {
    const notes = visibleAnnotations(project)
    const reserve = createLabelPlacement(notes.map((note) => annotationLabelBounds(note, locate, 1, measure)), measure)
    const fontSize = (object: SceneObject) => object.labelLayout?.sizeMm ?? automaticLabelSize
    for (const { lines, position, size, angle, color: labelColor, fontFamily, bold, italic } of placeObjectLabels(objects, locate, fontSize, reserve)) {
      lines.forEach((text, index) => {
        const basePos = {
          x: position.x - measure(text, size) / 2,
          y: position.y + (index - (lines.length - 1) / 2) * size * 1.2 + size * .35,
        }
        const styleOptions = {
          ...(angle ? { angle } : {}),
          ...(!monochrome && labelColor ? { color: labelColor } : {}),
          ...(fontFamily ? { fontFamily } : {}),
          ...(bold ? { bold: true } : {}),
          ...(italic ? { italic: true } : {}),
        }
        marks.push(paperText(
          text,
          angle ? rotatePoint(basePos, position, -angle) : basePos,
          size,
          Object.keys(styleOptions).length ? styleOptions : undefined,
        ))
      })
    }
    for (const object of objects) {
      if (!object.showDimensions) continue
      const size = fontSize(object)
      for (const label of edgeLabels(object)) {
        const position = placeEdgeLabel(label, locate, size, reserve, true)
        if (position) {
          marks.push(paperText(label.text, {
            x: position.x - measure(label.text, size) / 2, y: position.y + size * .35,
          }, size, { color }))
        }
      }
    }
    for (const note of notes) {
      if (note.kind === 'dimension') {
        const { lines, start, end, textAt, text, broken } = dimensionGeometry(note)
        const style = broken ? '#a3362b' : color
        marks.push(...lines.map((line) => paperLine(locate(line.start), locate(line.end), .19, style)))
        for (const point of [start, end]) {
          const tick = locate(point)
          marks.push(paperLine({ x: tick.x - .8, y: tick.y + .8 }, { x: tick.x + .8, y: tick.y - .8 }, .22, style))
        }
        const label = locate(textAt)
        const size = dimensionTextSize(note)
        marks.push(paperText(text, { x: label.x - measure(text, size) / 2, y: label.y - dimensionLabelGap(size) }, size, { color: style }))
        continue
      }
      const position = locate(note.position)
      if (note.leader) {
        const tip = locate(note.leader)
        const labelWidth = measure(note.text.split('\n')[0], note.sizeMm)
        const toRight = rotatePoint({ x: position.x + labelWidth + 1, y: position.y - 1 }, position, -note.angle)
        const toLeft = rotatePoint({ x: position.x - 1, y: position.y - 1 }, position, -note.angle)
        const shorter = (point: Point) => Math.hypot(tip.x - point.x, tip.y - point.y)
        marks.push(paperLine(tip, shorter(toRight) < shorter(toLeft) ? toRight : toLeft, .19, color))
        marks.push(paperLine({ x: tip.x - .45, y: tip.y }, { x: tip.x + .45, y: tip.y }, .38, color))
      }
      note.text.split('\n').forEach((text, index) => {
        const positionOnLine = { x: position.x, y: position.y + index * note.sizeMm * 1.25 }
        marks.push(paperText(text, rotatePoint(positionOnLine, position, -note.angle), note.sizeMm, {
          angle: note.angle,
          ...(!monochrome && note.color ? { color: note.color } : {}),
          ...(note.fontFamily ? { fontFamily: note.fontFamily } : {}),
          ...(note.bold ? { bold: true } : {}),
          ...(note.italic ? { italic: true } : {}),
        }))
      })
    }
  }
  return marks
}

export function markBounds(mark: PaperMark, measure: MeasureText): Bounds {
  if (mark.kind === 'image') return mark.bounds
  if (mark.kind === 'text') {
    const { position, size, angle } = mark
    const width = measure(mark.text, size)
    return boundsOf([
      position, { x: position.x + width, y: position.y },
      { x: position.x, y: position.y - size },
      { x: position.x + width, y: position.y - size },
      { x: position.x + width, y: position.y + .24 * size },
    ].map((point) => angle ? rotatePoint(point, position, -angle) : point))
  }
  const { min, max } = mark.kind === 'path' ? mark.bounds : boundsOf([mark.start, mark.end])
  const pad = (mark.kind === 'path' ? (mark.width ?? 0) + mark.style.strokeMm : mark.width) / 2
  return { min: { x: min.x - pad, y: min.y - pad }, max: { x: max.x + pad, y: max.y + pad } }
}

export function offsetMark(mark: PaperMark, x: number, y: number): PaperMark {
  const shift = (point: Point) => ({ x: point.x + x, y: point.y + y })
  if (mark.kind === 'image') return { ...mark, origin: shift(mark.origin), bounds: { min: shift(mark.bounds.min), max: shift(mark.bounds.max) } }
  if (mark.kind === 'line') return { ...mark, start: shift(mark.start), end: shift(mark.end) }
  if (mark.kind === 'text') return { ...mark, position: shift(mark.position) }
  return {
    ...mark, bounds: { min: shift(mark.bounds.min), max: shift(mark.bounds.max) },
    ...(mark.outline ? { outline: mark.outline.map(n => ({ ...n, point: shift(n.point) })) } : {}),
    ...(mark.holes ? { holes: mark.holes.map(r => r.map(n => ({ ...n, point: shift(n.point) }))) } : {}),
    nodes: mark.nodes.map(({ point, controls }) => ({
      point: shift(point), controls: controls && [shift(controls[0]), shift(controls[1])],
    })),
  }
}

export function pathData(mark: PaperPath): string {
  const holes = (mark.holes ?? []).map(nodes => pathData({ ...mark, nodes, holes: undefined })).join(' ')
  return mark.nodes.map(({ point, controls }, index) => {
    if (controls) return `C ${controls[0].x} ${controls[0].y} ${controls[1].x} ${controls[1].y} ${point.x} ${point.y}`
    return `${index === 0 ? 'M' : 'L'} ${point.x} ${point.y}`
  }).join(' ') + (mark.closed ? ' Z' : '') + (holes ? ` ${holes}` : '')
}

export const printDash = { solid: [], dashed: [1.35, 1], dotted: [.25, .75], scalloped: [] }

export function hatches(path: PaperPath): PaperLine[] {
  if (!path.closed || path.style.fillEnabled === false || path.style.pattern === 'solid' || path.style.opacity <= 0) return []
  const marks: PaperLine[] = []
  const { min, max } = path.bounds
  const { pattern, stroke } = path.style
  const height = max.y - min.y
  const step = Math.max(3, (max.x - min.x) / 100, height / 100)
  function mark(x1: number, y1: number, x2: number, y2: number, width = .14) {
    marks.push(paperLine({ x: x1, y: y1 }, { x: x2, y: y2 }, width, stroke))
  }
  if (pattern === 'diagonal' || pattern === 'cross' || pattern === 'diamonds') {
    for (let x = min.x - height; x <= max.x + height; x += step * Math.SQRT2) {
      mark(x, max.y, x + height, min.y)
      if (pattern === 'cross' || pattern === 'diamonds') mark(x, min.y, x + height, max.y)
    }
  } else if (pattern === 'boardsH' || pattern === 'boardsV') {
    if (pattern === 'boardsH') for (let y = min.y; y <= max.y; y += step / 2) mark(min.x, y, max.x, y)
    else for (let x = min.x; x <= max.x; x += step / 2) mark(x, min.y, x, max.y)
  } else if (pattern === 'dots') {
    for (let x = min.x + 1; x <= max.x; x += step) {
      for (let y = min.y + 1; y <= max.y; y += step) mark(x, y, x + .24, y, .35)
    }
  } else {
    for (let y = min.y; y <= max.y; y += step) mark(min.x, y, max.x, y)
    if (pattern === 'grid') {
      for (let x = min.x; x <= max.x; x += step) mark(x, min.y, x, max.y)
    } else {
      for (let y = min.y, row = 0; y <= max.y; y += step, row += 1) {
        for (let x = min.x + (row % 2) * step; x <= max.x; x += step * 2) mark(x, y, x, Math.min(y + step, max.y))
      }
    }
  }
  return marks
}
