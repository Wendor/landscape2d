<script setup lang="ts">
import { ref, watch } from 'vue'
import type { Point } from '../domain/shapes'
import { parseLength } from '../domain/units'

const props = defineProps<{ from?: Point; position?: Point; editing?: boolean }>()
const emit = defineEmits<{ submit: [point: Point] }>()
const relative = ref(false)
const x = ref('')
const y = ref('')
const length = ref('')
const angle = ref('')
const error = ref('')

watch(() => props.position, (position) => {
  if (position) {
    x.value = String(position.x / 1000).replace('.', ',')
    y.value = String(position.y / 1000).replace('.', ',')
    error.value = ''
  }
}, { immediate: true })

function submit() {
  error.value = ''
  if (relative.value && props.from && !props.editing) {
    const leg = parseLength(length.value)
    const rawAngle = angle.value.trim().replace('−', '-').replace(',', '.')
    const degrees = rawAngle ? Number(rawAngle) : NaN
    if (!leg.ok || leg.value <= 0 || !Number.isFinite(degrees)) {
      error.value = 'Укажите положительную длину и направление в градусах.'
      return
    }
    const radians = (degrees % 360) / 180 * Math.PI
    emit('submit', {
      x: props.from.x + leg.value * Math.cos(radians),
      y: props.from.y + leg.value * Math.sin(radians),
    })
    return
  }
  const parsedX = parseLength(x.value)
  const parsedY = parseLength(y.value)
  if (!parsedX.ok || !parsedY.ok) {
    error.value = 'Укажите X и Y в метрах, сантиметрах или миллиметрах.'
    return
  }
  emit('submit', { x: parsedX.value, y: parsedY.value })
}
</script>

<template>
  <form
    class="coordinate-form"
    @submit.prevent="submit"
  >
    <label
      v-if="from && !editing"
      class="field"
    >
      Способ ввода
      <select v-model="relative">
        <option :value="false">Координаты</option>
        <option :value="true">Длина и направление</option>
      </select>
    </label>
    <div
      v-if="relative && from && !editing"
      class="coordinate-row"
    >
      <label class="field">
        Длина стороны
        <input
          v-model="length"
          inputmode="decimal"
          placeholder="м"
        >
      </label>
      <label class="field">
        Направление
        <input
          v-model="angle"
          inputmode="decimal"
          placeholder="°"
        >
      </label>
    </div>
    <div
      v-else
      class="coordinate-row"
    >
      <label class="field">
        Координата X
        <input
          v-model="x"
          inputmode="decimal"
          placeholder="м"
        >
      </label>
      <label class="field">
        Координата Y
        <input
          v-model="y"
          inputmode="decimal"
          placeholder="м"
        >
      </label>
    </div>
    <p
      v-if="error"
      class="field-error"
      role="alert"
    >
      {{ error }}
    </p>
    <button
      type="submit"
      class="toolbar-button"
    >
      {{ editing ? 'Применить координаты' : 'Добавить точку' }}
    </button>
  </form>
</template>
