<script setup lang="ts">
import { ref } from 'vue'
import type { RasterBackdrop } from '../domain/backdrop'
import { calibrateBackdrop } from '../domain/backdrop'
import type { Plot, Point } from '../domain/shapes'
import { shapeBounds } from '../geometry/primitives'
import { formatMetres, parseLength } from '../domain/units'

const props = defineProps<{ image?: RasterBackdrop; plot: Plot }>()
const emit = defineEmits<{ update: [image: RasterBackdrop | undefined] }>()
const points = ref<Point[]>([])
const distance = ref('10')
const error = ref('')
function patch(changes: Partial<RasterBackdrop>) {
  if (props.image) emit('update', { ...props.image, ...changes })
}
function upload() {
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = 'image/png,image/jpeg,image/webp'
  input.onchange = async () => {
    const file = input.files?.[0]
    if (!file) return
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 20_000_000) {
      error.value = 'Выберите PNG, JPEG или WebP до 20 МБ.'
      return
    }
    const url = URL.createObjectURL(file)
    try {
      const image = new Image()
      image.src = url
      await image.decode()
      const canvas = document.createElement('canvas')
      canvas.width = image.naturalWidth
      canvas.height = image.naturalHeight
      const context = canvas.getContext('2d')
      if (!context) throw new Error('Canvas unavailable')
      context.drawImage(image, 0, 0)
      const dataUrl = canvas.toDataURL(file.type === 'image/jpeg' ? 'image/jpeg' : 'image/png')
      if (dataUrl.length > 30_000_000) throw new Error('Image too large')
      const bounds = shapeBounds(props.plot)
      emit('update', { dataUrl, widthPx: canvas.width, heightPx: canvas.height,
        origin: { x: bounds.min.x, y: bounds.max.y }, mmPerPixel: (bounds.max.x - bounds.min.x) / canvas.width,
        angle: 0, opacity: .6, visible: true, locked: false })
      points.value = []
      error.value = ''
    } catch { error.value = 'Не удалось прочитать изображение. Попробуйте изображение меньшего размера.' }
    finally { URL.revokeObjectURL(url) }
  }
  input.click()
}
function pick(event: MouseEvent) {
  if (!props.image || props.image.locked) return
  const svg = event.currentTarget as SVGSVGElement
  const matrix = svg.getScreenCTM()?.inverse()
  if (!matrix) return
  const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix)
  points.value = [...(points.value.length === 2 ? [] : points.value), { x: p.x, y: p.y }]
}
function calibrate() {
  if (!props.image || props.image.locked || points.value.length !== 2) return
  const parsed = parseLength(distance.value)
  if (!parsed.ok) { error.value = parsed.error; return }
  const result = calibrateBackdrop(props.image, points.value[0], points.value[1], parsed.value)
  if (!result.ok) error.value = result.error
  else { emit('update', result.value); error.value = ''; points.value = [] }
}
function number(property: 'angle' | 'mmPerPixel' | 'opacity', event: Event) {
  const n = Number((event.target as HTMLInputElement).value)
  if (Number.isFinite(n) && (property !== 'mmPerPixel' || n > 0)) patch({ [property]: n })
}
function origin(axis: 'x' | 'y', event: Event) {
  const result = parseLength((event.target as HTMLInputElement).value)
  if (props.image && result.ok) patch({ origin: { ...props.image.origin, [axis]: result.value } })
}
</script>

<template>
  <details class="inspector-section">
    <summary>Растровая подложка</summary>
    <div class="inspector-section-body">
      <button
        type="button"
        class="toolbar-button"
        @click="upload"
      >
        {{ image ? 'Заменить изображение' : 'Загрузить подложку' }}
      </button>
      <template v-if="image">
        <label class="view-option"><input
          type="checkbox"
          :checked="image.visible"
          @change="patch({ visible: !image.visible })"
        > Показать подложку</label>
        <label class="view-option"><input
          type="checkbox"
          :checked="image.locked"
          @change="patch({ locked: !image.locked })"
        > Заблокировать подложку</label>
        <label class="field">Прозрачность подложки
          <input
            type="range"
            min="0"
            max="1"
            step="0.05"
            :value="image.opacity"
            @input="number('opacity', $event)"
          >
        </label>
        <fieldset
          :disabled="image.locked"
          class="drawing-actions backdrop-fields"
        >
          <label class="field">X подложки, м<input
            :value="formatMetres(image.origin.x).replace(' м', '')"
            @change="origin('x', $event)"
          ></label>
          <label class="field">Y подложки, м<input
            :value="formatMetres(image.origin.y).replace(' м', '')"
            @change="origin('y', $event)"
          ></label>
          <label class="field">Поворот подложки, °<input
            type="number"
            :value="image.angle"
            @change="number('angle', $event)"
          ></label>
          <label class="field">Масштаб, мм/пиксель<input
            type="number"
            min="0.001"
            step="any"
            :value="image.mmPerPixel"
            @change="number('mmPerPixel', $event)"
          ></label>
          <p>Укажите две точки на изображении, затем введите расстояние между ними.</p>
          <svg
            class="backdrop-calibration"
            :viewBox="`0 0 ${image.widthPx} ${image.heightPx}`"
            aria-label="Калибровка подложки"
            @click="pick"
          >
            <image
              :href="image.dataUrl"
              :width="image.widthPx"
              :height="image.heightPx"
            />
            <line
              v-if="points.length === 2"
              :x1="points[0].x"
              :y1="points[0].y"
              :x2="points[1].x"
              :y2="points[1].y"
              stroke="#e5484d"
              :stroke-width="image.widthPx / 200"
            />
            <circle
              v-for="(point, index) in points"
              :key="index"
              :cx="point.x"
              :cy="point.y"
              :r="image.widthPx / 60"
              fill="#e5484d"
            />
          </svg>
          <label class="field">Известное расстояние, м<input
            v-model="distance"
            inputmode="decimal"
          ></label>
          <button
            type="button"
            class="toolbar-button"
            :disabled="points.length !== 2"
            @click="calibrate"
          >
            Калибровать по двум точкам
          </button>
        </fieldset>
        <button
          type="button"
          class="toolbar-button danger-action"
          @click="emit('update', undefined)"
        >
          Удалить подложку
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
