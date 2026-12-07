import { describe, expect, it } from 'vitest'
import { createProject } from '../src/domain/project'
import { createObject } from '../src/domain/scene'
import { booleanShapes, splitShapeByShape, unionShapes } from '../src/geometry/booleanOps'
import { shapeMetrics } from '../src/geometry/primitives'
import { cloneObject, pointInShape, transformObject } from '../src/editor/selection'
import { readProject, serializeProject } from '../src/storage/format'
import { paperPath, pathData } from '../src/print/scene'

const rect = (x: number, y: number, w: number, h: number) => createObject({
  id: crypto.randomUUID(), kind: 'rectangle', origin: { x, y }, widthMm: w, lengthMm: h, angle: 0,
})

describe('contours with holes', () => {
  it('cuts an interior hole, excludes it from hit testing and preserves it through edits and storage', () => {
    const lawn = rect(0, 0, 10000, 10000)
    const cut = booleanShapes(lawn, rect(2000, 2000, 4000, 3000), 'difference')
    if (!cut.ok) throw new Error(cut.error)
    const shape = cut.value[0]
    expect(shape.holes).toHaveLength(1)
    expect(shapeMetrics(shape).areaM2).toBeCloseTo(88)
    expect(pointInShape({ x: 3000, y: 3000 }, shape)).toBe(false)
    expect(pointInShape({ x: 1000, y: 1000 }, shape)).toBe(true)
    const moved = transformObject(shape, p => ({ x: p.x + 20000, y: p.y }))
    expect(pointInShape({ x: 23000, y: 3000 }, moved)).toBe(false)
    const copy = cloneObject(moved, { x: 1000, y: 0 })
    expect(shapeMetrics(copy).areaM2).toBeCloseTo(88)
    const project = { ...createProject(40000, 30000), shapes: [shape, copy] }
    expect(readProject(serializeProject(project))).toEqual({ ok: true, value: project })
    const paper = paperPath(shape, p => p, 100)
    expect(paper.holes).toHaveLength(1)
    expect(pathData(paper).match(/M/g)).toHaveLength(2)
  })

  it('keeps holes in subsequent booleans and fills them when united with their cutter', () => {
    const outer = rect(0, 0, 10000, 10000)
    const inner = rect(2000, 2000, 4000, 3000)
    const split = splitShapeByShape(outer, inner)
    if (!split.ok) throw new Error(split.error)
    expect(split.value.reduce((sum, s) => sum + shapeMetrics(s).areaM2, 0)).toBeCloseTo(100)
    const united = unionShapes(split.value)
    if (!united.ok) throw new Error(united.error)
    expect(shapeMetrics(united.value).areaM2).toBeCloseTo(100)
    const clipped = booleanShapes(split.value[0], inner, 'intersection')
    expect(clipped).toEqual({ ok: true, value: [] })
  })

  it('rejects holes outside, touching or overlapping one another', () => {
    const p = createProject(20000, 20000)
    const ring = [{ x: 1000, y: 1000 }, { x: 3000, y: 1000 }, { x: 3000, y: 3000 }, { x: 1000, y: 3000 }]
    const shape = createObject({ id: 'holed', kind: 'polygon', vertices: [
      { id: 'a', x: 0, y: 0 }, { id: 'b', x: 10000, y: 0 },
      { id: 'c', x: 10000, y: 10000 }, { id: 'd', x: 0, y: 10000 },
    ], holes: [ring] })
    expect(readProject(serializeProject({ ...p, shapes: [shape] })).ok).toBe(true)
    for (const holes of [[ring, ring], [ring.map(v => ({ x: v.x - 1000, y: v.y }))], [ring.map(v => ({ x: v.x + 20000, y: v.y }))]]) {
      expect(readProject(serializeProject({ ...p, shapes: [{ ...shape, holes }] })).ok).toBe(false)
    }
  })
})

it('renders and measures smooth open and closed curves consistently after reloading', () => {
  const line = createObject({ id: 'smooth-line', kind: 'line', smooth: true, vertices: [
    { id: 's1', x: 0, y: 0 }, { id: 's2', x: 3000, y: 3000 }, { id: 's3', x: 6000, y: 0 },
  ] })
  const path = paperPath(line, p => p, 100)
  expect(path.nodes.some(n => !!n.controls)).toBe(true)
  expect(shapeMetrics(line).perimeterMm).toBeGreaterThan(2 * Math.hypot(3000, 3000))
  const project = { ...createProject(20000, 20000), shapes: [line] }
  expect(readProject(serializeProject(project))).toEqual({ ok: true, value: project })
})

