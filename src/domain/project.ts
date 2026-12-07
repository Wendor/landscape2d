import type { ViewPreset } from './views'
import type { RasterBackdrop } from './backdrop'
import type { Annotation } from './annotations'
import { defaultPrintSettings } from './printSettings'
import type { PrintSettings } from './printSettings'
import type { Plot, Rectangle } from './shapes'
import { defaultLayers } from './scene'
import type { Layer, ObjectGroup, SceneObject, ShapeStyle } from './scene'
import type { Result } from './units'
import { shapeMetrics } from '../geometry/primitives'

export type { Point } from './shapes'
export type RectangularPlot = Rectangle

export interface PlotStyle {
  fillEnabled: boolean
  fill: string
  opacity: number
  pattern: ShapeStyle['pattern']
  stroke: string
  strokeMm: number
  strokeType: ShapeStyle['strokeType']
  printFill: boolean
}

export const defaultPlotStyle: PlotStyle = {
  fillEnabled: true,
  fill: '#c7ddc0',
  opacity: 0.55,
  pattern: 'solid',
  stroke: '#286348',
  strokeMm: 0.35,
  strokeType: 'solid',
  printFill: false,
}

export const darkPlotStyle: PlotStyle = {
  ...defaultPlotStyle,
  fill: '#354739',
  opacity: 0.65,
  stroke: '#6ab07d',
}

export interface SetbackSettings {
  enabled: boolean
  houseMm: number
  outbuildingMm: number
  treeMm: number
  shrubMm: number
}

export const defaultSetbackSettings: SetbackSettings = {
  enabled: false,
  houseMm: 3000,
  outbuildingMm: 1000,
  treeMm: 4000,
  shrubMm: 1000,
}

export interface ProjectDocument {
  schemaVersion: 4
  id: string
  title: string
  units: 'mm'
  plot: Plot
  plotStyle?: PlotStyle
  backdrop?: RasterBackdrop
  shapes: SceneObject[]
  samples: SceneObject[]
  annotations: Annotation[]
  layers: Layer[]
  groups: ObjectGroup[]
  viewPresets?: ViewPreset[]
  setbacks?: SetbackSettings
  printSettings: PrintSettings
}

export function validatePlotSize(widthMm: number, lengthMm: number): Result<void> {
  if (!Number.isFinite(widthMm) || !Number.isFinite(lengthMm) || widthMm <= 0 || lengthMm <= 0) {
    return { ok: false, error: 'Ширина и длина должны быть больше нуля.' }
  }
  if (!Number.isFinite(widthMm * lengthMm) || !Number.isFinite(2 * (widthMm + lengthMm))) {
    return { ok: false, error: 'Размеры участка слишком велики.' }
  }
  return { ok: true, value: undefined }
}

export function createProject(widthMm: number, lengthMm: number): ProjectDocument & { plot: Rectangle } {
  const validation = validatePlotSize(widthMm, lengthMm)
  if (!validation.ok) throw new RangeError(validation.error)
  return {
    schemaVersion: 4,
    id: crypto.randomUUID(),
    title: 'План участка',
    units: 'mm',
    printSettings: { ...defaultPrintSettings },
    shapes: [],
    samples: [],
    annotations: [],
    layers: defaultLayers(),
    groups: [],
    plot: {
      id: crypto.randomUUID(),
      kind: 'rectangle',
      origin: { x: 0, y: 0 },
      widthMm,
      lengthMm,
      angle: 0,
    },
  }
}

export function setPlot(project: ProjectDocument, plot: Plot): ProjectDocument {
  return { ...project, plot: { ...plot, id: project.plot.id } }
}

export function resizePlot(
  project: ProjectDocument,
  widthMm: number,
  lengthMm: number,
): Result<ProjectDocument> {
  const validation = validatePlotSize(widthMm, lengthMm)
  if (!validation.ok) return validation
  if (project.plot.kind !== 'rectangle') return { ok: false, error: 'Участок задан по вершинам.' }
  return { ok: true, value: setPlot(project, { ...project.plot, widthMm, lengthMm }) }
}

export function rectangleMetrics(plot: Rectangle) {
  return shapeMetrics(plot)
}
