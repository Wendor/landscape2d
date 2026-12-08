import { describe, expect, it } from 'vitest'
import { createProject } from '../src/domain/project'
import { defaultPrintSettings } from '../src/domain/printSettings'
import { catalog, placeSample } from '../src/catalog/catalog'
import { buildSheet } from '../src/print/layout'
import { readProject, serializeProject } from '../src/storage/format'

const measure = (text: string, size: number) => text.length * size * .5
const project = createProject(20_000, 20_000)
project.shapes.push(placeSample(catalog.find(s => s.family === 'tree')!, { x: 2000, y: 2000 }))
const settings = { ...defaultPrintSettings, denominator: 200 }

describe('free print placement', () => {
  it('uses the full plan area and renders a movable opaque legend above the drawing', () => {
    const below = buildSheet(project, settings, measure)
    const hidden = buildSheet(project, { ...settings, legend: false }, measure)
    const free = buildSheet(project, { ...settings, legendPlacement: 'free', legendPosition: { x: 18, y: 45 }, legendWidthMm: 72 }, measure)
    expect(free.planArea).toEqual(hidden.planArea)
    expect(free.planArea.height).toBeGreaterThan(below.planArea.height)
    expect(free.legendArea).toMatchObject({ left: 18, top: 45, width: 72 })
    expect(free.legendMarks[0]).toMatchObject({ kind: 'path', style: { fill: '#ffffff', opacity: 1 } })
    expect(free.legendMarks.some(m => m.kind === 'text' && m.text === 'Условные обозначения')).toBe(true)
  })

  it('moves only the plan, preserves scale, and blocks export when moved outside', () => {
    const base = buildSheet(project, settings, measure)
    const moved = buildSheet(project, { ...settings, planOffset: { x: 8, y: -3 } }, measure)
    expect(moved.denominator).toBe(base.denominator)
    expect(moved.planBounds.left).toBeCloseTo(base.planBounds.left + 8)
    expect(moved.planBounds.top).toBeCloseTo(base.planBounds.top - 3)
    expect(moved.sheetMarks).toEqual(base.sheetMarks)
    expect(buildSheet(project, { ...settings, planOffset: { x: 1000, y: 0 } }, measure).fits).toBe(false)
  })

  it('validates and round trips placement settings without changing legacy settings', () => {
    const printSettings = { ...settings, legendPlacement: 'free' as const, legendPosition: { x: 20, y: 40 }, legendWidthMm: 75, planOffset: { x: -8, y: 2 } }
    const loaded = readProject(serializeProject({ ...project, printSettings }))
    expect(loaded.ok && loaded.value.printSettings).toEqual(printSettings)
    expect(readProject(serializeProject(project)).ok).toBe(true)
    for (const invalid of [{ legendPlacement: 'bad' }, { legendPosition: { x: 'oops', y: 0 } }, { planOffset: { x: 0 } }, { legendWidthMm: 0 }]) {
      expect(readProject(JSON.stringify({ ...project, printSettings: { ...settings, ...invalid } })).ok).toBe(false)
    }
  })

  it('rejects a free legend outside the printable area and ignores a hidden legend', () => {
    const outside = { ...settings, orientation: 'portrait' as const, legendPlacement: 'free' as const, legendPosition: { x: 200, y: 40 } }
    expect(buildSheet(project, outside, measure).fits).toBe(false)
    expect(buildSheet(project, { ...outside, legend: false }, measure).fits).toBe(true)
  })
})