it('calibrates a rotated raster by two pixel points and preserves its settings', async () => {
  const { calibrateBackdrop, backdropPoint } = await import('../src/domain/backdrop')
  const image = { dataUrl: 'data:image/png;base64,AAAA', widthPx: 1000, heightPx: 800,
    origin: { x: 1000, y: 2000 }, mmPerPixel: 10, angle: 90, opacity: .4, visible: true, locked: false }
  const calibrated = calibrateBackdrop(image, { x: 100, y: 200 }, { x: 600, y: 200 }, 10000)
  if (!calibrated.ok) throw new Error(calibrated.error)
  expect(calibrated.value.mmPerPixel).toBe(20)
  expect(backdropPoint(calibrated.value, { x: 100, y: 200 })).toEqual(backdropPoint(image, { x: 100, y: 200 }))
  expect(calibrateBackdrop(image, { x: 0, y: 0 }, { x: 0, y: 0 }, 1000).ok).toBe(false)
  const project = { ...createProject(20000, 30000), backdrop: calibrated.value }
  expect(readProject(serializeProject(project))).toEqual({ ok: true, value: project })
  expect(readProject(serializeProject({ ...project, backdrop: { ...image, mmPerPixel: 0 } })).ok).toBe(false)
})

it('places samples by count or spacing along arcs, and in a rectangular grid', async () => {
  const { arrayAlong, arrayGrid } = await import('../src/editor/arrays')
  const { catalog } = await import('../src/catalog/catalog')
  const tree = catalog.find(s => s.id === 'tree')!
  const arc = createObject({ id: 'axis', kind: 'line', vertices: [
    { id: 'ax1', x: -3000, y: 0, bendMm: 3000 }, { id: 'ax2', x: 3000, y: 0 },
  ] })
  const byCount = arrayAlong(tree, arc, { count: 5 })
  if (!byCount.ok) throw new Error(byCount.error)
  expect(byCount.value).toHaveLength(5)
  expect(new Set(byCount.value.map(s => s.id)).size).toBe(5)
  expect(byCount.value[2]).toMatchObject({ kind: 'circle', center: { x: 0, y: 3000 } })
  const bySpacing = arrayAlong(tree, arc, { spacingMm: 1000 })
  if (!bySpacing.ok) throw new Error(bySpacing.error)
  expect(bySpacing.value).toHaveLength(10)
  const grid = arrayGrid(tree, { columns: 3, rows: 2, stepX: 2000, stepY: 3000 })
  if (!grid.ok) throw new Error(grid.error)
  expect(grid.value).toHaveLength(6)
  expect(arrayGrid(tree, { columns: 10000, rows: 10000, stepX: 1, stepY: 1 }).ok).toBe(false)
})

it('calculates net areas, percentages, path lengths and plant quantities independent of display filters', async () => {
  const { territoryBalance } = await import('../src/domain/balance')
  const { catalog, placeSample } = await import('../src/catalog/catalog')
  const lawn = { ...rect(0, 0, 10000, 10000), family: 'lawn' as const }
  const cut = booleanShapes(lawn, rect(1000, 1000, 2000, 2000), 'difference')
  if (!cut.ok) throw new Error(cut.error)
  const path = { ...createObject({ id: 'path', kind: 'line', vertices: [
    { id: 'p1', x: 0, y: 0 }, { id: 'p2', x: 10000, y: 0 },
  ] }), family: 'path' as const, pathWidthMm: 1000 }
  const plant = placeSample(catalog.find(s => s.id === 'tree')!, { x: 0, y: 0 })
  const project = { ...createProject(10000, 10000), shapes: [...cut.value, path, { ...plant, visible: false }] }
  const balance = territoryBalance(project)
  expect(balance.plotAreaM2).toBe(100)
  expect(balance.rows.find(r => r.family === 'lawn')).toMatchObject({ areaM2: 96, percent: 96 })
  expect(balance.rows.find(r => r.family === 'path')?.lengthM).toBe(10)
  expect(balance.plantCount).toBe(1)
})

