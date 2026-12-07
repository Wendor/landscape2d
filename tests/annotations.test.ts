import { expect, it } from 'vitest'
import { createProject } from '../src/domain/project'
import { createObject } from '../src/domain/scene'
import { dimensionGeometry, refreshAnchors } from '../src/domain/annotations'
import { transformSelection } from '../src/editor/selection'
import { plantingLegend } from '../src/render/legend'
import { catalog, placeSample } from '../src/catalog/catalog'

it('updates a linked dimension on move and keeps the last point when an anchor is lost', () => {
  const house = createObject({
    id: 'house', kind: 'rectangle', origin: { x: 4000, y: 0 }, widthMm: 6000, lengthMm: 8000, angle: 0,
  }, 'buildings')
  const project = {
    ...createProject(20_000, 30_000), shapes: [house],
    annotations: [{
      id: 'd', kind: 'dimension' as const,
      first: { point: { x: 0, y: 0 } },
      second: { point: { x: 4000, y: 0 }, vertexId: 'house:v0' },
      offsetMm: -1000,
    }],
  }
  const moved = refreshAnchors(transformSelection(project, ['house'], { x: 2000, y: 0 }))
  const movedDimension = moved.annotations[0]
  if (movedDimension.kind !== 'dimension') throw new Error('test dimension')
  expect(dimensionGeometry(movedDimension).text).toBe('6 м')
  const removed = refreshAnchors({ ...moved, shapes: [] })
  const removedDimension = removed.annotations[0]
  if (removedDimension.kind !== 'dimension') throw new Error('test dimension')
  expect(dimensionGeometry(removedDimension).text).toBe('6 м')
  expect(removed.annotations[0]).toMatchObject({ second: { lost: true, point: { x: 6000, y: 0 } } })
})

it('counts only visible plants and distinguishes species with the same symbol', () => {
  const tree = catalog.find(({ family }) => family === 'tree')!
  const a = placeSample(tree, { x: 1000, y: 1000 })
  const b = placeSample(tree, { x: 2000, y: 3000 })
  const c = { ...placeSample(tree, { x: 4000, y: 4000 }), plant: { species: 'Яблоня', symbol: 'canopy' as const } }
  const project = { ...createProject(20_000, 30_000), shapes: [a, b, c] }
  const legend = plantingLegend(project)
  expect(legend.map(({ count }) => count)).toEqual([2, 1])
  expect(new Set(legend.map(({ code }) => code)).size).toBe(2)
  expect(plantingLegend({ ...project, layers: project.layers.map((layer) => ({ ...layer, visible: layer.id !== 'plants' })) }))
    .toEqual([])
})
