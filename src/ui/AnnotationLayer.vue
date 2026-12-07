<script setup lang="ts">
import { computed } from 'vue'
import { dimensionGeometry } from '../domain/annotations'
import type { Annotation, DimensionAnchor } from '../domain/annotations'
import type { Point } from '../domain/shapes'
import type { Camera } from '../editor/camera'
import { worldToScreen } from '../editor/camera'

const props = defineProps<{
  annotations: readonly Annotation[]
  picked: readonly DimensionAnchor[]
  camera: Camera
  scaleDenominator?: number
  placing?: boolean
  editable?: boolean
  dragDelta?: { id: string; part: 'body' | 'leader' | 'offset'; delta: Point }
}>()

const emit = defineEmits<{
  select: [id: string, event: MouseEvent]
  edit: [id: string]
  dragStart: [id: string, part: 'body' | 'leader' | 'offset', event: PointerEvent]
}>()

function shiftedPoint(noteId: string, point: Point, partMatch: 'body' | 'leader'): Point {
  const drag = props.dragDelta
  if (!drag || drag.id !== noteId) return point
  if (drag.part === 'body' || drag.part === partMatch) {
    return { x: point.x + drag.delta.x, y: point.y + drag.delta.y }
  }
  return point
}

const marks = computed(() => props.annotations.map((note) => {
  const screen = (point: { x: number; y: number }) => worldToScreen(props.camera, point)
  if (note.kind === 'text') {
    const label = screen(shiftedPoint(note.id, note.position, 'body'))
    const leaderWorld = note.leader ? shiftedPoint(note.id, note.leader, 'leader') : null
    const leader = leaderWorld ? screen(leaderWorld) : null
    return {
      id: note.id,
      kind: note.kind,
      lines: leader ? [{ start: leader, end: label }] : [],
      broken: false,
      label,
      leaderHandle: leader,
      size: Math.max(4, note.sizeMm * (props.scaleDenominator ?? 200) * props.camera.scale),
      content: note.text.split('\n'),
      angle: note.angle,
      centered: false,
    }
  }
  const drag = props.dragDelta?.id === note.id && props.dragDelta.part === 'offset' ? props.dragDelta.delta : undefined
  const baseGeom = dimensionGeometry(note)
  let previewNote = note
  if (drag) {
    const dx = baseGeom.end.x - baseGeom.start.x
    const dy = baseGeom.end.y - baseGeom.start.y
    const len = Math.hypot(dx, dy)
    if (len > 0) {
      const nx = -dy / len
      const ny = dx / len
      previewNote = { ...note, offsetMm: note.offsetMm + drag.x * nx + drag.y * ny }
    }
  }
  const geometry = dimensionGeometry(previewNote)
  const start = screen(geometry.start)
  const end = screen(geometry.end)
  const denominator = props.scaleDenominator ?? 200
  const size = Math.max(5, 2.9 * denominator * props.camera.scale)
  const tick = Math.max(2, Math.min(6, 0.8 * denominator * props.camera.scale))
  const ticks = [start, end].map(({ x, y }) => ({
    start: { x: x - tick, y: y + tick }, end: { x: x + tick, y: y - tick },
  }))
  const label = screen(geometry.textAt)
  return {
    id: note.id,
    kind: note.kind,
    broken: geometry.broken,
    label: { x: label.x, y: label.y - Math.max(4, size * 0.55) },
    leaderHandle: null,
    size,
    lines: [...geometry.lines.map(({ start, end }) => ({ start: screen(start), end: screen(end) })), ...ticks],
    content: [geometry.text],
    angle: 0,
    centered: true,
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
      :class="{ 'broken-annotation': mark.broken }"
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
      />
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
