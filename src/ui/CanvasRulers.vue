<script setup lang="ts">
import { computed } from 'vue'
import { screenToWorld, worldToScreen } from '../editor/camera'
import type { Camera, Viewport } from '../editor/camera'
import type { Point } from '../domain/shapes'
import { gridStep } from '../editor/snapping'
import { formatMetres } from '../domain/units'

const props = defineProps<{
  camera: Camera
  viewport: Viewport
  cursorWorld?: Point
}>()

const emit = defineEmits<{
  startGuide: [axis: 'x' | 'y', event: PointerEvent]
}>()

const ticks = computed(() => {
  const { camera, viewport } = props
  if (viewport.width <= 0 || viewport.height <= 0) return { x: [], y: [] }
  const topLeft = screenToWorld(camera, { x: 0, y: 0 })
  const bottomRight = screenToWorld(camera, { x: viewport.width, y: viewport.height })
  const step = gridStep(camera.scale)
  const minor = step / 5

  function axis(min: number, max: number) {
    const first = Math.ceil(min / minor)
    const count = Math.min(260, Math.max(0, Math.floor(max / minor) - first + 1))
    return Array.from({ length: count }, (_, index) => {
      const tick = first + index
      return { world: tick * minor, major: tick % 5 === 0 }
    }).filter(({ world }) => Number.isFinite(world))
  }

  return {
    x: axis(topLeft.x, bottomRight.x).map((item) => ({
      ...item,
      pixel: worldToScreen(camera, { x: item.world, y: 0 }).x,
    })),
    y: axis(bottomRight.y, topLeft.y).map((item) => ({
      ...item,
      pixel: worldToScreen(camera, { x: 0, y: item.world }).y,
    })),
  }
})

const rulerPaths = computed(() => {
  const topMinor: string[] = []
  const topMajor: string[] = []
  for (const tick of ticks.value.x) {
    if (tick.major) topMajor.push(`M${tick.pixel} 4V22`)
    else topMinor.push(`M${tick.pixel} 14V22`)
  }
  const leftMinor: string[] = []
  const leftMajor: string[] = []
  for (const tick of ticks.value.y) {
    if (tick.major) leftMajor.push(`M4 ${tick.pixel}H28`)
    else leftMinor.push(`M18 ${tick.pixel}H28`)
  }
  return {
    topMinor: topMinor.join(''),
    topMajor: topMajor.join(''),
    leftMinor: leftMinor.join(''),
    leftMajor: leftMajor.join(''),
    xLabels: ticks.value.x.filter((tick) => tick.major && tick.pixel > 8 && tick.pixel < props.viewport.width - 24),
    yLabels: ticks.value.y.filter((tick) => tick.major && tick.pixel > 12 && tick.pixel < props.viewport.height - 8),
  }
})

const cursorScreen = computed(() => props.cursorWorld
  ? worldToScreen(props.camera, props.cursorWorld)
  : undefined)
</script>

<template>
  <div
    class="ruler-corner"
    aria-hidden="true"
  >
    м
  </div>
  <svg
    class="ruler-top"
    aria-label="Горизонтальная линейка"
    @pointerdown.prevent="emit('startGuide', 'y', $event)"
  >
    <title>Потяните вниз для создания горизонтальной направляющей</title>
    <path
      v-if="rulerPaths.topMinor"
      :d="rulerPaths.topMinor"
    />
    <path
      v-if="rulerPaths.topMajor"
      class="ruler-major"
      :d="rulerPaths.topMajor"
    />
    <text
      v-for="tick in rulerPaths.xLabels"
      :key="`rx${tick.world}`"
      :x="tick.pixel + 3"
      y="11"
    >
      {{ formatMetres(tick.world) }}
    </text>
    <line
      v-if="cursorScreen"
      class="ruler-cursor"
      :x1="cursorScreen.x"
      :x2="cursorScreen.x"
      y1="0"
      y2="22"
    />
  </svg>
  <svg
    class="ruler-left"
    aria-label="Вертикальная линейка"
    @pointerdown.prevent="emit('startGuide', 'x', $event)"
  >
    <title>Потяните вправо для создания вертикальной направляющей</title>
    <path
      v-if="rulerPaths.leftMinor"
      :d="rulerPaths.leftMinor"
    />
    <path
      v-if="rulerPaths.leftMajor"
      class="ruler-major"
      :d="rulerPaths.leftMajor"
    />
    <text
      v-for="tick in rulerPaths.yLabels"
      :key="`ry${tick.world}`"
      x="11"
      :y="tick.pixel"
      :transform="`rotate(-90 11 ${tick.pixel})`"
      text-anchor="end"
    >
      {{ formatMetres(tick.world) }}
    </text>
    <line
      v-if="cursorScreen"
      class="ruler-cursor"
      x1="0"
      x2="28"
      :y1="cursorScreen.y"
      :y2="cursorScreen.y"
    />
  </svg>
</template>
