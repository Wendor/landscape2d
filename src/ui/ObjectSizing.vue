<script setup lang="ts">
import { ref, watch } from 'vue'
import { resizeObject } from '../catalog/catalog'
import type { SceneObject, PlantSymbol } from '../domain/scene'
import { parseLength } from '../domain/units'

const props = defineProps<{ object: SceneObject; live?: boolean; embedded?: boolean }>()
const emit = defineEmits<{ apply: [shape: SceneObject] }>()
const width = ref('')
const length = ref('')
const angle = ref('')
const diameter = ref('')
const error = ref('')

watch(() => props.object, (shape) => {
  if (shape.kind === 'rectangle') {
    width.value = String(shape.widthMm / 1000)
    length.value = String(shape.lengthMm / 1000)
    angle.value = String(shape.angle)
  } else if (shape.kind === 'ellipse') {
    width.value = String(shape.radiusXMm * 2 / 1000)
    length.value = String(shape.radiusYMm * 2 / 1000)
    angle.value = String(shape.angle)
  } else if (shape.kind === 'circle') {
    diameter.value = String(shape.radiusMm * 2 / 1000)
  } else if (shape.pathWidthMm) width.value = String(shape.pathWidthMm / 1000)
  error.value = ''
}, { immediate: true })

function parsedResult() {
  const shape = props.object
  const w = parseLength(width.value)
  const l = parseLength(length.value)
  const d = parseLength(diameter.value)
  const degrees = angle.value.trim() ? Number(angle.value.replace(',', '.')) : NaN
  return resizeObject(shape, {
    widthMm: w.ok ? w.value : NaN,
    lengthMm: l.ok ? l.value : NaN,
    diameterMm: d.ok ? d.value : NaN,
    angle: degrees,
    pathWidthMm: w.ok ? w.value : NaN,
  })
}

function submit() {
  const result = parsedResult()
  if (!result.ok) error.value = result.error
  else {
    error.value = ''
    emit('apply', result.value)
  }
}

function onLiveInput() {
  if (!props.live) return
  const result = parsedResult()
  if (result.ok) {
    error.value = ''
    emit('apply', result.value)
  }
}

function commitOnBlur() {
  if (props.live) return
  const result = parsedResult()
  if (result.ok) {
    error.value = ''
    emit('apply', result.value)
  }
}

function plantChange(update: { species?: string; symbol?: PlantSymbol }) {
  if (props.object.plant) emit('apply', { ...props.object, plant: { ...props.object.plant, ...update } })
}
</script>

<template>
  <component
    :is="embedded ? 'div' : 'details'"
    v-if="object.kind === 'rectangle' || object.kind === 'ellipse' || object.kind === 'circle' || object.pathWidthMm"
    :open="embedded ? undefined : true"
  >
    <summary v-if="!embedded">
      {{ object.plant ? 'Параметры растения' : 'Габариты' }}
    </summary>
    <form
      class="drawing-actions"
      @submit.prevent="submit"
    >
      <template v-if="object.kind === 'rectangle' || object.kind === 'ellipse'">
        <div class="coordinate-row">
          <label class="field">Ширина, м <input
            v-model="width"
            inputmode="decimal"
            @input="onLiveInput"
            @blur="commitOnBlur"
          ></label>
          <label class="field">Длина, м <input
            v-model="length"
            inputmode="decimal"
            @input="onLiveInput"
            @blur="commitOnBlur"
          ></label>
        </div>
        <label class="field">Угол, ° <input
          v-model="angle"
          inputmode="decimal"
          @input="onLiveInput"
          @blur="commitOnBlur"
        ></label>
      </template>
      <label
        v-else-if="object.kind === 'circle'"
        class="field"
      >
        {{ object.plant ? 'Диаметр кроны, м' : 'Диаметр, м' }}
        <input
          v-model="diameter"
          inputmode="decimal"
          @input="onLiveInput"
          @blur="commitOnBlur"
        >
      </label>
      <label
        v-else
        class="field"
      >
        Ширина дорожки, м
        <input
          v-model="width"
          inputmode="decimal"
          @input="onLiveInput"
          @blur="commitOnBlur"
        >
      </label>
      <button
        type="submit"
        class="toolbar-button"
      >
        Применить габариты
      </button>
    </form>
    <div
      v-if="object.plant"
      class="drawing-actions"
    >
      <label class="field">
        Вид растения
        <input
          :value="object.plant.species"
          @change="plantChange({ species: ($event.target as HTMLInputElement).value })"
        >
      </label>
      <label class="field">
        Условный знак
        <select
          :value="object.plant.symbol"
          @change="plantChange({ symbol: ($event.target as HTMLSelectElement).value as PlantSymbol })"
        >
          <option value="canopy">Ветвистая крона</option>
          <option value="round">Округлый куст</option>
          <option value="conifer">Хвойное</option>
          <option value="hedge">Стриженая крона</option>
          <option value="cloud">Облачко</option>
          <option value="radiant">Лучистое дерево</option>
          <option value="spiky">Колючее хвойное</option>
          <option value="branched">Ветвистое дерево</option>
          <option value="topiary">Квадратный топиар</option>
        </select>
      </label>
    </div>
    <p
      v-if="error"
      class="field-error"
      role="alert"
    >
      {{ error }}
    </p>
  </component>
</template>
