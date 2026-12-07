<script setup lang="ts">
import { ref, watch } from 'vue'
import type { TextFontFamily } from '../domain/annotations'
import type { ObjectLabelOptions, SceneObject } from '../domain/scene'
import type { Point } from '../domain/shapes'
import { parseLength } from '../domain/units'
import { automaticLabelSize, hasMeasurableEdges } from '../render/annotationLayout'

const props = defineProps<{
  object: SceneObject
  writable: boolean
  livePreview?: { offset: Point; angle: number }
}>()
const emit = defineEmits<{ update: [settings: Partial<ObjectLabelOptions>] }>()
const size = ref('')
const x = ref('')
const y = ref('')
const angle = ref('')
const color = ref('')
const fontFamily = ref<TextFontFamily>('sans')
const bold = ref(false)
const italic = ref(false)
const error = ref('')

watch(() => props.object.labelLayout, (layout) => {
  size.value = String(layout?.sizeMm ?? automaticLabelSize)
  x.value = String((layout?.offset?.x ?? 0) / 1000)
  y.value = String((layout?.offset?.y ?? 0) / 1000)
  angle.value = String(layout?.angle ?? 0)
  color.value = layout?.color ?? ''
  fontFamily.value = layout?.fontFamily ?? 'sans'
  bold.value = !!layout?.bold
  italic.value = !!layout?.italic
}, { immediate: true })

watch(() => props.livePreview, (preview) => {
  if (!preview) return
  x.value = String(Math.round(preview.offset.x) / 1000)
  y.value = String(Math.round(preview.offset.y) / 1000)
  angle.value = String(preview.angle)
})

function emitLayout() {
  const sizeMm = Number(size.value.trim().replace(',', '.'))
  const offsetX = parseLength(x.value)
  const offsetY = parseLength(y.value)
  const angleDeg = Number(angle.value.trim().replace(',', '.'))
  if (!Number.isFinite(sizeMm) || sizeMm < 1 || sizeMm > 20 || !offsetX.ok || !offsetY.ok || !Number.isFinite(angleDeg)) {
    error.value = 'Укажите высоту текста от 1 до 20 мм, смещение в метрах и угол.'
    return
  }
  error.value = ''
  const offset = offsetX.value || offsetY.value ? { x: offsetX.value, y: offsetY.value } : undefined
  const normalizedAngle = Math.round(((angleDeg % 360) + 360) % 360 * 10) / 10
  emit('update', {
    labelLayout: {
      sizeMm,
      ...(offset ? { offset } : {}),
      ...(normalizedAngle ? { angle: normalizedAngle } : {}),
      ...(color.value ? { color: color.value } : {}),
      ...(fontFamily.value !== 'sans' ? { fontFamily: fontFamily.value } : {}),
      ...(bold.value ? { bold: true } : {}),
      ...(italic.value ? { italic: true } : {}),
    },
  })
}

function onColorInput(event: Event) {
  color.value = (event.target as HTMLInputElement).value
  emitLayout()
}

function resetColor() {
  color.value = ''
  emitLayout()
}

function toggleBold() {
  bold.value = !bold.value
  emitLayout()
}

function toggleItalic() {
  italic.value = !italic.value
  emitLayout()
}

function resetPlacement() {
  const sizeMm = Number(size.value.trim().replace(',', '.'))
  const validSize = Number.isFinite(sizeMm) && sizeMm >= 1 && sizeMm <= 20 ? sizeMm : automaticLabelSize
  x.value = '0'
  y.value = '0'
  angle.value = '0'
  error.value = ''
  emit('update', {
    labelLayout: {
      sizeMm: validSize,
      ...(color.value ? { color: color.value } : {}),
      ...(fontFamily.value !== 'sans' ? { fontFamily: fontFamily.value } : {}),
      ...(bold.value ? { bold: true } : {}),
      ...(italic.value ? { italic: true } : {}),
    },
  })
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
      <div class="label-options-list">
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
        <div class="coordinate-row">
          <label class="field">Высота подписи, мм<input
            v-model="size"
            inputmode="decimal"
            @input="emitLayout"
          ></label>
          <label
            v-if="object.showLabel || object.showArea"
            class="field"
          >Угол, °<input
            v-model="angle"
            inputmode="decimal"
            @input="emitLayout"
          ></label>
        </div>
        <template v-if="object.showLabel || object.showArea">
          <div class="coordinate-row">
            <label class="field">Смещение подписи по X, м<input
              v-model="x"
              inputmode="decimal"
              @input="emitLayout"
            ></label>
            <label class="field">Смещение подписи по Y, м<input
              v-model="y"
              inputmode="decimal"
              @input="emitLayout"
            ></label>
          </div>
          <label class="field">Шрифт
            <select
              v-model="fontFamily"
              aria-label="Шрифт"
              @change="emitLayout"
            >
              <option value="sans">Без засечек</option>
              <option value="serif">С засечками</option>
              <option value="mono">Моноширинный</option>
            </select>
          </label>
          <div class="text-style-row">
            <label class="field">Цвет текста
              <span class="text-color-row">
                <input
                  type="color"
                  class="color-swatch-input"
                  :value="color || '#24342d'"
                  aria-label="Цвет текста"
                  @input="onColorInput"
                >
                <button
                  v-if="color"
                  type="button"
                  class="toolbar-button compact"
                  @click="resetColor"
                >Сброс</button>
              </span>
            </label>
            <div class="inline-actions">
              <button
                type="button"
                class="toolbar-button compact style-toggle-button"
                aria-label="Жирный"
                :aria-pressed="bold"
                @click="toggleBold"
              >
                <strong>Ж</strong>
              </button>
              <button
                type="button"
                class="toolbar-button compact style-toggle-button"
                aria-label="Курсив"
                :aria-pressed="italic"
                @click="toggleItalic"
              >
                <em>К</em>
              </button>
            </div>
          </div>
        </template>
        <div
          v-if="object.labelLayout?.offset || object.labelLayout?.angle"
          class="inline-actions"
        >
          <button
            type="button"
            class="toolbar-button compact"
            @click="resetPlacement"
          >
            Сбросить положение
          </button>
        </div>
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
