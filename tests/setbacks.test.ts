import { describe, expect, it } from 'vitest'
import { createProject, defaultSetbackSettings } from '../src/domain/project'
import type { ProjectDocument } from '../src/domain/project'
import { createObject } from '../src/domain/scene'
import { buildSetbackZones, distanceToPlotBoundaryMm, evaluateSetbacks } from '../src/geometry/setbacks'

describe('setbacks', () => {
  it('computes distance to plot boundary and detects violations for buildings and trees', () => {
    const project = createProject(20_000, 30_000)
    project.setbacks = { ...defaultSetbackSettings, enabled: true }

    const houseNear = {
      ...createObject({
        id: 'house-near',
        kind: 'rectangle',
        origin: { x: 1500, y: 8000 },
        widthMm: 6000,
        lengthMm: 5000,
        angle: 0,
      }, 'buildings'),
      family: 'house' as const,
      name: 'Жилой дом',
    }
    const houseOk = {
      ...createObject({
        id: 'house-ok',
        kind: 'rectangle',
        origin: { x: 5000, y: 16_000 },
        widthMm: 6000,
        lengthMm: 5000,
        angle: 0,
      }, 'buildings'),
      family: 'house' as const,
      name: 'Гостевой дом',
    }
    const treeNear = {
      ...createObject({
        id: 'tree-near',
        kind: 'circle',
        center: { x: 3500, y: 10_000 },
        radiusMm: 1500,
      }, 'plants'),
      family: 'tree' as const,
      name: 'Сосна',
    }
    const shedOutside = {
      ...createObject({
        id: 'shed-out',
        kind: 'rectangle',
        origin: { x: -500, y: 4000 },
        widthMm: 3000,
        lengthMm: 2000,
        angle: 0,
      }, 'buildings'),
      family: 'shed' as const,
      name: 'Сарай',
    }
    project.shapes = [houseNear, houseOk, treeNear, shedOutside]

    expect(distanceToPlotBoundaryMm(project.plot, houseNear)).toBeCloseTo(1500, 1)
    expect(distanceToPlotBoundaryMm(project.plot, houseOk)).toBeCloseTo(5000, 1)
    expect(distanceToPlotBoundaryMm(project.plot, treeNear)).toBeCloseTo(2000, 1)
    expect(distanceToPlotBoundaryMm(project.plot, shedOutside)).toBeLessThan(0)

    const result = evaluateSetbacks(project)
    expect(result.enabled).toBe(true)
    expect(result.zones.map((z) => z.distanceMm)).toEqual([1000, 3000, 4000])
    expect(result.violations.map((v) => v.objectId)).toEqual(['house-near', 'shed-out', 'tree-near'])
    expect(result.violations[0].actualMm).toBeCloseTo(1500, 1)
    expect(result.violations[0].requiredMm).toBe(3000)
    expect(result.violations[1].actualMm).toBe(0)
  })

  it('builds inner setback zones for polygon plots and respects disabled state', () => {
    const project: ProjectDocument = createProject(20_000, 20_000)
    project.plot = {
      id: project.plot.id,
      kind: 'polygon',
      vertices: [
        { id: 'v1', x: 0, y: 0 },
        { id: 'v2', x: 20_000, y: 0 },
        { id: 'v3', x: 20_000, y: 12_000 },
        { id: 'v4', x: 12_000, y: 12_000 },
        { id: 'v5', x: 12_000, y: 20_000 },
        { id: 'v6', x: 0, y: 20_000 },
      ],
    }
    const zones = buildSetbackZones(project.plot, { ...defaultSetbackSettings, enabled: true })
    expect(zones).toHaveLength(3)
    expect(evaluateSetbacks(project)).toEqual({ enabled: false, zones: [], violations: [] })
  })
})
