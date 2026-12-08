import type { ViewPreset } from '../domain/views'
import type { RasterBackdrop } from '../domain/backdrop'
import { validatePlotSize } from '../domain/project'
import type { PlotStyle, ProjectDocument, SetbackSettings } from '../domain/project'
import type { Annotation, DimensionAnchor } from '../domain/annotations'
import { refreshAnchors } from '../domain/annotations'
import { defaultPrintSettings } from '../domain/printSettings'
import type { PrintSettings } from '../domain/printSettings'
import { createObject, defaultLayers, families, fixtureSymbols, layerNames, patterns, plantSymbols, strokeTypes } from '../domain/scene'
import type { Layer, LayerId, ObjectGroup, SceneObject, ShapeStyle } from '../domain/scene'
import type { Point, Shape, Vertex } from '../domain/shapes'
import { arcFromBend } from '../geometry/arcs'
import { contourIssue, distance, geometryToleranceMm, shapeBounds } from '../geometry/primitives'
import type { Result } from '../domain/units'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function isOrientation(value: unknown): value is 'portrait' | 'landscape' {
  return value === 'portrait' || value === 'landscape'
}

function readPrintSettings(value: unknown): PrintSettings | undefined {
  if (!isRecord(value)) return
  const { format, orientation, preferredOrientation, marginMm, denominator } = value
  if (format !== 'A4' && format !== 'A3') return
  if (orientation !== 'auto' && !isOrientation(orientation)) return
  if (!isOrientation(preferredOrientation) || !isFiniteNumber(marginMm) || marginMm < 0) return
  if (denominator !== null && (
    !isFiniteNumber(denominator) || !Number.isSafeInteger(denominator) || denominator <= 0
  )) return
  const { legend = defaultPrintSettings.legend, grid = false, north = false, northAngle = 0, monochrome = false } = value
  if (typeof legend !== 'boolean' || typeof grid !== 'boolean' || typeof north !== 'boolean'
    || !isFiniteNumber(northAngle) || typeof monochrome !== 'boolean') return
  const { legendPlacement, legendWidthMm } = value
  const legendPosition = value.legendPosition === undefined ? undefined : readPoint(value.legendPosition)
  const planOffset = value.planOffset === undefined ? undefined : readPoint(value.planOffset)
  if ((legendPlacement !== undefined && legendPlacement !== 'below' && legendPlacement !== 'free')
    || (legendWidthMm !== undefined && (!isFiniteNumber(legendWidthMm) || legendWidthMm < 30 || legendWidthMm > 1000))
    || (value.legendPosition !== undefined && !legendPosition)
    || (value.planOffset !== undefined && !planOffset)) return
  const { balance, stamp } = value
  if (balance !== undefined && typeof balance !== 'boolean') return
  if (stamp !== undefined && (!isRecord(stamp) || !['project', 'customer', 'date', 'sheet'].every(k => typeof stamp[k] === 'string' && (stamp[k] as string).length <= 200))) return
  return { ...(legendPlacement ? { legendPlacement } : {}), ...(legendPosition ? { legendPosition } : {}),
    ...(planOffset ? { planOffset } : {}), ...(legendWidthMm !== undefined ? { legendWidthMm } : {}), ...(balance !== undefined ? { balance } : {}), ...(stamp ? { stamp: stamp as PrintSettings['stamp'] } : {}), format, orientation, preferredOrientation, marginMm, denominator, legend, grid, north, northAngle, monochrome }
}

function readPoint(value: unknown): Point | undefined {
  if (!isRecord(value) || !isFiniteNumber(value.x) || !isFiniteNumber(value.y)) return
  return { x: value.x, y: value.y }
}

