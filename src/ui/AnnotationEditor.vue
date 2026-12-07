<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { Annotation, DimensionAnchor, TextFontFamily, TextNote } from '../domain/annotations'
import { dimensionGeometry, dimensionTextSize } from '../domain/annotations'
import type { Point } from '../domain/shapes'
import { parseLength } from '../domain/units'
import { distance } from '../geometry/primitives'
import CoordinateForm from './CoordinateForm.vue'

type TextNotePatch = Partial<Omit<TextNote, 'id' | 'kind' | 'leader' | 'color' | 'fontFamily'>> & {
  leader?: Point | null
  color?: string | null
  fontFamily?: TextFontFamily | null
}

const props = defineProps<{
  mode: Annotation['kind']
  existing?: Annotation
  points: readonly DimensionAnchor[]
  nextPoint: number
  leader: boolean
  livePreview?: { position: Point; angle: number }
}>()
const emit = defineEmits<{
  choose: [index: number]
  leader: [active: boolean]
  point: [anchor: DimensionAnchor]
  apply: [annotation: Annotation]
  updateText: [id: string, patch: TextNotePatch]
  cancel: []
  remove: []
}>()
const text = ref(props.existing?.kind === 'text' ? props.existing.text : '')
const offset = ref(props.existing?.kind === 'dimension' ? String(props.existing.offsetMm / 1000) : '1')
const size = ref(String(props.existing?.kind === 'dimension'
  ? dimensionTextSize(props.existing) : props.existing?.sizeMm ?? (props.mode === 'dimension' ? 2.9 : 3.2)))
const angle = ref(props.existing?.kind === 'text' ? String(props.existing.angle) : '0')
const posX = ref(props.existing?.kind === 'text' ? String(Math.round(props.existing.position.x) / 1000) : '0')
const posY = ref(props.existing?.kind === 'text' ? String(Math.round(props.existing.position.y) / 1000) : '0')
const color = ref(props.existing?.kind === 'text' ? (props.existing.color ?? '') : '')
const fontFamily = ref<TextFontFamily>(props.existing?.kind === 'text' ? (props.existing.fontFamily ?? 'sans') : 'sans')
const bold = ref(props.existing?.kind === 'text' ? !!props.existing.bold : false)
const italic = ref(props.existing?.kind === 'text' ? !!props.existing.italic : false)
const error = ref('')

watch(() => props.existing, (next) => {
  if (!next) return
  if (next.kind === 'text') {
    text.value = next.text
    size.value = String(next.sizeMm)
    angle.value = String(next.angle)
    posX.value = String(Math.round(next.position.x) / 1000)
    posY.value = String(Math.round(next.position.y) / 1000)
    color.value = next.color ?? ''
    fontFamily.value = next.fontFamily ?? 'sans'
    bold.value = !!next.bold
    italic.value = !!next.italic
  } else {
    offset.value = String(next.offsetMm / 1000)
    size.value = String(dimensionTextSize(next))
  }
})

watch(() => props.livePreview, (preview) => {
  if (!preview || props.mode !== 'text') return
  posX.value = String(Math.round(preview.position.x) / 1000)
  posY.value = String(Math.round(preview.position.y) / 1000)
  angle.value = String(preview.angle)
})
const paired = computed(() => props.mode === 'dimension')
const broken = computed(() => props.mode === 'dimension' && props.points.some(({ lost }) => lost))

const dimensionLabel = computed(() => {
  const [first, second] = props.points
  return props.mode === 'dimension' && first && second
    ? dimensionGeometry({ id: '', kind: 'dimension', first, second, offsetMm: 0 }).text : ''
})

function patchText(patch: TextNotePatch) {
  if (props.existing?.kind !== 'text') return
  emit('updateText', props.existing.id, patch)
}

function onTextInput() {
  const next = text.value.trim()
  if (!next) {
    error.value = 'Введите текст подписи.'
    return
  }
  error.value = ''
  patchText({ text: text.value })
}

