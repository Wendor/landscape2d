<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { validatePlotSize } from '../domain/project'
import { parseLength } from '../domain/units'

const props = defineProps<{ widthMm: number; lengthMm: number; creating: boolean }>()
const emit = defineEmits<{
  apply: [widthMm: number, lengthMm: number]
  preview: [widthMm: number, lengthMm: number]
}>()

const widthText = ref('')
const lengthText = ref('')
const attempted = ref(false)

watch(() => [props.widthMm, props.lengthMm] as const, ([width, length]) => {
  widthText.value = String(width / 1000).replace('.', ',')
  lengthText.value = String(length / 1000).replace('.', ',')
  attempted.value = false
}, { immediate: true })

function readDimension(text: string) {
  const result = parseLength(text)
  if (result.ok && result.value <= 0) {
    return { ok: false, error: 'Размер должен быть больше нуля.' } as const
  }
  return result
}

const width = computed(() => readDimension(widthText.value))
const length = computed(() => readDimension(lengthText.value))
const validation = computed(() => width.value.ok && length.value.ok
  ? validatePlotSize(width.value.value, length.value.value)
  : null)
const error = computed(() => {
  if (!width.value.ok) return `Ширина. ${width.value.error}`
  if (!length.value.ok) return `Длина. ${length.value.error}`
  if (validation.value && !validation.value.ok) return validation.value.error
  return ''
})

watch([width, length, validation], ([newWidth, newLength, result]) => {
  if (props.creating && newWidth.ok && newLength.ok && result?.ok) {
    emit('preview', newWidth.value, newLength.value)
  }
})

function submit() {
  attempted.value = true
  if (width.value.ok && length.value.ok && validation.value?.ok) {
    emit('apply', width.value.value, length.value.value)
    attempted.value = false
  }
}

function commitOnBlur() {
  if (props.creating) return
  if (width.value.ok && length.value.ok && validation.value?.ok) {
    emit('apply', width.value.value, length.value.value)
    attempted.value = false
  }
}
</script>

<template>
  <form
    class="size-form"
    @submit.prevent="submit"
  >
    <div class="field">
      <label for="plot-width">Ширина участка</label>
      <div class="input-wrap">
        <input
          id="plot-width"
          v-model="widthText"
          inputmode="decimal"
          autocomplete="off"
          :aria-invalid="attempted && !width.ok"
          :aria-describedby="attempted && error ? 'size-error' : undefined"
          @blur="commitOnBlur"
        >
        <span
          v-if="!widthText.trim().endsWith('м')"
          aria-hidden="true"
        >м</span>
      </div>
    </div>
    <div class="field">
      <label for="plot-length">Длина участка</label>
      <div class="input-wrap">
        <input
          id="plot-length"
          v-model="lengthText"
          inputmode="decimal"
          autocomplete="off"
          :aria-invalid="attempted && !length.ok"
          :aria-describedby="attempted && error ? 'size-error' : undefined"
          @blur="commitOnBlur"
        >
        <span
          v-if="!lengthText.trim().endsWith('м')"
          aria-hidden="true"
        >м</span>
      </div>
    </div>
    <p
      v-if="attempted && error"
      id="size-error"
      class="field-error"
      role="alert"
    >
      {{ error }}
    </p>
    <button
      class="primary-button"
      type="submit"
    >
      {{ creating ? 'Создать участок' : 'Применить размеры' }}
    </button>
  </form>
</template>
