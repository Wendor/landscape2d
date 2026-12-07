import type { ProjectDocument } from './project'
import type { ObjectFamily } from './scene'
import { shapeMetrics } from '../geometry/primitives'
import { pathFootprint } from '../geometry/pathFootprint'
import { signedArea } from '../geometry/primitives'

export interface BalanceRow {
  id: string
  name: string
  family: ObjectFamily
  areaM2: number
  percent: number
  lengthM: number
  count: number
}

export function territoryBalance(project: ProjectDocument) {
  const plotAreaM2 = shapeMetrics(project.plot).areaM2
  const objects: BalanceRow[] = project.shapes.map(s => {
    const metrics = shapeMetrics(s)
    const plant = !!s.plant
    const areaM2 = plant ? 0 : s.kind === 'line' && s.pathWidthMm
      ? pathFootprint(s, s.pathWidthMm).reduce((sum, r, i) => sum + (i ? -1 : 1) * Math.abs(signedArea(r)), 0) / 1e6
      : metrics.areaM2
    return { id: s.id, name: s.name, family: s.family, areaM2,
      percent: plotAreaM2 ? areaM2 / plotAreaM2 * 100 : 0,
      lengthM: s.kind === 'line' ? metrics.perimeterMm / 1000 : 0, count: 1 }
  })
  const grouped = new Map<ObjectFamily, BalanceRow>()
  for (const row of objects) {
    const current = grouped.get(row.family)
    if (!current) grouped.set(row.family, { ...row, id: row.family })
    else { current.areaM2 += row.areaM2; current.percent += row.percent; current.lengthM += row.lengthM; current.count++ }
  }
  return { plotAreaM2, rows: [...grouped.values()], objects, plantCount: project.shapes.filter(s => s.plant).length }
}
