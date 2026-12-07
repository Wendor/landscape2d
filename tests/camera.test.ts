import { describe, expect, it } from 'vitest'
import { classifyWheelAction, fitBounds, fitSelectionCamera } from '../src/editor/camera'
import type { WheelGestureState, WheelSample } from '../src/editor/camera'

function sample(overrides: Partial<WheelSample>): WheelSample {
  return {
    deltaX: 0,
    deltaY: 0,
    deltaMode: 0,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    timeStamp: 1000,
    ...overrides,
  }
}

describe('classifyWheelAction', () => {
  it('keeps an entire trackpad two-finger gesture in pan mode even when deltaX drops to zero', () => {
    let state: WheelGestureState = { lastTime: -Infinity }
    const frames = [
      sample({ deltaX: 1, deltaY: 12, timeStamp: 1000 }),
      sample({ deltaX: 0, deltaY: 14, timeStamp: 1016 }),
      sample({ deltaX: 0, deltaY: 60, timeStamp: 1032 }),
      sample({ deltaX: -2, deltaY: 22, timeStamp: 1048 }),
      sample({ deltaX: 0, deltaY: 8, timeStamp: 1080 }),
    ]
    for (const frame of frames) {
      const result = classifyWheelAction(frame, state)
      expect(result.action).toBe('pan')
      state = result.next
    }
  })

  it('always zooms on pinch or Ctrl/Cmd wheel', () => {
    const state: WheelGestureState = { mode: 'pan', lastTime: 1000 }
    expect(classifyWheelAction(sample({ deltaY: -4, ctrlKey: true, timeStamp: 1016 }), state).action).toBe('zoom')
    expect(classifyWheelAction(sample({ deltaY: 120, metaKey: true, timeStamp: 1016 }), state).action).toBe('zoom')
  })

  it('zooms on discrete mouse wheel ticks outside a pan gesture', () => {
    const state: WheelGestureState = { lastTime: -Infinity }
    expect(classifyWheelAction(sample({ deltaY: 120, deltaMode: 0, timeStamp: 1000 }), state).action).toBe('zoom')
    expect(classifyWheelAction(sample({ deltaY: -3, deltaMode: 1, timeStamp: 1000 }), state).action).toBe('zoom')
  })
})

describe('fitSelectionCamera', () => {
  const viewport = { width: 1000, height: 800 }
  const plotBounds = { min: { x: 0, y: 0 }, max: { x: 20_000, y: 30_000 } }

  it('centers and fits selected object bounds inside viewport', () => {
    const target = { min: { x: 2000, y: 4000 }, max: { x: 10_000, y: 12_000 } }
    const camera = fitSelectionCamera(target, viewport, plotBounds)
    const base = fitBounds(plotBounds, viewport)
    expect(camera.scale).toBeGreaterThan(base.scale)
    expect(camera.scale).toBeLessThanOrEqual(base.scale * 4)
    const cx = camera.offset.x + 6000 * camera.scale
    const cy = camera.offset.y - 8000 * camera.scale
    expect(cx).toBeCloseTo(viewport.width / 2, 4)
    expect(cy).toBeCloseTo(viewport.height / 2, 4)
  })

  it('caps maximum zoom at 400% of plot fit and expands tiny bounds to at least 2x2 m', () => {
    const base = fitBounds(plotBounds, viewport)
    const tiny = { min: { x: 5000, y: 5000 }, max: { x: 5100, y: 5100 } }
    const camera = fitSelectionCamera(tiny, viewport, plotBounds)
    expect(camera.scale).toBeCloseTo(base.scale * 4, 6)

    const compactPlot = { min: { x: 0, y: 0 }, max: { x: 6000, y: 6000 } }
    const uncapped = fitSelectionCamera(tiny, viewport, compactPlot)
    const expected2m = fitBounds({ min: { x: 4050, y: 4050 }, max: { x: 6050, y: 6050 } }, viewport)
    expect(uncapped.scale).toBeCloseTo(expected2m.scale, 6)
  })
})
