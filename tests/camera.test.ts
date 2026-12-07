import { describe, expect, it } from 'vitest'
import { classifyWheelAction } from '../src/editor/camera'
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
