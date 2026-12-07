import { describe, expect, it } from 'vitest'
import { parseLength } from '../src/domain/units'
import { createProject, rectangleMetrics, resizePlot } from '../src/domain/project'
import { fitCamera, screenToWorld, worldToScreen, zoomAt } from '../src/editor/camera'

describe('length input', () => {
  it.each(['2,35', '2.35 м', '235 см', '2350 мм'])('converts %s to model millimetres', (text) => {
    expect(parseLength(text)).toEqual({ ok: true, value: 2350 })
  })

  it('accepts signed coordinates and rejects malformed lengths', () => {
    expect(parseLength('−2,35 м')).toEqual({ ok: true, value: -2350 })
    for (const text of ['', 'Infinity', '1e3', '2,5.1', '12 футов']) {
      expect(parseLength(text).ok).toBe(false)
    }
  })
})

describe('rectangular plot', () => {
  it('measures a 20 × 30 m plot while the camera zooms', () => {
    const { plot } = createProject(20_000, 30_000)
    const view = { width: 900, height: 600 }
    const camera = fitCamera(plot, view)
    const cursor = { x: 620, y: 170 }
    const world = screenToWorld(camera, cursor)
    const projected = worldToScreen(zoomAt(camera, cursor, 2), world)

    expect(projected.x).toBeCloseTo(cursor.x)
    expect(projected.y).toBeCloseTo(cursor.y)
    expect(worldToScreen(camera, { x: 0, y: 30_000 }).y).toBeLessThan(80)
    expect(worldToScreen(camera, { x: 0, y: 0 }).y).toBeGreaterThan(520)
    expect(rectangleMetrics(plot)).toEqual({ areaM2: 600, perimeterMm: 100_000 })
  })

  it('keeps the fixed origin and ID on resize and rejects invalid geometry', () => {
    const project = createProject(20_000, 30_000)
    expect(resizePlot(project, 0, 30_000)).toEqual({ ok: false, error: expect.any(String) })
    expect(rectangleMetrics(project.plot).areaM2).toBe(600)
    const resized = resizePlot(project, 15_000, 30_000)
    expect(resized).toEqual({ ok: true, value: {
      ...project, plot: { ...project.plot, widthMm: 15_000 },
    } })
  })
})
