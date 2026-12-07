import { expect, it } from 'vitest'
import { triangulate } from '../src/geometry/triangulation'
import { captureView, applyView } from '../src/domain/views'
import { createObject } from '../src/domain/scene'
import { createProject } from '../src/domain/project'
import { readProject, serializeProject } from '../src/storage/format'
import { buildSheet } from '../src/print/layout'

it('finds both intersections, tangent and rejects impossible measurements', () => {
  expect(triangulate({ x: 0, y: 0 }, { x: 6000, y: 0 }, 5000, 5000)).toEqual({ ok: true, value: [{ x: 3000, y: 4000 }, { x: 3000, y: -4000 }] })
  expect(triangulate({ x: 0, y: 0 }, { x: 6000, y: 0 }, 3000, 3000)).toEqual({ ok: true, value: [{ x: 3000, y: 0 }] })
  for (const [a, b] of [[1000, 1000], [10000, 1000], [NaN, 5000], [-1, 5000]]) expect(triangulate({ x: 0, y: 0 }, { x: 6000, y: 0 }, a!, b!).ok).toBe(false)
  expect(triangulate({ x: 0, y: 0 }, { x: 0, y: 0 }, 1, 1).ok).toBe(false)
})

it('round trips view visibility and restores it without changing locks or new objects', () => {
  const project = createProject(20000, 30000)
  project.shapes = [{ ...createObject({ id: 'tree', kind: 'circle', center: { x: 1000, y: 1000 }, radiusMm: 500 }), visible: false, locked: true }]
  project.annotations = [{ id: 'note', kind: 'text', position: { x: 0, y: 0 }, text: 'Текст', sizeMm: 3, angle: 0, visible: false }]
  project.groups = [{ id: 'group', name: 'Клумба', visible: false, locked: true }]
  const view = captureView(project, 'Обмерный план')
  project.viewPresets = [view]
  const restored = readProject(serializeProject(project))
  expect(restored.ok && restored.value.viewPresets?.[0]).toEqual(view)
  const changed = { ...project, layers: project.layers.map(l => ({ ...l, visible: false, locked: true })), groups: [{ ...project.groups[0]!, visible: true }] }
  const applied = applyView(changed, view)
  expect(applied.layers.every(l => l.visible && l.locked)).toBe(true)
  expect(applied.groups[0]?.visible).toBe(false)
  expect(applied.shapes[0]?.visible).toBe(false)
  expect(applied.shapes[0]?.locked).toBe(true)
  expect(applied.annotations[0]?.visible).toBe(false)
  const invalid = JSON.parse(serializeProject(project))
  invalid.viewPresets[0].layers.site = 'yes'
  expect(readProject(JSON.stringify(invalid)).ok).toBe(false)
})

it('reserves sheet space for stamp and territory balance and prints their data', () => {
  const project = createProject(20000, 30000)
  const measure = (s: string, size: number) => s.length * size * .5
  const plain = buildSheet(project, project.printSettings, measure)
  const settings = { ...project.printSettings, balance: true, stamp: { project: 'Сад', customer: 'Иванов', date: '08.12.2026', sheet: '2' } }
  const sheet = buildSheet(project, settings, measure)
  expect(sheet.fits).toBe(true)
  expect(sheet.planArea.height).toBeLessThan(plain.planArea.height)
  const text = sheet.sheetMarks.filter(m => m.kind === 'text').map(m => m.text).join(' ')
  expect(text).toContain('Иванов')
  expect(text).toContain('Баланс территории')
  expect(text).toContain('600')
  project.printSettings = settings
  expect(readProject(serializeProject(project))).toEqual({ ok: true, value: project })
})

it('prints balance values in separate table columns', () => {
  const project = createProject(20000, 30000)
  project.shapes = [{ ...createObject({ id: 'lawn', kind: 'rectangle', origin: { x: 0, y: 0 }, widthMm: 10000, lengthMm: 6000, angle: 0 }), family: 'lawn' }]
  const sheet = buildSheet(project, { ...project.printSettings, balance: true }, (s, size) => s.length * size / 2)
  const values = sheet.sheetMarks.filter(m => m.kind === 'text')
  const area = values.find(m => m.text === '60')
  const percent = values.find(m => m.text === '10')
  expect(area).toBeDefined()
  expect(percent).toBeDefined()
  expect(percent!.position.x).toBeGreaterThan(area!.position.x)
  expect(percent!.position.y).toBe(area!.position.y)
})
