<script setup lang="ts">
import { computed, useId } from 'vue'
import type { PlantStyle, ShapeStyle } from '../domain/scene'
import ShapePattern from './ShapePattern.vue'
import type { Shape } from '../domain/shapes'
import type { Camera } from '../editor/camera'
import { worldToScreen } from '../editor/camera'
import { plantLines } from '../render/plantSymbol'
import { shapeEdges, shapeVertices } from '../geometry/primitives'

const props = defineProps<{
  shape: Shape
  camera: Camera
  appearance?: ShapeStyle
  selected?: boolean
  plant?: PlantStyle
  pathWidthMm?: number
  worldPattern?: boolean
  patternId?: string
}>()
const localPatternId = useId()
const activePatternId = computed(() => props.patternId ?? localPatternId)
const patternStep = computed(() => props.worldPattern ? Math.max(4, 600 * props.camera.scale) : 12)
const outline = computed(() => {
  const appearance = props.appearance
  if (!appearance) return undefined
  const filled = appearance.fillEnabled !== false
  return {
    '--object-fill': !filled ? 'none' : appearance.pattern === 'solid' ? appearance.fill : `url(#${activePatternId.value})`,
    '--object-opacity': filled ? appearance.opacity : 0,
    '--object-stroke': appearance.stroke,
    '--object-width': Math.max(0, appearance.strokeMm * 4),
    '--object-dash': { solid: 'none', dashed: '6 4', dotted: '1 3' }[appearance.strokeType],
  }
})
const shape = computed(() => props.shape)
const points = computed(() => shapeVertices(shape.value).map((vertex) => {
  const { x, y } = worldToScreen(props.camera, vertex)
  return `${x},${y}`
}).join(' '))

const curvedPath = computed(() => {
  const value = props.shape
  if (value.kind !== 'polygon' && value.kind !== 'line') return
  const hasCurves = value.kind === 'polygon'
    ? value.vertices.some(({ bendMm, roundMm }) => bendMm || roundMm)
    : value.vertices.slice(0, -1).some(({ bendMm }) => bendMm)
  if (!hasCurves) return
  const edges = shapeEdges(value)
  if (!edges.length) return
  const start = worldToScreen(props.camera, edges[0].start)
  const commands = [`M${start.x} ${start.y}`, ...edges.map((edge) => {
    const end = worldToScreen(props.camera, edge.end)
    if (!edge.arc) return `L${end.x} ${end.y}`
    const radius = edge.arc.radius * props.camera.scale
    return `A${radius} ${radius} 0 ${Number(Math.abs(edge.arc.sweep) > Math.PI)} ${Number(edge.arc.sweep < 0)} ${end.x} ${end.y}`
  })]
  if (value.kind === 'polygon') commands.push('Z')
  return commands.join(' ')
})

const origin = computed(() => {
  const value = shape.value
  if (value.kind === 'rectangle') return worldToScreen(props.camera, {
    x: value.origin.x, y: value.origin.y + value.lengthMm,
  })
  if (value.kind === 'circle' || value.kind === 'ellipse') return worldToScreen(props.camera, value.center)
  return { x: 0, y: 0 }
})
const plantMarks = computed(() => {
  const shape = props.shape
  if (shape.kind !== 'circle' || !props.plant) return []
  return plantLines(shape.center, shape.radiusMm, props.plant.symbol).map(({ start, end }) => ({
    start: worldToScreen(props.camera, start), end: worldToScreen(props.camera, end),
  }))
})
</script>

<template>
  <g
    :class="{ 'selected-mark': selected, 'styled-mark': appearance }"
    :style="outline"
  >
    <defs v-if="!patternId && appearance && appearance.fillEnabled !== false && appearance.pattern !== 'solid'">
      <ShapePattern
        :id="activePatternId"
        :style-definition="appearance"
        :step="patternStep"
        :offset-x="worldPattern ? camera.offset.x : undefined"
        :offset-y="worldPattern ? camera.offset.y : undefined"
      />
    </defs>
    <rect
      v-if="shape.kind === 'rectangle' && shape.angle === 0"
      class="shape-mark"
      :x="origin.x"
      :y="origin.y"
      :width="shape.widthMm * camera.scale"
      :height="shape.lengthMm * camera.scale"
    />
    <circle
      v-else-if="shape.kind === 'circle'"
      class="shape-mark"
      :cx="origin.x"
      :cy="origin.y"
      :r="shape.radiusMm * camera.scale"
    />
    <ellipse
      v-else-if="shape.kind === 'ellipse'"
      class="shape-mark"
      :cx="origin.x"
      :cy="origin.y"
      :rx="shape.radiusXMm * camera.scale"
      :ry="shape.radiusYMm * camera.scale"
      :transform="shape.angle ? `rotate(${-shape.angle} ${origin.x} ${origin.y})` : undefined"
    />
    <g
      v-else-if="shape.kind === 'line' && pathWidthMm"
      class="walkway-mark"
    >
      <template v-if="curvedPath">
        <path
          :d="curvedPath"
          :stroke-width="pathWidthMm * camera.scale + (appearance?.strokeMm ?? .35) * 4"
          class="walkway-border"
        />
        <path
          :d="curvedPath"
          :stroke-width="pathWidthMm * camera.scale"
          class="walkway-fill"
        />
      </template>
      <template v-else>
        <polyline
          :points="points"
          :stroke-width="pathWidthMm * camera.scale + (appearance?.strokeMm ?? .35) * 4"
          class="walkway-border"
        />
        <polyline
          :points="points"
          :stroke-width="pathWidthMm * camera.scale"
          class="walkway-fill"
        />
      </template>
    </g>
    <path
      v-else-if="shape.kind === 'line' && curvedPath"
      class="shape-mark open-shape"
      :d="curvedPath"
    />
    <polyline
      v-else-if="shape.kind === 'line'"
      class="shape-mark open-shape"
      :points="points"
    />
    <path
      v-else-if="curvedPath"
      class="shape-mark"
      :d="curvedPath"
    />
    <polygon
      v-else
      class="shape-mark"
      :points="points"
    />
    <g
      v-if="plantMarks.length"
      class="plant-symbol"
      pointer-events="none"
    >
      <line
        v-for="(mark, index) in plantMarks"
        :key="index"
        :x1="mark.start.x"
        :y1="mark.start.y"
        :x2="mark.end.x"
        :y2="mark.end.y"
      />
      <circle
        :cx="origin.x"
        :cy="origin.y"
        :r="selected ? 3.5 : 2"
      />
    </g>
  </g>
</template>
