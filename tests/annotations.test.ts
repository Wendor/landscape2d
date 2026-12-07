import { expect, it } from 'vitest'
import { createProject } from '../src/domain/project'
import { createObject } from '../src/domain/scene'
import { dimensionGeometry, refreshAnchors, shiftAnnotation } from '../src/domain/annotations'
import type { Dimension } from '../src/domain/annotations'
import { transformSelection } from '../src/editor/selection'
import { plantingLegend } from '../src/render/legend'
import { catalog, placeSample } from '../src/catalog/catalog'
import { planMarks } from '../src/print/scene'
import { readProject, serializeProject } from '../src/storage/format'
import { annotationLabelBounds } from '../src/render/annotationLayout'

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

it('preserves attached label settings, places overlapping automatic text and honors the notes layer in print', () => {
  const project = createProject(20_000, 30_000)
  const box = createObject({
    id: 'box', kind: 'rectangle', origin: { x: 4000, y: 4000 }, widthMm: 5000, lengthMm: 5000, angle: 0,
  })
  project.shapes = [
    { ...box, name: 'Площадка', showLabel: true, showDimensions: true, labelLayout: { sizeMm: 4, offset: { x: 1000, y: 0 } } },
    { ...box, id: 'second', name: 'Площадка 2', showLabel: true, labelLayout: { sizeMm: 4 } },
  ]
  const parsed = readProject(serializeProject(project))
  expect(parsed.ok).toBe(true)
  if (!parsed.ok) return
  expect(parsed.value.shapes[0]).toMatchObject({
    showDimensions: true, labelLayout: { sizeMm: 4, offset: { x: 1000, y: 0 } },
  })
  const measure = (text: string, size: number) => text.length * size / 2
  const marks = planMarks(parsed.value, 200, measure, false).filter((mark) => mark.kind === 'text')
  const first = marks.find(({ text }) => text === 'Площадка')
  const second = marks.find(({ text }) => text === 'Площадка 2')
  expect(first).toMatchObject({ size: 4, position: { x: 29.5 } })
  expect(first?.position.y).not.toBe(second?.position.y)
  expect(marks.filter(({ text }) => text === '5 м')).toHaveLength(4)
  const hidden = { ...parsed.value, layers: parsed.value.layers.map((layer) =>
    layer.id === 'notes' ? { ...layer, visible: false } : layer,
  ) }
  expect(planMarks(hidden, 200, measure, false).filter((mark) => mark.kind === 'text')).toHaveLength(0)
})

it('reserves the actual minimum size of a dragged dimension label at overview zoom', () => {
  const dimension: Dimension = {
    id: 'dimension', kind: 'dimension', offsetMm: 0,
    first: { point: { x: 0, y: 0 } },
    second: { point: { x: 1000, y: 0 } },
  }
  const moved = shiftAnnotation(dimension, { x: 20, y: 30 }, 'offset')
  const bounds = annotationLabelBounds(moved, (point) => point, .1, (_, size) => size * 2, true)
  expect(bounds.min).toEqual({ x: 495, y: 21 })
  expect(bounds.max).toEqual({ x: 505, y: 27.2 })
})
