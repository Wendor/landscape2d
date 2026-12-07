import { expect, it } from 'vitest'
import { catalog, placeSample, resizeObject, saveSample } from '../src/catalog/catalog'
import { createProject } from '../src/domain/project'
import { readProject, serializeProject } from '../src/storage/format'

it('keeps copied plants independent and preserves the custom sample in the project file', () => {
  const tree = catalog.find(({ family }) => family === 'tree')!
  const first = placeSample(tree, { x: 2350, y: 1200 })
  const second = placeSample(tree, { x: 5000, y: 3000 })
  const updated = resizeObject(first, { diameterMm: 4000 })
  if (!updated.ok) throw new Error(updated.error)
  expect(updated.value).toMatchObject({ radiusMm: 2000, center: { x: 2350, y: 1200 } })
  expect(second).toMatchObject({ radiusMm: 1500, center: { x: 5000, y: 3000 } })
  expect(first.id).not.toBe(second.id)
  const project = {
    ...createProject(20_000, 30_000),
    shapes: [updated.value, second],
    samples: [saveSample(updated.value, 'Яблоня')],
  }
  expect(readProject(serializeProject(project))).toEqual({ ok: true, value: project })
})

it('changes the width of a path without moving any point on its axis', () => {
  const sample = catalog.find(({ family }) => family === 'path')!
  const path = placeSample(sample, { x: -250, y: 2700 })
  const changed = resizeObject(path, { pathWidthMm: 2100 })
  if (!changed.ok || path.kind !== 'line') throw new Error('test path')
  expect(changed.value).toMatchObject({ vertices: path.vertices, pathWidthMm: 2100 })
  expect(changed.value.id).toBe(path.id)
})
