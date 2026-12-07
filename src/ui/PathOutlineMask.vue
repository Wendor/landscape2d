<script setup lang="ts">
import { computed } from 'vue'
import type { Bounds } from '../geometry/primitives'

const props = defineProps<{
  id: string
  trace: string
  bounds: Bounds
  width: number
  border: number
}>()
const pad = computed(() => (props.width + props.border) / 2 + 1)
const x = computed(() => props.bounds.min.x - pad.value)
const y = computed(() => props.bounds.min.y - pad.value)
const regionWidth = computed(() => props.bounds.max.x - props.bounds.min.x + 2 * pad.value)
const regionHeight = computed(() => props.bounds.max.y - props.bounds.min.y + 2 * pad.value)
</script>

<template>
  <mask
    :id="id"
    maskUnits="userSpaceOnUse"
    :x="x"
    :y="y"
    :width="regionWidth"
    :height="regionHeight"
  >
    <rect
      :x="x"
      :y="y"
      :width="regionWidth"
      :height="regionHeight"
      fill="white"
    />
    <path
      :d="trace"
      fill="none"
      stroke="black"
      :stroke-width="width"
      stroke-linecap="round"
      stroke-linejoin="round"
    />
  </mask>
</template>
