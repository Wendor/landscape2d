import { describe, expect, it } from 'vitest'
import {
  computeShadowPolygon, computeSunArc, objectShadowHeightMm, sunGeometry,
} from '../src/domain/insolation'
import { createObject } from '../src/domain/scene'

describe('insolation', () => {
  it('computes sun and shadow vectors relative to north angle', () => {
    const noonNorthUp = sunGeometry(0, 'noon')
    expect(noonNorthUp.azimuthDeg).toBe(180)
    expect(noonNorthUp.sunDir.x).toBeCloseTo(0, 6)
    expect(noonNorthUp.sunDir.y).toBeCloseTo(-1, 6)
    expect(noonNorthUp.shadowDir.x).toBeCloseTo(0, 6)
    expect(noonNorthUp.shadowDir.y).toBeCloseTo(1, 6)

    const noonNorthRight = sunGeometry(90, 'noon')
    expect(noonNorthRight.azimuthDeg).toBe(270)
    expect(noonNorthRight.sunDir.x).toBeCloseTo(-1, 6)
    expect(noonNorthRight.sunDir.y).toBeCloseTo(0, 6)
    expect(noonNorthRight.shadowDir.x).toBeCloseTo(1, 6)
    expect(noonNorthRight.shadowDir.y).toBeCloseTo(0, 6)
  })

  it('computes shadow polygons for buildings and trees but skips ground surfaces', () => {
    const house = {
      ...createObject({
        id: 'house-1',
        kind: 'rectangle',
        origin: { x: 4000, y: 4000 },
        widthMm: 6000,
        lengthMm: 5000,
        angle: 0,
      }, 'buildings'),
      family: 'house' as const,
    }
    const tree = {
      ...createObject({
        id: 'tree-1',
        kind: 'circle',
        center: { x: 12000, y: 8000 },
        radiusMm: 2000,
      }, 'plants'),
      family: 'tree' as const,
    }
    const lawn = {
      ...createObject({
        id: 'lawn-1',
        kind: 'rectangle',
        origin: { x: 0, y: 0 },
        widthMm: 5000,
        lengthMm: 5000,
        angle: 0,
      }, 'surfaces'),
      family: 'lawn' as const,
    }

    expect(objectShadowHeightMm(house)).toBe(6000)
    expect(objectShadowHeightMm(tree)).toBe(5000)
    expect(objectShadowHeightMm(lawn)).toBe(0)

    const shadow = computeShadowPolygon(house, { x: -3000, y: 4000 })
    expect(shadow).toBeDefined()
    expect(shadow!.length).toBeGreaterThanOrEqual(4)
    expect(Math.min(...shadow!.map((p) => p.x))).toBeCloseTo(1000, 4)
    expect(Math.max(...shadow!.map((p) => p.y))).toBeCloseTo(13000, 4)

    const treeShadow = computeShadowPolygon(tree, { x: 0, y: 3500 })
    expect(treeShadow).toBeDefined()
    expect(Math.max(...treeShadow!.map((p) => p.y))).toBeCloseTo(13500, 3)
  })

  it('builds a sun arc with morning, noon and evening markers around plot', () => {
    const arc = computeSunArc({ min: { x: 0, y: 0 }, max: { x: 20000, y: 30000 } }, 0)
    expect(arc.arcPoints.length).toBeGreaterThan(10)
    expect(arc.markers.map((m) => m.label)).toEqual(['9:00', '13:00', '18:00'])
    expect(arc.markers[0].position.x).toBeGreaterThan(10000)
    expect(arc.markers[2].position.x).toBeLessThan(10000)
  })
})
