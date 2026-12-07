<script setup lang="ts">
import { computed, ref } from 'vue'
import type { SceneObject } from '../domain/scene'
import { arrayAlong, arrayGrid } from '../editor/arrays'
import { parseLength } from '../domain/units'
const props = defineProps<{ objects: SceneObject[] }>()
const emit = defineEmits<{ apply: [objects: SceneObject[]] }>()
const mode = ref('count'), count = ref(5), spacing = ref('0,8'), rows = ref(2), columns = ref(3), stepX = ref('2'), stepY = ref('3')
const error = ref('')
const axis = computed(() => props.objects.length === 2 ? props.objects.find(s => s.kind === 'line') : undefined)
const sample = computed(() => props.objects.find(s => s !== axis.value))
function run(grid: boolean) {
  if (!sample.value) return
  let result
  if (grid) {
    const x = parseLength(stepX.value), y = parseLength(stepY.value)
    if (!x.ok || !y.ok) { error.value = 'Проверьте шаги сетки.'; return }
    result = arrayGrid(sample.value, { columns: columns.value, rows: rows.value, stepX: x.value, stepY: y.value })
    if (result.ok) result.value = result.value.slice(1)
  } else {
    if (!axis.value) return
    const parsed = parseLength(spacing.value)
    if (mode.value === 'spacing' && !parsed.ok) { error.value = parsed.error; return }
    result = arrayAlong(sample.value, axis.value, mode.value === 'count' ? { count: count.value } : { spacingMm: parsed.ok ? parsed.value : 0 })
  }
  if (!result.ok) error.value = result.error
  else { error.value = ''; emit('apply', result.value) }
}
</script>

<template>
  <details
    v-if="sample && (objects.length === 1 || axis)"
    class="inspector-section"
  >
    <summary>Рядовая посадка / массив</summary>
    <div class="inspector-section-body">
      <template v-if="axis">
        <p>Образец: {{ sample.name }} · Ось: {{ axis.name }}</p>
        <label class="field">Способ размещения<select v-model="mode"><option value="count">По количеству</option><option value="spacing">По шагу</option></select></label>
        <label
          v-if="mode === 'count'"
          class="field"
        >Количество в ряду<input
          v-model.number="count"
          type="number"
          min="1"
          max="1000"
        ></label>
        <label
          v-else
          class="field"
        >Шаг посадки, м<input v-model="spacing"></label>
        <button
          type="button"
          class="toolbar-button"
          @click="run(false)"
        >
          Создать ряд вдоль линии
        </button>
      </template>
      <template v-else-if="objects.length === 1">
        <p>Для ряда выделите образец и линию/дугу с Shift. Для сетки задайте строки, столбцы и шаг.</p>
        <label class="field">Столбцы<input
          v-model.number="columns"
          type="number"
          min="1"
          max="1000"
        ></label>
        <label class="field">Строки<input
          v-model.number="rows"
          type="number"
          min="1"
          max="1000"
        ></label>
        <label class="field">Шаг X, м<input v-model="stepX"></label>
        <label class="field">Шаг Y, м<input v-model="stepY"></label>
        <button
          type="button"
          class="toolbar-button"
          @click="run(true)"
        >
          Создать сетку
        </button>
      </template>
      <p
        v-if="error"
        class="field-error"
        role="alert"
      >
        {{ error }}
      </p>
    </div>
  </details>
</template>