function readShape(value: unknown, ids: Set<string>, legacy: boolean): Shape | undefined {
  if (!isRecord(value) || typeof value.id !== 'string' || !value.id.trim() || ids.has(value.id)) return
  const { id, kind } = value
  ids.add(id)
  if (kind === 'rectangle') {
    const origin = readPoint(value.origin)
    const { widthMm, lengthMm } = value
    const angle = legacy ? 0 : value.angle
    if (!origin || !isFiniteNumber(widthMm) || !isFiniteNumber(lengthMm) || !isFiniteNumber(angle)
      || !validatePlotSize(widthMm, lengthMm).ok) return
    const shape = { id, kind, origin, widthMm, lengthMm, angle } as const
    const { min, max } = shapeBounds(shape)
    if (![min.x, min.y, max.x, max.y].every(Number.isFinite) || min.x === max.x || min.y === max.y) return
    return shape
  }
  if (legacy) return
  if (kind === 'circle') {
    const center = readPoint(value.center)
    const { radiusMm } = value
    if (!center || !isFiniteNumber(radiusMm) || radiusMm <= 0
      || ![center.x + radiusMm, center.y + radiusMm, center.x - radiusMm, center.y - radiusMm, radiusMm ** 2]
        .every(Number.isFinite)) return
    return { id, kind, center, radiusMm }
  }
  if (kind === 'ellipse') {
    const center = readPoint(value.center)
    const { radiusXMm, radiusYMm, angle = 0 } = value
    if (!center || !isFiniteNumber(radiusXMm) || !isFiniteNumber(radiusYMm) || !isFiniteNumber(angle)
      || radiusXMm <= 0 || radiusYMm <= 0
      || ![center.x + radiusXMm, center.x - radiusXMm, center.y + radiusYMm, center.y - radiusYMm, radiusXMm * radiusYMm]
        .every(Number.isFinite)) return
    return { id, kind, center, radiusXMm, radiusYMm, angle }
  }
  if ((kind !== 'polygon' && kind !== 'line') || !Array.isArray(value.vertices)) return
  const vertices: Vertex[] = []
  for (const vertex of value.vertices) {
    const point = readPoint(vertex)
    if (!point || !isRecord(vertex) || typeof vertex.id !== 'string' || !vertex.id.trim()
      || ids.has(vertex.id)) return
    const { bendMm, roundMm } = vertex
    if (bendMm !== undefined && !isFiniteNumber(bendMm)) return
    if (roundMm !== undefined && (kind === 'line' || !isFiniteNumber(roundMm) || roundMm < 0)) return
    ids.add(vertex.id)
    vertices.push({
      ...point, id: vertex.id, ...(bendMm === undefined ? {} : { bendMm }), ...(roundMm === undefined ? {} : { roundMm }),
    })
  }
  if (kind === 'polygon' ? contourIssue({ id, kind, vertices }) : vertices.length < 2 || vertices.some((vertex, index) => {
    if (index === 0) return false
    const prev = vertices[index - 1]
    const length = distance(vertex, prev)
    if (!Number.isFinite(length) || length <= geometryToleranceMm) return true
    if (prev.bendMm) {
      const arc = arcFromBend(prev, vertex, prev.bendMm)
      if (!arc || !Number.isFinite(arc.radius ** 2)) return true
    }
    return false
  })) return
  if (value.smooth !== undefined && typeof value.smooth !== 'boolean') return
  const smoothing = value.smooth ? { smooth: true } : {}
  if (kind === 'polygon' && value.holes !== undefined) {
    if (!Array.isArray(value.holes)) return
    const holes: Point[][] = []
    for (const raw of value.holes) {
      if (!Array.isArray(raw)) return
      const ring = raw.map(readPoint)
      if (ring.some(p => !p)) return
      holes.push(ring as Point[])
    }
    const shape = { id, kind: kind as 'polygon', vertices, holes, ...smoothing }
    if (contourIssue(shape)) return
    return shape
  }
  const shape = { id, kind: kind as 'polygon' | 'line', vertices, ...smoothing }
  if (kind === 'polygon' && contourIssue({ ...shape, kind })) return
  return shape
}

