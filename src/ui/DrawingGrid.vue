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

const ticks = computed(() => {
  const { camera, viewport } = props
  const topLeft = screenToWorld(camera, { x: 0, y: 0 })
  const bottomRight = screenToWorld(camera, { x: viewport.width, y: viewport.height })
  const step = gridStep(camera.scale)

  function axis(min: number, max: number, screenSize: number) {
    const minor = step / 5
    const first = Math.ceil(min / minor)
    const count = Math.min(260, Math.max(0, Math.floor(max / minor) - first + 1))
    return Array.from({ length: count }, (_, index) => {
      const tick = first + index
      return { world: tick * minor, major: tick % 5 === 0 }
    }).filter(({ world }) => Number.isFinite(world) && screenSize > 0)
  }

  return {
    x: axis(topLeft.x, bottomRight.x, viewport.width).map((item) => ({
      ...item, pixel: worldToScreen(camera, { x: item.world, y: 0 }).x,
    })),
    y: axis(bottomRight.y, topLeft.y, viewport.height).map((item) => ({
      ...item, pixel: worldToScreen(camera, { x: 0, y: item.world }).y,
    })),
  }
})

const snapSubLines = computed(() => {
  const { camera, viewport, snapStep, showSnapDots } = props
  if (!showSnapDots || !snapStep || snapStep * camera.scale < 18) return { x: [], y: [] }
  const topLeft = screenToWorld(camera, { x: 0, y: 0 })
  const bottomRight = screenToWorld(camera, { x: viewport.width, y: viewport.height })
  function subAxis(min: number, max: number) {
    const first = Math.ceil(min / snapStep!)
    const count = Math.min(180, Math.max(0, Math.floor(max / snapStep!) - first + 1))
    return Array.from({ length: count }, (_, i) => (first + i) * snapStep!)
  }
  return {
    x: subAxis(topLeft.x, bottomRight.x).map((world) => worldToScreen(camera, { x: world, y: 0 }).x),
    y: subAxis(bottomRight.y, topLeft.y).map((world) => worldToScreen(camera, { x: 0, y: world }).y),
  }
})

const gridPaths = computed(() => {
  const { width, height } = props.viewport
  const minor: string[] = []
  const major: string[] = []
  const axis: string[] = []
  for (const tick of ticks.value.x) {
    const cmd = `M${tick.pixel} 0V${height}`
    if (tick.world === 0) axis.push(cmd)
    else if (tick.major) major.push(cmd)
    else minor.push(cmd)
  }
  for (const tick of ticks.value.y) {
    const cmd = `M0 ${tick.pixel}H${width}`
    if (tick.world === 0) axis.push(cmd)
    else if (tick.major) major.push(cmd)
    else minor.push(cmd)
  }
  const snap: string[] = []
  for (const px of snapSubLines.value.x) snap.push(`M${px} 0V${height}`)
  for (const py of snapSubLines.value.y) snap.push(`M0 ${py}H${width}`)
  return {
    minor: minor.join(''),
    major: major.join(''),
    axis: axis.join(''),
    snap: snap.join(''),
  }
})

const labels = computed(() => {
  if (!props.showLabels) return { x: [], y: [] }
  return {
    x: ticks.value.x.filter((tick) => tick.major && tick.pixel > 28),
    y: ticks.value.y.filter((tick) => tick.major && tick.pixel > 22),
  }
})
</script>

<template>
  <g
    aria-hidden="true"
    class="drawing-grid"
    pointer-events="none"
  >
    <path
      v-if="gridPaths.minor"
      :d="gridPaths.minor"
    />
    <path
      v-if="gridPaths.major"
      class="grid-major"
      :d="gridPaths.major"
    />
    <path
      v-if="gridPaths.axis"
      class="grid-axis"
      :d="gridPaths.axis"
    />
    <path
      v-if="gridPaths.snap"
      class="grid-snap"
      :d="gridPaths.snap"
    />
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
