<script setup lang="ts">
import { computed } from 'vue'
import { dimensionGeometry } from '../domain/annotations'
import type { Annotation, DimensionAnchor } from '../domain/annotations'
import type { Camera } from '../editor/camera'
import { worldToScreen } from '../editor/camera'
import { annotationLabelSize, dimensionLabelGap, labelFontStack } from '../render/annotationLayout'

const props = defineProps<{
  annotations: readonly Annotation[]
  picked: readonly DimensionAnchor[]
  camera: Camera
  scaleDenominator?: number
  placing?: boolean
  editable?: boolean
  activeNoteId?: string
}>()

const emit = defineEmits<{
  select: [id: string, event: MouseEvent]
  edit: [id: string]
  dragStart: [id: string, part: 'body' | 'leader' | 'offset', event: PointerEvent]
}>()

const marks = computed(() => props.annotations.map((note) => {
  const screen = (point: { x: number; y: number }) => worldToScreen(props.camera, point)
  const textScale = (props.scaleDenominator ?? 200) * props.camera.scale
  const size = annotationLabelSize(note, textScale, true)
  if (note.kind === 'text') {
    const label = screen(note.position)
    const leader = note.leader ? screen(note.leader) : null
    return {
      id: note.id,
      kind: note.kind,
      lines: leader ? [{ start: leader, end: label }] : [],
      broken: false,
      label,
      leaderHandle: leader,
      size,
      content: note.text.split('\n'),
      angle: note.angle,
      centered: false,
      color: note.color,
      fontFamily: note.fontFamily,
      bold: note.bold,
      italic: note.italic,
    }
  }
  const geometry = dimensionGeometry(note)
  const start = screen(geometry.start)
  const end = screen(geometry.end)
  const tick = Math.max(2, Math.min(6, .8 * textScale))
  const ticks = [start, end].map(({ x, y }) => ({
    start: { x: x - tick, y: y + tick }, end: { x: x + tick, y: y - tick },
  }))
  const label = screen(geometry.textAt)
  return {
    id: note.id,
    kind: note.kind,
    broken: geometry.broken,
    label: { x: label.x, y: label.y - dimensionLabelGap(size, true) },
    leaderHandle: null,
    size,
    lines: [...geometry.lines.map(({ start, end }) => ({ start: screen(start), end: screen(end) })), ...ticks],
    content: [geometry.text],
    angle: 0,
    centered: true,
    color: undefined,
    fontFamily: undefined,
    bold: undefined,
    italic: undefined,
  }
}))
</script>

<template>
  <g
    class="annotation-layer"
    :pointer-events="placing || !editable ? 'none' : undefined"
  >
    <g
      v-for="mark in marks"
      :key="mark.id"
      class="annotation-mark"
      :class="{ 'broken-annotation': mark.broken, 'active-annotation': mark.id === activeNoteId }"
      :data-note-id="mark.id"
      @pointerdown.stop="emit('dragStart', mark.id, mark.kind === 'dimension' ? 'offset' : 'body', $event)"
      @click.stop="emit('select', mark.id, $event)"
      @dblclick.stop="emit('edit', mark.id)"
    >
      <line
        v-for="(line, index) in mark.lines"
        :key="index"
        :x1="line.start.x"
        :y1="line.start.y"
        :x2="line.end.x"
        :y2="line.end.y"
      />
      <text
        :transform="`rotate(${-mark.angle} ${mark.label.x} ${mark.label.y})`"
        :font-size="mark.size"
        :text-anchor="mark.centered ? 'middle' : undefined"
        :style="{
          fill: mark.color || undefined,
          fontFamily: mark.fontFamily ? labelFontStack(mark.fontFamily) : undefined,
          fontWeight: mark.bold ? 700 : undefined,
          fontStyle: mark.italic ? 'italic' : undefined,
        }"
      >
        <tspan
          v-for="(text, index) in mark.content"
          :key="index"
          :x="mark.label.x"
          :y="mark.label.y + index * mark.size * 1.25"
        >
          {{ text }}
        </tspan>
      </text>
      <circle
        v-if="mark.leaderHandle"
        class="annotation-leader-handle"
        :cx="mark.leaderHandle.x"
        :cy="mark.leaderHandle.y"
        r="4"
        @pointerdown.stop="emit('dragStart', mark.id, 'leader', $event)"
      >
        <title>Перетащите точку выноски (Shift — выровнять угол 45°)</title>
      </circle>
    </g>
    <circle
      v-for="(point, index) in picked"
      :key="index"
      class="snap-marker"
      :cx="worldToScreen(camera, point.point).x"
      :cy="worldToScreen(camera, point.point).y"
      r="5"
    />
  </g>
</template>
