<script setup lang="ts">
import { computed } from 'vue'
import type { Point, Rectangle } from '../domain/shapes'
import type { Camera } from '../editor/camera'
import { worldToScreen } from '../editor/camera'
import type { Bounds } from '../geometry/primitives'
import { rotatePoint } from '../geometry/primitives'
import type { ScaleHandle, TransformHandle } from '../editor/transform'

const props = defineProps<{
  camera: Camera
  bounds?: Bounds
  orientedRect?: Rectangle
  rotatable?: boolean
}>()

const emit = defineEmits<{
  handleDown: [handle: TransformHandle, event: PointerEvent]
}>()

const handleMeta: readonly { id: ScaleHandle; nx: number; ny: number }[] = [
  { id: 'nw', nx: 0, ny: 1 },
  { id: 'n', nx: 0.5, ny: 1 },
  { id: 'ne', nx: 1, ny: 1 },
  { id: 'e', nx: 1, ny: 0.5 },
  { id: 'se', nx: 1, ny: 0 },
  { id: 's', nx: 0.5, ny: 0 },
  { id: 'sw', nx: 0, ny: 0 },
  { id: 'w', nx: 0, ny: 0.5 },
]

function cursorForAngle(degrees: number) {
  const normalized = ((degrees % 180) + 180) % 180
  if (normalized < 22.5 || normalized >= 157.5) return 'ew-resize'
  if (normalized < 67.5) return 'nwse-resize'
  if (normalized < 112.5) return 'ns-resize'
  return 'nesw-resize'
}

const baseHandleAngle: Record<ScaleHandle, number> = {
  e: 0,
  w: 0,
  ne: 45,
  sw: 45,
  n: 90,
  s: 90,
  nw: 135,
  se: 135,
}

const geometry = computed(() => {
  if (props.orientedRect) {
    const rect = props.orientedRect
    const worldPoint = (nx: number, ny: number): Point => rotatePoint(
      { x: rect.origin.x + rect.widthMm * nx, y: rect.origin.y + rect.lengthMm * ny },
      rect.origin,
      rect.angle,
    )
    const corners = [
      worldPoint(0, 0),
      worldPoint(1, 0),
      worldPoint(1, 1),
      worldPoint(0, 1),
    ].map((point) => worldToScreen(props.camera, point))
    const handles = handleMeta.map((item) => ({
      id: item.id,
      screen: worldToScreen(props.camera, worldPoint(item.nx, item.ny)),
      cursor: cursorForAngle(baseHandleAngle[item.id] - rect.angle),
    }))
    const topMid = worldToScreen(props.camera, worldPoint(0.5, 1))
    const topOutWorld = rotatePoint(
      { x: rect.origin.x + rect.widthMm * 0.5, y: rect.origin.y + rect.lengthMm },
      rect.origin,
      rect.angle,
    )
    const dir = rotatePoint({ x: 0, y: 1 }, { x: 0, y: 0 }, rect.angle)
    const rotateScreen = {
      x: worldToScreen(props.camera, topOutWorld).x + dir.x * 22,
      y: worldToScreen(props.camera, topOutWorld).y - dir.y * 22,
    }
    return { corners, handles, topMid, rotateScreen }
  }
  if (!props.bounds) return undefined
  const { min, max } = props.bounds
  const w = max.x - min.x
  const h = max.y - min.y
  const corners = [
    { x: min.x, y: min.y },
    { x: max.x, y: min.y },
    { x: max.x, y: max.y },
    { x: min.x, y: max.y },
  ].map((point) => worldToScreen(props.camera, point))
  const handles = handleMeta.map((item) => ({
    id: item.id,
    screen: worldToScreen(props.camera, { x: min.x + w * item.nx, y: min.y + h * item.ny }),
    cursor: cursorForAngle(baseHandleAngle[item.id]),
  }))
  const topMid = worldToScreen(props.camera, { x: min.x + w * 0.5, y: max.y })
  const rotateScreen = { x: topMid.x, y: topMid.y - 22 }
  return { corners, handles, topMid, rotateScreen }
})
</script>

<template>
  <g
    v-if="geometry"
    class="transform-box"
  >
    <polygon
      class="transform-outline"
      :points="geometry.corners.map(({ x, y }) => `${x},${y}`).join(' ')"
      pointer-events="none"
    />
    <template v-if="rotatable">
      <line
        class="transform-stem"
        :x1="geometry.topMid.x"
        :y1="geometry.topMid.y"
        :x2="geometry.rotateScreen.x"
        :y2="geometry.rotateScreen.y"
        pointer-events="none"
      />
      <circle
        class="transform-rotate-handle"
        :cx="geometry.rotateScreen.x"
        :cy="geometry.rotateScreen.y"
        r="5"
        data-transform-handle="rotate"
        @pointerdown.stop="emit('handleDown', 'rotate', $event)"
      >
        <title>Повернуть (Shift — шаг 15°)</title>
      </circle>
    </template>
    <rect
      v-for="handle in geometry.handles"
      :key="handle.id"
      class="transform-handle"
      :x="handle.screen.x - 4"
      :y="handle.screen.y - 4"
      width="8"
      height="8"
      :style="{ cursor: handle.cursor }"
      :data-transform-handle="handle.id"
      @pointerdown.stop="emit('handleDown', handle.id, $event)"
    />
  </g>
</template>