it('provides botanical symbols, board/diamond hatches and expanded catalog presets that round-trip', async () => {
  const { catalog, placeSample } = await import('../src/catalog/catalog')
  const { plantSymbols, patterns } = await import('../src/domain/scene')
  const { plantLines } = await import('../src/render/plantSymbol')
  expect(plantSymbols).toEqual(expect.arrayContaining(['cloud', 'radiant', 'spiky', 'branched', 'topiary']))
  expect(patterns).toEqual(expect.arrayContaining(['boardsH', 'boardsV', 'diamonds']))
  for (const symbol of plantSymbols) {
    const marks = plantLines({ x: 0, y: 0 }, 1000, symbol)
    expect(marks.length).toBeGreaterThan(0)
    expect(marks.flatMap(m => [m.start.x, m.start.y, m.end.x, m.end.y]).every(Number.isFinite)).toBe(true)
  }
  for (const id of ['car', 'gate', 'wicket', 'bath', 'gazebo', 'pool', 'bbq', 'swing', 'greenhouse', 'bed', 'steps', 'well', 'light', 'sprinkler', 'thuja']) {
    expect(catalog.some(s => s.id === id)).toBe(true)
  }
  const project = { ...createProject(40000, 30000), shapes: catalog.map(s => placeSample(s, { x: 10000, y: 10000 })) }
  expect(readProject(serializeProject(project))).toEqual({ ok: true, value: project })
})

it('uses a wavy outline for scalloped styles without changing area and produces fixture symbols', async () => {
  const { scallopedOutline, fixtureLines } = await import('../src/render/decorations')
  const shape = { ...rect(0, 0, 4000, 2000), style: { ...rect(0, 0, 1, 1).style, strokeType: 'scalloped' as const } }
  const points = scallopedOutline(shape)
  expect(points.length).toBeGreaterThan(30)
  expect(shapeMetrics(shape).areaM2).toBe(8)
  expect(paperPath(shape, p => p, 100).outline).toBeDefined()
  expect(fixtureLines({ ...shape, symbol: 'car' }).length).toBeGreaterThan(4)
})

it('retains cutouts when splitting with a knife, offsetting, scaling and flipping', async () => {
  const { splitShape, splitShapeByArc } = await import('../src/geometry/topology')
  const { offsetShape } = await import('../src/geometry/offset')
  const { flipObjects } = await import('../src/editor/layout')
  const { resizeShapeByHandle } = await import('../src/editor/transform')
  const result = booleanShapes(rect(0, 0, 10000, 10000), rect(2000, 2000, 4000, 3000), 'difference')
  if (!result.ok) throw new Error(result.error)
  const shape = result.value[0]
  const split = splitShape(shape, { x: 4000, y: -1000 }, { x: 4000, y: 11000 })
  if (!split.ok) throw new Error(split.error)
  expect(split.value.reduce((n, s) => n + shapeMetrics(s).areaM2, 0)).toBeCloseTo(88)
  const arc = splitShapeByArc(shape, { x: -1000, y: 3500 }, { x: 11000, y: 3500 }, 1000)
  if (!arc.ok) throw new Error(arc.error)
  expect(arc.value.reduce((n, s) => n + shapeMetrics(s).areaM2, 0)).toBeCloseTo(88, 1)
  const offset = offsetShape(shape, 500)
  if (!offset.ok) throw new Error(offset.error)
  expect(shapeMetrics(offset.value).areaM2).toBeCloseTo(121 - 3 * 2)
  expect(pointInShape({ x: 6000, y: 3000 }, flipObjects([shape], 'horizontal')[0])).toBe(false)
  const resized = resizeShapeByHandle(shape, 'ne', { x: 20000, y: 20000 }, {})
  expect(resized && shapeMetrics(resized).areaM2).toBeCloseTo(352)
})

it('prevents circular-arc edits from silently changing a smooth contour', async () => {
  const { bendEdge, roundCorner } = await import('../src/geometry/contourEditing')
  const shape = { id: 's', kind: 'polygon' as const, smooth: true, vertices: [
    { id: 'n1', x: 0, y: 0 }, { id: 'n2', x: 4000, y: 0 }, { id: 'n3', x: 4000, y: 4000 }, { id: 'n4', x: 0, y: 4000 },
  ] }
  expect(bendEdge(shape, 'n1', 500).ok).toBe(false)
  expect(roundCorner(shape, 'n1', 500).ok).toBe(false)
})
