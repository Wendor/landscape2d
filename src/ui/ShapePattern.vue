<script setup lang="ts">
import type { ShapeStyle } from '../domain/scene'

defineProps<{
  id: string
  styleDefinition: ShapeStyle
  step: number
  offsetX?: number
  offsetY?: number
}>()
</script>

<template>
  <pattern
    v-if="styleDefinition.pattern !== 'solid'"
    :id="id"
    :width="step"
    :height="step"
    viewBox="0 0 12 12"
    patternUnits="userSpaceOnUse"
    :patternTransform="offsetX !== undefined && offsetY !== undefined ? `translate(${offsetX} ${offsetY})` : undefined"
  >
    <rect
      width="12"
      height="12"
      :fill="styleDefinition.fill"
    />
    <g
      :stroke="styleDefinition.stroke"
      stroke-width=".65"
      opacity=".65"
      fill="none"
    >
      <path
        v-if="styleDefinition.pattern === 'diagonal' || styleDefinition.pattern === 'cross' || styleDefinition.pattern === 'diamonds'"
        d="M -1 13 L 13 -1 M -1 1 L 1 -1 M 11 13 L 13 11"
      />
      <path
        v-if="styleDefinition.pattern === 'cross' || styleDefinition.pattern === 'diamonds'"
        d="M -1 -1 L 13 13 M -1 11 L 1 13 M 11 -1 L 13 1"
      />
      <path
        v-if="styleDefinition.pattern === 'grid'"
        d="M 0 0 H 12 M 0 0 V 12"
      />
      <path
        v-if="styleDefinition.pattern === 'pavers'"
        d="M 0 0 H 12 M 0 6 H 12 M 3 0 V 6 M 9 6 V 12"
      />
      <path
        v-if="styleDefinition.pattern === 'boardsH'"
        d="M0 0 H12 M0 6 H12"
      />
      <path
        v-if="styleDefinition.pattern === 'boardsV'"
        d="M0 0 V12 M6 0 V12"
      />
      <circle
        v-if="styleDefinition.pattern === 'dots'"
        cx="6"
        cy="6"
        r="1"
        :fill="styleDefinition.stroke"
      />
    </g>
  </pattern>
</template>
