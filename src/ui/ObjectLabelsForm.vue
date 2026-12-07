<script setup lang="ts">
import { ref, watch } from 'vue'
import type { ObjectLabelOptions, SceneObject } from '../domain/scene'
import { parseLength } from '../domain/units'
import { automaticLabelSize, hasMeasurableEdges } from '../render/annotationLayout'

const props = defineProps<{ object: SceneObject; writable: boolean }>()
const emit = defineEmits<{ update: [settings: Partial<ObjectLabelOptions>] }>()
const size = ref('')
const x = ref('')
const y = ref('')
const error = ref('')

watch(() => props.object.labelLayout, (layout) => {
  size.value = String(layout?.sizeMm ?? automaticLabelSize)
  x.value = String((layout?.offset?.x ?? 0) / 1000)
  y.value = String((layout?.offset?.y ?? 0) / 1000)
}, { immediate: true })

function apply() {
  const sizeMm = Number(size.value.trim().replace(',', '.'))
  const offsetX = parseLength(x.value)
  const offsetY = parseLength(y.value)
  if (!Number.isFinite(sizeMm) || sizeMm < 1 || sizeMm > 20 || !offsetX.ok || !offsetY.ok) {
    error.value = 'Укажите высоту текста от 1 до 20 мм и смещение в метрах.'
    return
  }
  error.value = ''
  const offset = offsetX.value || offsetY.value ? { x: offsetX.value, y: offsetY.value } : undefined
  emit('update', { labelLayout: { sizeMm, ...(offset ? { offset } : {}) } })
}
</script>

<template>
  <details
    class="inspector-section object-labels-section"
    open
  >
    <summary>Размеры и подписи</summary>
    <fieldset
      class="label-settings"
      :disabled="!writable"
      aria-label="Настройки размеров и подписей"
    >
      <div class="inline-actions">
        <label class="view-option"><input
          type="checkbox"
          :checked="!!object.showLabel"
          @change="emit('update', { showLabel: ($event.target as HTMLInputElement).checked })"
        > Подпись на объекте</label>
        <label
          v-if="object.kind !== 'line'"
          class="view-option"
        ><input
          type="checkbox"
          :checked="!!object.showArea"
          @change="emit('update', { showArea: ($event.target as HTMLInputElement).checked })"
        > Площадь на объекте</label>
        <label
          v-if="hasMeasurableEdges(object)"
          class="view-option"
        ><input
          type="checkbox"
          :checked="!!object.showDimensions"
          @change="emit('update', { showDimensions: ($event.target as HTMLInputElement).checked })"
        > Постоянные размеры сторон</label>
      </div>
      <template v-if="object.showLabel || object.showArea || object.showDimensions">
        <label class="field">Высота подписи, мм<input
          v-model="size"
          inputmode="decimal"
        ></label>
        <div
          v-if="object.showLabel || object.showArea"
          class="coordinate-row"
        >
          <label class="field">Смещение подписи по X, м<input
            v-model="x"
            inputmode="decimal"
          ></label>
          <label class="field">Смещение подписи по Y, м<input
            v-model="y"
            inputmode="decimal"
          ></label>
        </div>
        <button
          type="button"
          class="toolbar-button compact"
          @click="apply"
        >
          Применить оформление подписи
        </button>
        <p
          v-if="error"
          class="field-error"
          role="alert"
        >
          {{ error }}
        </p>
      </template>
    </fieldset>
  </details>
</template>
