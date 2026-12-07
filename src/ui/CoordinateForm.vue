<script setup lang="ts">
import { ref, watch } from 'vue'
import type { Point } from '../domain/shapes'
import { triangulate } from '../geometry/triangulation'
import { parseLength } from '../domain/units'

const props = defineProps<{ from?: Point; position?: Point; editing?: boolean; points?: Point[] }>()
const emit = defineEmits<{ submit: [point: Point] }>()
const mode = ref('coordinates')
const first = ref(0)
const second = ref(1)
const radiusA = ref('')
const radiusB = ref('')
const side = ref(0)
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
  if (mode.value === 'triangulation') {
    const a = props.points?.[first.value]
    const b = props.points?.[second.value]
    const ra = parseLength(radiusA.value)
    const rb = parseLength(radiusB.value)
    if (!a || !b || !ra.ok || !rb.ok) { error.value = 'Выберите две точки и задайте расстояния.'; return }
    const result = triangulate(a, b, ra.value, rb.value)
    if (!result.ok) { error.value = result.error; return }
    emit('submit', result.value[side.value] ?? result.value[0]!)
    return
  }
  if (mode.value === 'relative' && props.from && !props.editing) {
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
      v-if="!editing && (from || (points?.length ?? 0) >= 2)"
      class="field"
    >
      Способ ввода
      <select v-model="mode">
        <option value="coordinates">Координаты</option>
        <option value="relative">Длина и направление</option>
        <option
          v-if="(points?.length ?? 0) >= 2"
          value="triangulation"
        >Засечка</option>
      </select>
    </label>
    <div
      v-if="mode === 'triangulation'"
      class="drawing-actions"
    >
      <label class="field">Первая точка<select v-model="first"><option
        v-for="(p, i) in points"
        :key="i"
        :value="i"
      >Вершина {{ i + 1 }} ({{ p.x / 1000 }}; {{ p.y / 1000 }})</option></select></label>
      <label class="field">Вторая точка<select v-model="second"><option
        v-for="(p, i) in points"
        :key="i"
        :value="i"
      >Вершина {{ i + 1 }} ({{ p.x / 1000 }}; {{ p.y / 1000 }})</option></select></label>
      <label class="field">Расстояние от первой точки<input
        v-model="radiusA"
        inputmode="decimal"
        placeholder="м"
      ></label>
      <label class="field">Расстояние от второй точки<input
        v-model="radiusB"
        inputmode="decimal"
        placeholder="м"
      ></label>
      <label class="field">Решение<select v-model="side"><option :value="0">Слева от первой ко второй</option><option :value="1">Справа от первой ко второй</option></select></label>
    </div>
    <div
      v-else-if="mode === 'relative' && from && !editing"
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
