<script setup lang="ts">
import { computed, useId } from 'vue'
import { hatches, ink, pathData, printDash } from '../print/scene'
import type { PaperMark } from '../print/scene'
import { labelFontStack } from '../render/annotationLayout'
import PathOutlineMask from './PathOutlineMask.vue'

const props = defineProps<{ mark: PaperMark; overflow?: boolean }>()
const id = useId()
const outlineId = useId()
const path = computed(() => props.mark.kind === 'path' ? pathData(props.mark) : '')
const outline = computed(() => props.mark.kind === 'path' && props.mark.outline ? pathData({ ...props.mark, nodes: props.mark.outline }) : path.value)
const stripes = computed(() => props.mark.kind === 'path' && !props.overflow ? hatches(props.mark) : [])
</script>

<template>
  <line
    v-if="mark.kind === 'line'"
    :x1="mark.start.x"
    :y1="mark.start.y"
    :x2="mark.end.x"
    :y2="mark.end.y"
    :stroke="overflow ? '#b13d31' : mark.color ?? ink"
    :stroke-width="overflow ? .55 : mark.width"
  />
  <text
    v-else-if="mark.kind === 'text'"
    :x="mark.position.x"
    :y="mark.position.y"
    :font-size="mark.size"
    :font-family="mark.fontFamily ? labelFontStack(mark.fontFamily) : undefined"
    :font-weight="mark.bold ? 700 : undefined"
    :font-style="mark.italic ? 'italic' : undefined"
    :fill="overflow ? '#b13d31' : mark.color ?? ink"
    :transform="mark.angle ? `rotate(${-mark.angle} ${mark.position.x} ${mark.position.y})` : undefined"
  >
    {{ mark.text }}
  </text>
  <image
    v-else-if="mark.kind === 'image'"
    :href="mark.dataUrl"
    :x="mark.origin.x"
    :y="mark.origin.y"
    :width="mark.width"
    :height="mark.height"
    :opacity="mark.opacity"
    :transform="`rotate(${-mark.angle} ${mark.origin.x} ${mark.origin.y})`"
  />
  <g v-else>
    <path
      v-if="!overflow && mark.closed && mark.style.fillEnabled !== false && mark.style.opacity > 0"
      :d="path"
      :fill="mark.style.fill"
      :fill-opacity="mark.style.opacity"
      fill-rule="evenodd"
    />
    <template v-if="stripes.length">
      <defs>
        <clipPath :id="id">
          <path
            :d="path"
            clip-rule="evenodd"
          />
        </clipPath>
      </defs>
      <g
        :clip-path="`url(#${id})`"
        :opacity=".60 * mark.style.opacity"
      >
        <line
          v-for="(line, index) in stripes"
          :key="index"
          :x1="line.start.x"
          :y1="line.start.y"
          :x2="line.end.x"
          :y2="line.end.y"
          :stroke="line.color"
          :stroke-width="line.width"
        />
      </g>
    </template>
    <path
      v-if="!overflow && mark.width && mark.style.fillEnabled !== false && mark.style.opacity > 0"
      :d="path"
      fill="none"
      :stroke="mark.style.fill"
      :stroke-opacity="mark.style.opacity"
      :stroke-width="mark.width"
      stroke-linecap="round"
      stroke-linejoin="round"
    />
    <template v-if="overflow || (mark.style.strokeMm > 0 && (mark.style.strokeOpacity ?? 1) > 0)">
      <defs v-if="mark.width && !overflow">
        <PathOutlineMask
          :id="outlineId"
          :trace="path"
          :bounds="mark.bounds"
          :width="mark.width"
          :border="mark.style.strokeMm"
        />
      </defs>
      <path
        :d="outline"
        fill="none"
        :mask="mark.width && !overflow ? `url(#${outlineId})` : undefined"
        :stroke="overflow ? '#b13d31' : mark.style.stroke"
        :stroke-opacity="overflow ? 1 : mark.style.strokeOpacity ?? 1"
        :stroke-width="(mark.width ?? 0) + (overflow ? .65 : mark.style.strokeMm)"
        :stroke-dasharray="printDash[mark.style.strokeType].join(' ')"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
    </template>
  </g>
</template>
