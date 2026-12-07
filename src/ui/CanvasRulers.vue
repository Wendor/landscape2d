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

const rulerGeometry = computed(() => {
  const { width, height } = props.viewport
  const scale = props.camera.scale
  if (width <= 0 || height <= 0 || scale <= 0) {
    return { step: 0, stepPx: 0, topMinor: '', topMajor: '', leftMinor: '', leftMajor: '' }
  }
  const step = gridStep(scale)
  const stepPx = step * scale
  const minorPx = stepPx / 5
  const topMinor: string[] = []
  const topMajor: string[] = []
  const xCount = Math.min(260, Math.ceil((width + stepPx) / minorPx) + 1)
  for (let i = 0; i < xCount; i += 1) {
    const k = i - 5
    const px = k * minorPx
    if (k % 5 === 0) topMajor.push(`M${px} 4V22`)
    else topMinor.push(`M${px} 14V22`)
  }
  const leftMinor: string[] = []
  const leftMajor: string[] = []
  const yCount = Math.min(260, Math.ceil((height + stepPx) / minorPx) + 1)
  for (let i = 0; i < yCount; i += 1) {
    const k = i - 5
    const py = k * minorPx
    if (k % 5 === 0) leftMajor.push(`M4 ${py}H28`)
    else leftMinor.push(`M18 ${py}H28`)
  }
  return {
    step,
    stepPx,
    topMinor: topMinor.join(''),
    topMajor: topMajor.join(''),
    leftMinor: leftMinor.join(''),
    leftMajor: leftMajor.join(''),
  }
})

const rulerTransforms = computed(() => {
  const stepPx = rulerGeometry.value.stepPx
  if (stepPx <= 0) return { x: undefined, y: undefined }
  const tx = ((props.camera.offset.x % stepPx) + stepPx) % stepPx
  const ty = ((props.camera.offset.y % stepPx) + stepPx) % stepPx
  return {
    x: `translate(${tx} 0)`,
    y: `translate(0 ${ty})`,
  }
})

const rulerLabels = computed(() => {
  const { camera, viewport } = props
  const step = rulerGeometry.value.step
  if (step <= 0 || viewport.width <= 0 || viewport.height <= 0) return { xLabels: [], yLabels: [] }
  const topLeft = screenToWorld(camera, { x: 0, y: 0 })
  const bottomRight = screenToWorld(camera, { x: viewport.width, y: viewport.height })
  const xFirst = Math.ceil(topLeft.x / step)
  const xCount = Math.min(60, Math.max(0, Math.floor(bottomRight.x / step) - xFirst + 1))
  const xLabels = Array.from({ length: xCount }, (_, index) => {
    const world = (xFirst + index) * step
    return { world, pixel: worldToScreen(camera, { x: world, y: 0 }).x }
  }).filter(({ pixel }) => pixel > 8 && pixel < viewport.width - 24)
  const yFirst = Math.ceil(bottomRight.y / step)
  const yCount = Math.min(60, Math.max(0, Math.floor(topLeft.y / step) - yFirst + 1))
  const yLabels = Array.from({ length: yCount }, (_, index) => {
    const world = (yFirst + index) * step
    return { world, pixel: worldToScreen(camera, { x: 0, y: world }).y }
  }).filter(({ pixel }) => pixel > 12 && pixel < viewport.height - 8)
  return { xLabels, yLabels }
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
    <g :transform="rulerTransforms.x">
      <path
        v-if="rulerGeometry.topMinor"
        :d="rulerGeometry.topMinor"
      />
      <path
        v-if="rulerGeometry.topMajor"
        class="ruler-major"
        :d="rulerGeometry.topMajor"
      />
    </g>
    <text
      v-for="tick in rulerLabels.xLabels"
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
    <g :transform="rulerTransforms.y">
      <path
        v-if="rulerGeometry.leftMinor"
        :d="rulerGeometry.leftMinor"
      />
      <path
        v-if="rulerGeometry.leftMajor"
        class="ruler-major"
        :d="rulerGeometry.leftMajor"
      />
    </g>
    <text
      v-for="tick in rulerLabels.yLabels"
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
