<script setup lang="ts">
import { computed } from 'vue'
import { worldToScreen, screenToWorld } from '../editor/camera'
import type { Camera, Viewport } from '../editor/camera'
import { gridStep } from '../editor/snapping'
import { formatMetres } from '../domain/units'

const props = defineProps<{
  camera: Camera
  viewport: Viewport
  snapStep?: number
  showSnapDots?: boolean
  showLabels?: boolean
}>()

const gridGeometry = computed(() => {
  const { width, height } = props.viewport
  const scale = props.camera.scale
  if (width <= 0 || height <= 0 || scale <= 0) {
    return { stepPx: 0, minor: '', major: '' }
  }
  const step = gridStep(scale)
  const stepPx = step * scale
  const minorPx = stepPx / 5
  const minor: string[] = []
  const major: string[] = []
  const xCount = Math.min(260, Math.ceil((width + stepPx) / minorPx) + 1)
  for (let i = 0; i < xCount; i += 1) {
    const k = i - 5
    const x = k * minorPx
    const cmd = `M${x} ${-stepPx}V${height}`
    if (k % 5 === 0) major.push(cmd)
    else minor.push(cmd)
  }
  const yCount = Math.min(260, Math.ceil((height + stepPx) / minorPx) + 1)
  for (let i = 0; i < yCount; i += 1) {
    const k = i - 5
    const y = k * minorPx
    const cmd = `M${-stepPx} ${y}H${width}`
    if (k % 5 === 0) major.push(cmd)
    else minor.push(cmd)
  }
  return { stepPx, minor: minor.join(''), major: major.join('') }
})

const gridTransform = computed(() => {
  const stepPx = gridGeometry.value.stepPx
  if (stepPx <= 0) return undefined
  const tx = ((props.camera.offset.x % stepPx) + stepPx) % stepPx
  const ty = ((props.camera.offset.y % stepPx) + stepPx) % stepPx
  return `translate(${tx} ${ty})`
})

const snapGeometry = computed(() => {
  const { width, height } = props.viewport
  const { snapStep, showSnapDots } = props
  const scale = props.camera.scale
  if (!showSnapDots || !snapStep || snapStep * scale < 18 || width <= 0 || height <= 0) {
    return { stepPx: 0, path: '' }
  }
  const stepPx = snapStep * scale
  const cmds: string[] = []
  const xCount = Math.min(180, Math.ceil((width + stepPx) / stepPx) + 1)
  for (let i = 0; i < xCount; i += 1) {
    cmds.push(`M${(i - 1) * stepPx} ${-stepPx}V${height}`)
  }
  const yCount = Math.min(180, Math.ceil((height + stepPx) / stepPx) + 1)
  for (let i = 0; i < yCount; i += 1) {
    cmds.push(`M${-stepPx} ${(i - 1) * stepPx}H${width}`)
  }
  return { stepPx, path: cmds.join('') }
})

const snapTransform = computed(() => {
  const stepPx = snapGeometry.value.stepPx
  if (stepPx <= 0) return undefined
  const tx = ((props.camera.offset.x % stepPx) + stepPx) % stepPx
  const ty = ((props.camera.offset.y % stepPx) + stepPx) % stepPx
  return `translate(${tx} ${ty})`
})

const axisPath = computed(() => {
  const { width, height } = props.viewport
  if (width <= 0 || height <= 0) return ''
  const ox = props.camera.offset.x
  const oy = props.camera.offset.y
  const cmds: string[] = []
  if (ox >= 0 && ox <= width) cmds.push(`M${ox} 0V${height}`)
  if (oy >= 0 && oy <= height) cmds.push(`M0 ${oy}H${width}`)
  return cmds.join('')
})

const labels = computed(() => {
  if (!props.showLabels) return { x: [], y: [] }
  const { camera, viewport } = props
  if (viewport.width <= 0 || viewport.height <= 0 || camera.scale <= 0) return { x: [], y: [] }
  const step = gridStep(camera.scale)
  const topLeft = screenToWorld(camera, { x: 0, y: 0 })
  const bottomRight = screenToWorld(camera, { x: viewport.width, y: viewport.height })
  const xFirst = Math.ceil(topLeft.x / step)
  const xCount = Math.min(60, Math.max(0, Math.floor(bottomRight.x / step) - xFirst + 1))
  const x = Array.from({ length: xCount }, (_, index) => {
    const world = (xFirst + index) * step
    return { world, pixel: worldToScreen(camera, { x: world, y: 0 }).x }
  }).filter(({ pixel }) => pixel > 28)
  const yFirst = Math.ceil(bottomRight.y / step)
  const yCount = Math.min(60, Math.max(0, Math.floor(topLeft.y / step) - yFirst + 1))
  const y = Array.from({ length: yCount }, (_, index) => {
    const world = (yFirst + index) * step
    return { world, pixel: worldToScreen(camera, { x: 0, y: world }).y }
  }).filter(({ pixel }) => pixel > 22)
  return { x, y }
})
</script>

<template>
  <g
    aria-hidden="true"
    class="drawing-grid"
    pointer-events="none"
  >
    <g :transform="gridTransform">
      <path
        v-if="gridGeometry.minor"
        :d="gridGeometry.minor"
      />
      <path
        v-if="gridGeometry.major"
        class="grid-major"
        :d="gridGeometry.major"
      />
    </g>
    <path
      v-if="axisPath"
      class="grid-axis"
      :d="axisPath"
    />
    <g
      v-if="snapGeometry.path"
      :transform="snapTransform"
    >
      <path
        class="grid-snap"
        :d="snapGeometry.path"
      />
    </g>
    <text
      v-for="tick in labels.x"
      :key="`lx${tick.world}`"
      :x="tick.pixel + 4"
      y="16"
    >
      {{ formatMetres(tick.world) }}
    </text>
    <text
      v-for="tick in labels.y"
      :key="`ly${tick.world}`"
      x="5"
      :y="tick.pixel - 4"
    >
      {{ formatMetres(tick.world) }}
    </text>
  </g>
</template>
