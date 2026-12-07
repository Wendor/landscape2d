export type PaperFormat = 'A4' | 'A3'
export type Orientation = 'portrait' | 'landscape'

export interface PrintSettings {
  format: PaperFormat
  orientation: Orientation | 'auto'
  preferredOrientation: Orientation
  marginMm: number
  denominator: number | null
  legend: boolean
  grid: boolean
  north: boolean
  northAngle: number
  balance?: boolean
  stamp?: { project: string; customer: string; date: string; sheet: string }
  monochrome: boolean
}

export const defaultPrintSettings: PrintSettings = {
  format: 'A4',
  orientation: 'auto',
  preferredOrientation: 'portrait',
  marginMm: 10,
  denominator: null,
  legend: true,
  grid: false,
  north: false,
  northAngle: 0,
  monochrome: false,
}
