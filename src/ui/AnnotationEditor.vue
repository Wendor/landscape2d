<script setup lang="ts">
import { computed, ref } from 'vue'
import type { Annotation, DimensionAnchor } from '../domain/annotations'
import { dimensionGeometry, dimensionTextSize } from '../domain/annotations'
import { parseLength } from '../domain/units'
import { distance } from '../geometry/primitives'
import CoordinateForm from './CoordinateForm.vue'

const props = defineProps<{
  mode: Annotation['kind']
  existing?: Annotation
  points: readonly DimensionAnchor[]
  nextPoint: number
  leader: boolean
}>()
const emit = defineEmits<{
  choose: [index: number]
  leader: [active: boolean]
  point: [anchor: DimensionAnchor]
  apply: [annotation: Annotation]
  cancel: []
  remove: []
}>()
const text = ref(props.existing?.kind === 'text' ? props.existing.text : '')
const offset = ref(props.existing?.kind === 'dimension' ? String(props.existing.offsetMm / 1000) : '1')
const size = ref(String(props.existing?.kind === 'dimension'
  ? dimensionTextSize(props.existing) : props.existing?.sizeMm ?? (props.mode === 'dimension' ? 2.9 : 3.2)))
const angle = ref(props.existing?.kind === 'text' ? String(props.existing.angle) : '0')
const error = ref('')
const paired = computed(() => props.mode === 'dimension' || props.leader)
const broken = computed(() => props.mode === 'dimension' && props.points.some(({ lost }) => lost))

const dimensionLabel = computed(() => {
  const [first, second] = props.points
  return props.mode === 'dimension' && first && second
    ? dimensionGeometry({ id: '', kind: 'dimension', first, second, offsetMm: 0 }).text : ''
})

function submit() {
  error.value = ''
  const [first, second] = props.points
  const id = props.existing?.id ?? crypto.randomUUID()
  if (!first || (paired.value && !second)) {
    error.value = 'Укажите нужные точки на поле или введите координаты.'
    return
  }
  const millimetres = Number(size.value.trim().replace(',', '.'))
  if (!Number.isFinite(millimetres) || millimetres <= 0) {
    error.value = 'Укажите положительную высоту текста в миллиметрах.'
    return
  }
  if (props.mode === 'dimension') {
    const length = parseLength(offset.value)
    if (!length.ok || distance(first.point, second.point) <= .1) {
      error.value = 'Укажите две разные точки и смещение размерной линии.'
      return
    }
    emit('apply', { id, kind: 'dimension', first, second, offsetMm: length.value, sizeMm: millimetres })
  } else {
    const rotation = Number(angle.value.trim().replace(',', '.'))
    if (!text.value.trim() || !Number.isFinite(rotation)) {
      error.value = 'Введите текст и угол.'
      return
    }
    emit('apply', { id, kind: 'text', text: text.value.trim(), position: first.point, sizeMm: millimetres,
      angle: rotation, ...(props.leader ? { leader: second.point } : {}) })
  }
}
</script>

<template>
  <section
    class="drawing-actions"
    :aria-label="mode === 'dimension' ? 'Параметры размера' : 'Параметры подписи'"
  >
    <h2 class="panel-heading">
      {{ mode === 'dimension' ? 'Размер' : 'Подпись' }}
    </h2>
    <p
      v-if="broken"
      class="field-error"
      role="alert"
    >
      Связь с вершиной потеряна. Выберите точку заново.
    </p>
    <template v-if="mode === 'text'">
      <label class="field">Текст подписи <textarea
        v-model="text"
        rows="2"
      /></label>
      <label class="view-option">
        <input
          type="checkbox"
          :checked="leader"
          @change="emit('leader', ($event.target as HTMLInputElement).checked)"
        >
        Выноска
      </label>
      <div class="coordinate-row">
        <label class="field">Высота, мм <input
          v-model="size"
          inputmode="decimal"
        ></label>
        <label class="field">Угол, ° <input
          v-model="angle"
          inputmode="decimal"
        ></label>
      </div>
    </template>
    <label
      v-else
      class="field"
    >
      Смещение размерной линии
      <input
        v-model="offset"
        inputmode="decimal"
      >
    </label>
    <label
      v-if="mode === 'dimension'"
      class="field"
    >Высота размера, мм <input
      v-model="size"
      inputmode="decimal"
    ></label>
    <div
      v-if="paired"
      class="inline-actions"
    >
      <button
        type="button"
        class="toolbar-button"
        :aria-pressed="nextPoint === 0"
        @click="emit('choose', 0)"
      >
        {{ mode === 'text' ? 'Начало текста' : 'Первая точка' }}
      </button>
      <button
        type="button"
        class="toolbar-button"
        :aria-pressed="nextPoint === 1"
        :disabled="!points[0]"
        @click="emit('choose', 1)"
      >
        {{ mode === 'text' ? 'Цель выноски' : 'Вторая точка' }}
      </button>
    </div>
    <p>Поставьте точку на поле или введите координаты.</p>
    <CoordinateForm
      :position="points[nextPoint]?.point"
      @submit="emit('point', { point: $event })"
    />
    <p
      v-if="dimensionLabel"
      aria-label="Измеренное расстояние"
    >
      {{ dimensionLabel }}
    </p>
    <button
      type="button"
      class="primary-button"
      @click="submit"
    >
      {{ mode === 'dimension' ? 'Применить размер' : 'Применить подпись' }}
    </button>
    <p
      v-if="error"
      class="field-error"
      role="alert"
    >
      {{ error }}
    </p>
    <button
      v-if="existing"
      type="button"
      class="toolbar-button"
      @click="emit('remove')"
    >
      Удалить разметку
    </button>
    <button
      type="button"
      class="toolbar-button"
      @click="emit('cancel')"
    >
      Отменить разметку
    </button>
  </section>
</template>
