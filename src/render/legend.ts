import type { ProjectDocument } from '../domain/project'
import { visibleObjects } from '../domain/scene'
import type { SceneObject } from '../domain/scene'

export interface LegendEntry {
  exemplar: SceneObject
  species: string
  count: number
  code?: string
  objectIds: string[]
}

export function plantingLegend(project: ProjectDocument): LegendEntry[] {
  const groups = new Map<string, LegendEntry>()
  for (const object of visibleObjects(project)) {
    if (!object.plant) continue
    const { species, symbol } = object.plant
    const name = species.trim() || object.name
    const key = JSON.stringify([symbol, name])
    const match = groups.get(key)
    if (match) {
      match.count += 1
      match.objectIds.push(object.id)
    } else {
      groups.set(key, { exemplar: object, species: name, count: 1, objectIds: [object.id] })
    }
  }
  const entries = [...groups.values()]
  const symbolCounts = new Map<string, number>()
  for (const entry of entries) {
    const symbol = entry.exemplar.plant?.symbol ?? ''
    symbolCounts.set(symbol, (symbolCounts.get(symbol) ?? 0) + 1)
  }
  entries.forEach((entry, index) => {
    if ((symbolCounts.get(entry.exemplar.plant?.symbol ?? '') ?? 0) > 1) {
      const prefix = 'АБВГДЕЖЗИКЛМНОПРСТУФХЦЧШЭЮЯ'
      entry.code = `${prefix[index % prefix.length]}${index < prefix.length ? '' : Math.floor(index / prefix.length) + 1}`
    }
  })
  return entries
}
