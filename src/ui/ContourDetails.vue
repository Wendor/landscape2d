<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { Line, Point, Polygon } from '../domain/shapes'
import type { Result } from '../domain/units'
import { formatMetres, parseLength } from '../domain/units'
import {
  bendEdge, cornerLimit, insertVertex, rectifyLine, rectifyPolygon, removeVertex, roundCorner,
} from '../geometry/contourEditing'
import CoordinateForm from './CoordinateForm.vue'

type Contour = Polygon | Line

const props = defineProps<{ contour: Contour; selected?: string }>()
const emit = defineEmits<{
  select: [id: string]
  move: [id: string, point: Point]
  preview: [contour?: Contour]
  apply: [contour: Contour]
}>()
const edge = ref('')
const bend = ref('0')
const radius = ref('0')
const error = ref('')
const pending = ref<'bend' | 'radius'>()
const vertex = computed(() => props.contour.vertices.find(({ id }) => id === props.selected))
const edgeOptions = computed(() =>
  props.contour.kind === 'line' ? props.contour.vertices.slice(0, -1) : props.contour.vertices,
)

watch(() => [props.contour, edge.value] as const, () => {
  const edges = edgeOptions.value
  const side = edges.find(({ id }) => id === edge.value) ?? edges[0]
  if (!side) return
  edge.value = side.id
  bend.value = String((side.bendMm ?? 0) / 1000).replace('.', ',')
  pending.value = undefined
}, { immediate: true })

watch(vertex, (next) => {
  radius.value = String((next?.roundMm ?? 0) / 1000).replace('.', ',')
  pending.value = undefined
}, { immediate: true })

const limit = computed(() =>
  props.contour.kind === 'polygon' && vertex.value ? cornerLimit(props.contour, vertex.value.id) : 0,
)
const proposed = computed<Result<Contour> | undefined>(() => {
  if (pending.value === 'bend') {
    const value = parseLength(bend.value)
    return value.ok ? bendEdge(props.contour, edge.value, value.value) : value
  }
  if (pending.value === 'radius' && props.contour.kind === 'polygon' && vertex.value) {
    const value = parseLength(radius.value)
    return value.ok ? roundCorner(props.contour, vertex.value.id, value.value) : value
  }
  return undefined
})

watch(proposed, (sample) => emit('preview', sample?.ok ? sample.value : undefined))

function apply(result?: Result<Contour>) {
  if (!result) return
  if (result.ok) {
    error.value = ''
    pending.value = undefined
    emit('apply', result.value)
  } else error.value = result.error
}

function applyLimit() {
  const selected = vertex.value
  if (props.contour.kind === 'polygon' && selected) {
    apply(roundCorner(props.contour, selected.id, Math.floor(limit.value * 10) / 10))
  }
}
</script>

<template>
  <div class="drawing-actions">
    <label class="field">
      Вершина
      <select
        :value="selected"
        @change="emit('select', ($event.target as HTMLSelectElement).value)"
      >
        <option
          v-for="(node, index) in contour.vertices"
          :key="node.id"
          :value="node.id"
        >Вершина {{ index + 1 }}</option>
      </select>
    </label>
    <CoordinateForm
      v-if="vertex"
      :position="vertex"
      editing
      @submit="emit('move', vertex.id, $event)"
    />
    <details v-if="contour.kind === 'polygon'">
      <summary>Скругление угла</summary>
      <form
        class="drawing-actions"
        @submit.prevent="apply(proposed)"
      >
        <label class="field">
          Радиус скругления
          <input
            v-model="radius"
            inputmode="decimal"
            @input="pending = 'radius'"
          >
        </label>
        <p>Предел {{ formatMetres(limit) }}</p>
        <button
          type="submit"
          class="toolbar-button"
          :disabled="pending !== 'radius' || !proposed?.ok"
        >
          Применить радиус
        </button>
        <button
          v-if="pending === 'radius' && proposed && !proposed.ok && limit > 0"
          type="button"
          class="toolbar-button"
          @click="applyLimit"
        >
          Применить предел
        </button>
      </form>
    </details>
    <details>
      <summary>Изгиб ребра</summary>
      <form
        class="drawing-actions"
        @submit.prevent="apply(proposed)"
      >
        <label class="field">
          Ребро
          <select v-model="edge">
            <option
              v-for="(node, index) in edgeOptions"
              :key="node.id"
              :value="node.id"
            >Ребро {{ index + 1 }}</option>
          </select>
        </label>
        <label class="field">
          Прогиб ребра
          <input
            v-model="bend"
            inputmode="decimal"
            @input="pending = 'bend'"
          >
        </label>
        <button
          type="submit"
          class="toolbar-button"
          :disabled="pending !== 'bend' || !proposed?.ok"
        >
          Применить изгиб
        </button>
        <button
          type="button"
          class="toolbar-button"
          @click="apply(insertVertex(contour, edge))"
        >
          Добавить вершину на ребре
        </button>
      </form>
    </details>
    <button
      type="button"
      class="toolbar-button"
      @click="apply(contour.kind === 'polygon' ? rectifyPolygon(contour) : rectifyLine(contour))"
    >
      Выровнять углы (90°)
    </button>
    <button
      v-if="vertex && (contour.kind === 'polygon' || contour.vertices.length > 2)"
      type="button"
      class="toolbar-button"
      @click="apply(removeVertex(contour, vertex.id))"
    >
      Удалить вершину
    </button>
    <p
      v-if="error || (proposed && !proposed.ok)"
      class="field-error"
      role="alert"
    >
      {{ error || (proposed && !proposed.ok ? proposed.error : '') }}
    </p>
  </div>
</template>