function readAnchor(value: unknown): DimensionAnchor | undefined {
  if (!isRecord(value)) return
  const point = readPoint(value.point)
  const { vertexId, lost } = value
  if (!point || (vertexId !== undefined && (typeof vertexId !== 'string' || !vertexId.trim()))
    || (lost !== undefined && typeof lost !== 'boolean')) return
  return { point, ...(vertexId === undefined ? {} : { vertexId }), ...(lost ? { lost } : {}) }
}

function readGroups(value: unknown, ids: Set<string>): ObjectGroup[] | undefined {
  if (value === undefined) return []
  if (!Array.isArray(value)) return
  const groups: ObjectGroup[] = []
  for (const item of value) {
    if (!isRecord(item) || typeof item.id !== 'string' || !item.id.trim() || ids.has(item.id)
      || typeof item.name !== 'string' || typeof item.visible !== 'boolean' || typeof item.locked !== 'boolean'
      || (item.collapsed !== undefined && typeof item.collapsed !== 'boolean')) return
    ids.add(item.id)
    groups.push({
      id: item.id,
      name: item.name,
      visible: item.visible,
      locked: item.locked,
      ...(item.collapsed ? { collapsed: true } : {}),
    })
  }
  return groups
}

function readAnnotations(entries: unknown, ids: Set<string>, groupIds: ReadonlySet<string>): Annotation[] | undefined {
  if (!Array.isArray(entries)) return
  const annotations: Annotation[] = []
  for (const item of entries) {
    if (!isRecord(item) || typeof item.id !== 'string' || !item.id.trim() || ids.has(item.id)) return
    const { visible, locked, groupId } = item
    if ((visible !== undefined && typeof visible !== 'boolean')
      || (locked !== undefined && typeof locked !== 'boolean')
      || (groupId !== undefined && (typeof groupId !== 'string' || !groupIds.has(groupId)))) return
    ids.add(item.id)
    const meta = {
      ...(visible === false ? { visible: false } : {}),
      ...(locked ? { locked: true } : {}),
      ...(groupId ? { groupId } : {}),
    }
    if (item.kind === 'dimension') {
      const first = readAnchor(item.first)
      const second = readAnchor(item.second)
      const { sizeMm } = item
      if (!first || !second || !isFiniteNumber(item.offsetMm)
        || (sizeMm !== undefined && (!isFiniteNumber(sizeMm) || sizeMm <= 0))) return
      annotations.push({ id: item.id, kind: item.kind, first, second, offsetMm: item.offsetMm,
        ...(sizeMm === undefined ? {} : { sizeMm }), ...meta })
    } else if (item.kind === 'text') {
      const position = readPoint(item.position)
      const leader = readPoint(item.leader)
      const textStyle = readTextTypography(item)
      if (!position || typeof item.text !== 'string' || !isFiniteNumber(item.sizeMm)
        || item.sizeMm <= 0 || !isFiniteNumber(item.angle) || (item.leader !== undefined && !leader) || !textStyle) return
      annotations.push({
        id: item.id, kind: item.kind, text: item.text, position, sizeMm: item.sizeMm, angle: item.angle,
        ...(leader ? { leader } : {}), ...textStyle, ...meta,
      })
    } else return
  }
  return annotations
}

function isTextFontFamily(value: unknown): value is 'sans' | 'serif' | 'mono' {
  return value === 'sans' || value === 'serif' || value === 'mono'
}

