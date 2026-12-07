import type { Plot, Point } from '../domain/shapes'
import { shapeBounds } from '../geometry/primitives'
import type { Bounds } from '../geometry/primitives'

export interface Viewport {
  width: number
  height: number
}

export interface Camera {
  scale: number
  offset: Point
}

export function worldToScreen(camera: Camera, point: Point): Point {
  return {
    x: camera.offset.x + point.x * camera.scale,
    y: camera.offset.y - point.y * camera.scale,
  }
}

export function screenToWorld(camera: Camera, point: Point): Point {
  return {
    x: (point.x - camera.offset.x) / camera.scale,
    y: (camera.offset.y - point.y) / camera.scale,
  }
}

export function fitCamera(
  plot: Plot,
  viewport: Viewport,
): Camera {
  return fitBounds(shapeBounds(plot), viewport)
}

export function fitBounds({ min, max }: Bounds, viewport: Viewport): Camera {
  const width = max.x - min.x
  const height = max.y - min.y
  const padding = Math.min(64, viewport.width / 4, viewport.height / 4)
  const scale = Math.min(
    (viewport.width - 2 * padding) / Math.max(width, 0.1),
    (viewport.height - 2 * padding) / Math.max(height, 0.1),
  )
  return {
    scale,
    offset: {
      x: viewport.width / 2 - (min.x + width / 2) * scale,
      y: viewport.height / 2 + (min.y + height / 2) * scale,
    },
  }
}

export function zoomAt(camera: Camera, anchor: Point, factor: number): Camera {
  return {
    scale: camera.scale * factor,
    offset: {
      x: anchor.x + (camera.offset.x - anchor.x) * factor,
      y: anchor.y + (camera.offset.y - anchor.y) * factor,
    },
  }
}

export type WheelAction = 'pan' | 'zoom'

export interface WheelSample {
  deltaX: number
  deltaY: number
  deltaMode: number
  ctrlKey: boolean
  metaKey: boolean
  shiftKey: boolean
  timeStamp: number
}

export interface WheelGestureState {
  mode?: WheelAction
  lastTime: number
}

export function classifyWheelAction(
  sample: WheelSample,
  state: WheelGestureState,
): { action: WheelAction; next: WheelGestureState } {
  if (sample.ctrlKey || sample.metaKey) {
    return { action: 'zoom', next: { mode: 'zoom', lastTime: sample.timeStamp } }
  }
  if (sample.shiftKey) {
    return { action: 'pan', next: { mode: 'pan', lastTime: sample.timeStamp } }
  }
  const continuing = state.mode !== undefined && sample.timeStamp - state.lastTime < 250
  const hasHorizontal = Math.abs(sample.deltaX) > 0
  let mode: WheelAction
  if (continuing && state.mode) {
    mode = state.mode === 'pan' || (hasHorizontal && sample.deltaMode === 0) ? 'pan' : state.mode
  } else {
    const isTrackpad = sample.deltaMode === 0
      && (hasHorizontal || !Number.isInteger(sample.deltaY) || (Math.abs(sample.deltaY) > 0 && Math.abs(sample.deltaY) < 50))
    mode = isTrackpad ? 'pan' : 'zoom'
  }
  return { action: mode, next: { mode, lastTime: sample.timeStamp } }
}