function onSizeInput() {
  const millimetres = Number(size.value.trim().replace(',', '.'))
  if (!Number.isFinite(millimetres) || millimetres < 1 || millimetres > 30) {
    error.value = 'Укажите высоту текста от 1 до 30 мм.'
    return
  }
  error.value = ''
  patchText({ sizeMm: millimetres })
}

function onAngleInput() {
  const raw = Number(angle.value.trim().replace(',', '.'))
  if (!Number.isFinite(raw)) {
    error.value = 'Укажите угол поворота.'
    return
  }
  error.value = ''
  const normalized = Math.round(((raw % 360) + 360) % 360 * 10) / 10
  patchText({ angle: normalized })
}

function onPositionInput() {
  const parsedX = parseLength(posX.value)
  const parsedY = parseLength(posY.value)
  if (!parsedX.ok || !parsedY.ok) {
    error.value = 'Укажите координаты X и Y в метрах.'
    return
  }
  error.value = ''
  patchText({ position: { x: parsedX.value, y: parsedY.value } })
}

function onFontChange() {
  patchText({ fontFamily: fontFamily.value })
}

function onColorInput(event: Event) {
  const value = (event.target as HTMLInputElement).value
  color.value = value
  patchText({ color: value })
}

function resetColor() {
  color.value = ''
  patchText({ color: null })
}

function toggleBold() {
  bold.value = !bold.value
  patchText({ bold: bold.value })
}

function toggleItalic() {
  italic.value = !italic.value
  patchText({ italic: italic.value })
}

function onLeaderChange(active: boolean) {
  if (props.existing?.kind === 'text') {
    patchText({
      leader: active
        ? props.existing.leader ?? { x: props.existing.position.x - 1500, y: props.existing.position.y - 1000 }
        : null,
    })
    return
  }
  emit('leader', active)
}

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
      <template v-if="!existing">
        <p>Кликните по чертежу, чтобы поставить подпись.</p>
        <label class="view-option">
          <input
            type="checkbox"
            :checked="leader"
            @change="onLeaderChange(($event.target as HTMLInputElement).checked)"
          >
          Выноска
        </label>
        <button
          type="button"
          class="toolbar-button"
          @click="emit('cancel')"
        >
          Отменить
        </button>
      </template>
      <template v-else>
        <label class="field">Текст подписи <textarea
          v-model="text"
          rows="2"
          @input="onTextInput"
        /></label>
        <div class="coordinate-row">
          <label class="field">Высота, мм <input
            v-model="size"
            inputmode="decimal"
            @input="onSizeInput"
          ></label>
          <label class="field">Угол, ° <input
            v-model="angle"
            inputmode="decimal"
            @input="onAngleInput"
          ></label>
        </div>
        <div class="coordinate-row">
          <label class="field">X, м <input
            v-model="posX"
            inputmode="decimal"
            @input="onPositionInput"
          ></label>
          <label class="field">Y, м <input
            v-model="posY"
            inputmode="decimal"
            @input="onPositionInput"
          ></label>
        </div>
        <label class="field">Шрифт
          <select
            v-model="fontFamily"
            aria-label="Шрифт"
            @change="onFontChange"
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
        <label class="view-option">
          <input
            type="checkbox"
            :checked="leader"
            @change="onLeaderChange(($event.target as HTMLInputElement).checked)"
          >
          Выноска
        </label>
        <p
          v-if="error"
          class="field-error"
          role="alert"
        >
          {{ error }}
        </p>
        <button
          type="button"
          class="toolbar-button"
          @click="emit('remove')"
        >
          Удалить подпись
        </button>
        <button
          type="button"
          class="toolbar-button"
          @click="emit('cancel')"
        >
          Готово
        </button>
      </template>
    </template>
    <template v-else>
      <label class="field">
        Смещение размерной линии
        <input
          v-model="offset"
          inputmode="decimal"
        >
      </label>
      <label class="field">Высота размера, мм <input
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
          Первая точка
        </button>
        <button
          type="button"
          class="toolbar-button"
          :aria-pressed="nextPoint === 1"
          :disabled="!points[0]"
          @click="emit('choose', 1)"
        >
          Вторая точка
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
        Применить размер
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
    </template>
  </section>
</template>