function readTextTypography(source: Record<string, unknown>) {
  const { color, fontFamily, bold, italic } = source
  if (color !== undefined && (typeof color !== 'string' || !/^#[0-9a-f]{6}$/iu.test(color))) return
  if (fontFamily !== undefined && !isTextFontFamily(fontFamily)) return
  if (bold !== undefined && typeof bold !== 'boolean') return
  if (italic !== undefined && typeof italic !== 'boolean') return
  return {
    ...(color ? { color } : {}),
    ...(fontFamily && fontFamily !== 'sans' ? { fontFamily } : {}),
    ...(bold ? { bold: true } : {}),
    ...(italic ? { italic: true } : {}),
  }
}

function isLayer(value: unknown): value is LayerId {
  return typeof value === 'string' && Object.hasOwn(layerNames, value)
}

function readStyle(value: unknown): ShapeStyle | undefined {
  if (!isRecord(value)) return
  const { fill, fillEnabled, opacity, pattern, stroke, strokeOpacity, strokeMm, strokeType } = value
  const fillPattern = patterns.find((allowed) => allowed === pattern)
  const borderType = strokeTypes.find((allowed) => allowed === strokeType)
  if (typeof fill !== 'string' || typeof stroke !== 'string'
    || (fillEnabled !== undefined && typeof fillEnabled !== 'boolean')
    || !/^#[0-9a-f]{6}$/iu.test(fill) || !/^#[0-9a-f]{6}$/iu.test(stroke)
    || !isFiniteNumber(opacity) || opacity < 0 || opacity > 1 || !fillPattern || !borderType
    || (strokeOpacity !== undefined && (!isFiniteNumber(strokeOpacity) || strokeOpacity < 0 || strokeOpacity > 1))
    || !isFiniteNumber(strokeMm) || strokeMm < 0 || strokeMm > 10) return
  return {
    fill, opacity, pattern: fillPattern, stroke, strokeMm, strokeType: borderType,
    ...(fillEnabled === false ? { fillEnabled: false } : {}),
    ...(strokeOpacity === undefined ? {} : { strokeOpacity }),
  }
}

function readPlotStyle(value: unknown): PlotStyle | undefined {
  if (!isRecord(value)) return
  const base = readStyle(value)
  if (!base || typeof value.fillEnabled !== 'boolean' || typeof value.printFill !== 'boolean') return
  return {
    fillEnabled: value.fillEnabled,
    fill: base.fill,
    opacity: base.opacity,
    pattern: base.pattern,
    stroke: base.stroke,
    strokeMm: base.strokeMm,
    strokeType: base.strokeType,
    printFill: value.printFill,
  }
}

function readLayers(value: unknown): Layer[] | undefined {
  if (!Array.isArray(value) || value.length !== Object.keys(layerNames).length) return
  const layers: Layer[] = []
  const ids = new Set<LayerId>()
  for (const layer of value) {
    if (!isRecord(layer) || !isLayer(layer.id) || ids.has(layer.id)
      || typeof layer.visible !== 'boolean' || typeof layer.locked !== 'boolean') return
    ids.add(layer.id)
    layers.push({ id: layer.id, visible: layer.visible, locked: layer.locked })
  }
  return layers
}

function readBackdrop(value: unknown): RasterBackdrop | undefined {
  if (!isRecord(value)) return
  const { dataUrl, widthPx, heightPx, mmPerPixel, angle, opacity, visible, locked } = value
  const origin = readPoint(value.origin)
  if (!origin || typeof dataUrl !== 'string' || !/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(dataUrl)
    || dataUrl.length > 30_000_000 || !isFiniteNumber(widthPx) || !isFiniteNumber(heightPx)
    || widthPx <= 0 || heightPx <= 0 || !isFiniteNumber(mmPerPixel) || mmPerPixel <= 0
    || !Number.isFinite(widthPx * heightPx * mmPerPixel ** 2) || !isFiniteNumber(angle)
    || !isFiniteNumber(opacity) || opacity < 0 || opacity > 1 || typeof visible !== 'boolean' || typeof locked !== 'boolean') return
  return { dataUrl, widthPx, heightPx, origin, mmPerPixel, angle, opacity, visible, locked }
}

function readSetbacks(value: unknown): SetbackSettings | undefined {
  if (!isRecord(value)) return
  const { enabled, houseMm, outbuildingMm, treeMm, shrubMm } = value
  if (typeof enabled !== 'boolean'
    || !isFiniteNumber(houseMm) || houseMm < 0
    || !isFiniteNumber(outbuildingMm) || outbuildingMm < 0
    || !isFiniteNumber(treeMm) || treeMm < 0
    || !isFiniteNumber(shrubMm) || shrubMm < 0) return
  return { enabled, houseMm, outbuildingMm, treeMm, shrubMm }
}

export function validateProject(value: unknown): Result<ProjectDocument> {
  if (!isRecord(value)) return { ok: false, error: 'Файл не содержит проект участка.' }
  const legacy = value.schemaVersion === 1
  const unstyled = value.schemaVersion === 2
  const previous = value.schemaVersion === 3
  if (!legacy && !unstyled && !previous && value.schemaVersion !== 4) {
    const version = isFiniteNumber(value.schemaVersion) ? ` ${value.schemaVersion}` : ''
    return { ok: false, error: `Версия формата${version} не поддерживается.` }
  }

  const { id, title, units } = value
  if (typeof id !== 'string' || !id.trim() || typeof title !== 'string' || units !== 'mm') {
    return { ok: false, error: 'Проверьте название, идентификатор и единицы проекта.' }
  }
  const ids = new Set([id])
  const plot = readShape(value.plot, ids, legacy)
  if (!plot || (plot.kind !== 'rectangle' && plot.kind !== 'polygon')) {
    return { ok: false, error: 'Граница участка недопустима. Проверьте геометрию и идентификаторы.' }
  }
  const layers = legacy || unstyled ? defaultLayers() : readLayers(value.layers)
  if (!layers) return { ok: false, error: 'Слои проекта недопустимы.' }
  const groups = legacy || unstyled || previous ? [] : readGroups(value.groups, ids)
  if (!groups) return { ok: false, error: 'Группы проекта недопустимы.' }
  const groupIds = new Set(groups.map((group) => group.id))
  function readObjects(entries: unknown, fromUnstyledVersion = false, allowGroups = true): SceneObject[] | undefined {
    if (!Array.isArray(entries)) return
    const objects: SceneObject[] = []
    for (const item of entries) {
      const shape = readShape(item, ids, false)
      if (!shape || !isRecord(item)) return
      if (fromUnstyledVersion) {
        objects.push(createObject(shape))
        continue
      }
      const style = readStyle(item.style)
      const { name, layerId, pathWidthMm, showLabel, showArea, showDimensions, labelLayout, visible, locked, groupId } = item
      const family = families.find((known) => known === (item.family ?? 'figure'))
      if (!style || !isLayer(layerId) || typeof name !== 'string' || !family
        || (showLabel !== undefined && typeof showLabel !== 'boolean')
        || (showArea !== undefined && typeof showArea !== 'boolean')
        || (showDimensions !== undefined && typeof showDimensions !== 'boolean')
        || (visible !== undefined && typeof visible !== 'boolean')
        || (locked !== undefined && typeof locked !== 'boolean')
        || (groupId !== undefined && (!allowGroups || typeof groupId !== 'string' || !groupIds.has(groupId)))) return
      const object: SceneObject = {
        ...shape, name, layerId, style, family,
        ...(showLabel ? { showLabel: true } : {}),
        ...(showArea ? { showArea: true } : {}),
        ...(showDimensions ? { showDimensions: true } : {}),
        ...(visible === false ? { visible: false } : {}),
        ...(locked ? { locked: true } : {}),
        ...(groupId ? { groupId } : {}),
      }
      if (labelLayout !== undefined) {
        if (!isRecord(labelLayout) || !isFiniteNumber(labelLayout.sizeMm) || labelLayout.sizeMm <= 0) return
        const offset = readPoint(labelLayout.offset)
        const textStyle = readTextTypography(labelLayout)
        if ((labelLayout.offset !== undefined && !offset) || !textStyle) return
        if (labelLayout.angle !== undefined && !isFiniteNumber(labelLayout.angle)) return
        object.labelLayout = {
          sizeMm: labelLayout.sizeMm,
          ...(offset ? { offset } : {}),
          ...(labelLayout.angle !== undefined && labelLayout.angle !== 0 ? { angle: labelLayout.angle } : {}),
          ...textStyle,
        }
      }
      if (family === 'path') {
        if (shape.kind !== 'line' || !isFiniteNumber(pathWidthMm) || pathWidthMm <= 0) return
        object.pathWidthMm = pathWidthMm
      }
      if (family === 'tree' || family === 'shrub') {
        if (shape.kind !== 'circle' || !isRecord(item.plant) || typeof item.plant.species !== 'string') return
        const plant = item.plant
        const symbol = plantSymbols.find((known) => known === plant.symbol)
        if (!symbol) return
        object.plant = { species: item.plant.species, symbol }
      }
      if (item.symbol !== undefined) {
        const symbol = fixtureSymbols.find(s => s === item.symbol)
        if (!symbol) return
        object.symbol = symbol
      }
      objects.push(object)
    }
    return objects
  }
  const shapes = legacy ? [] : readObjects(value.shapes, unstyled, true)
  const samples = value.samples === undefined ? [] : readObjects(value.samples, false, false)
  if (!shapes || !samples) return { ok: false, error: 'Проверьте геометрию, идентификаторы и оформление фигур.' }
  const printSettings = readPrintSettings(value.printSettings)
  if (!printSettings) return { ok: false, error: 'Параметры печати в файле недопустимы.' }
  const annotations = value.annotations === undefined ? [] : readAnnotations(value.annotations, ids, groupIds)
  if (!annotations) return { ok: false, error: 'Разметка листа недопустима.' }
  const plotStyle = value.plotStyle === undefined ? undefined : readPlotStyle(value.plotStyle)
  if (value.plotStyle !== undefined && !plotStyle) return { ok: false, error: 'Оформление участка недопустимо.' }
  const backdrop = value.backdrop === undefined ? undefined : readBackdrop(value.backdrop)
  if (value.backdrop !== undefined && !backdrop) return { ok: false, error: 'Параметры растровой подложки недопустимы.' }
  const setbacks = value.setbacks === undefined ? undefined : readSetbacks(value.setbacks)
  if (value.setbacks !== undefined && !setbacks) return { ok: false, error: 'Параметры контроля отступов недопустимы.' }
  let viewPresets: ViewPreset[] | undefined
  if (value.viewPresets !== undefined) {
    if (!Array.isArray(value.viewPresets)) return { ok: false, error: 'Пресеты видов недопустимы.' }
    const presetIds = new Set<string>()
    for (const entry of value.viewPresets) {
      if (!isRecord(entry) || typeof entry.id !== 'string' || !entry.id || presetIds.has(entry.id)
        || typeof entry.name !== 'string' || !entry.name.trim() || entry.name.length > 200
        || !['layers', 'groups', 'objects', 'annotations'].every(k => isRecord(entry[k]) && Object.values(entry[k]).every(v => typeof v === 'boolean'))
        || !Object.keys(entry.layers as object).every(isLayer)
        || (entry.backdrop !== undefined && typeof entry.backdrop !== 'boolean')) return { ok: false, error: 'Пресеты видов недопустимы.' }
      presetIds.add(entry.id)
    }
    viewPresets = value.viewPresets as ViewPreset[]
  }
  return { ok: true, value: refreshAnchors({ ...(viewPresets ? { viewPresets } : {}), ...(backdrop ? { backdrop } : {}), ...(setbacks ? { setbacks } : {}), schemaVersion: 4, id, title, units, printSettings, plot,
    ...(plotStyle ? { plotStyle } : {}), shapes, layers, groups, samples, annotations }) }
}

export function readProject(text: string): Result<ProjectDocument> {
  try {
    return validateProject(JSON.parse(text))
  } catch {
    return { ok: false, error: 'Файл проекта повреждён. Проверьте формат JSON.' }
  }
}

export function serializeProject(project: ProjectDocument): string {
  return `${JSON.stringify(project, null, 2)}\n`
}
