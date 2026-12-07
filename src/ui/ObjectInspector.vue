<script setup lang="ts">
import { computed, ref } from 'vue'
import { assignFamily, availableFamilies } from '../catalog/catalog'
import { layerNames } from '../domain/scene'
import type { Layer, LayerId, ObjectFamily, ObjectLabelOptions, SceneObject, ShapeStyle } from '../domain/scene'
import type { Point } from '../domain/shapes'
import { parseLength } from '../domain/units'
import { selectionBounds } from '../editor/selection'
import type { AlignKind, DistributeKind, FlipAxis } from '../editor/layout'
import { shapeBounds, shapeMetrics } from '../geometry/primitives'
import { canUnionShapes } from '../geometry/booleanOps'
import { formatMeasurement, formatMetres } from '../domain/units'
import CoordinateForm from './CoordinateForm.vue'
import ObjectSizing from './ObjectSizing.vue'
import ArrayPanel from './ArrayPanel.vue'
import { contourIssue } from '../geometry/primitives'
import ObjectLabelsForm from './ObjectLabelsForm.vue'

const props = defineProps<{ objects: SceneObject[]; layers: Layer[]; eyedropper?: boolean; notesWritable: boolean }>()
const emit = defineEmits<{
  update: [attributes: Partial<Pick<SceneObject, 'name' | 'layerId'> & ObjectLabelOptions>, style?: Partial<ShapeStyle>]
  transform: [delta: Point, angle: number]
  contour: []
  replace: [shape: SceneObject]
  sample: [shape: SceneObject, name: string]
  eyedropper: []
  rectify: []
  union: []
  boolean: [op: 'difference' | 'intersection']
  array: [objects: SceneObject[]]
  splitByShape: []
  offset: [distanceMm: number]
  align: [kind: AlignKind]
  distribute: [kind: DistributeKind]
  flip: [axis: FlipAxis]
  selectSimilar: []
}>()

function toggleSmooth() {
  const object = unique.value
  if (!object || (object.kind !== 'polygon' && object.kind !== 'line')) return
  const next = { ...object, smooth: !object.smooth }
  if (next.kind === 'polygon') {
    const issue = contourIssue(next)
    if (issue) { error.value = issue.message; return }
  }
  error.value = ''
  emit('replace', next)
}

const swatches = [
  { color: '#b8d5a2', label: 'Газон' },
  { color: '#7ea77e', label: 'Тёмный газон' },
  { color: '#ebc2cf', label: 'Клумба' },
  { color: '#a6d9e7', label: 'Водоём' },
  { color: '#e5dcc8', label: 'Щебень / песок' },
  { color: '#dad5cd', label: 'Мощение' },
  { color: '#d8b695', label: 'Терраса' },
  { color: '#eac4a9', label: 'Постройка' },
] as const
const angle = ref('0')
const dx = ref('0')
const dy = ref('0')
const error = ref('')
const sampleName = ref('')
const offsetDistance = ref('1')
const unique = computed(() => props.objects.length === 1 ? props.objects[0] : undefined)
const canSplitByShape = computed(() => props.objects.length === 2 && props.objects.every(({ kind, plant }) => kind !== 'line' && !plant))
const canOffset = computed(() => props.objects.length === 1 && props.objects[0].kind !== 'line' && !props.objects[0].plant)

function runOffset(sign: 1 | -1) {
  const parsed = parseLength(offsetDistance.value)
  if (!parsed.ok || parsed.value <= 0) {
    error.value = 'Введите положительное расстояние отступа.'
    return
  }
  error.value = ''
  emit('offset', sign * parsed.value)
}
const commonLayer = computed(() => props.objects.every((item) => item.layerId === props.objects[0]?.layerId)
  ? props.objects[0]?.layerId ?? '' : '')

function commonStyle<K extends keyof ShapeStyle>(property: K) {
  const first = props.objects[0]?.style[property]
  return props.objects.every(({ style }) => style[property] === first) ? first : undefined
}

function stylePatch<K extends keyof ShapeStyle>(property: K, value: ShapeStyle[K]) {
  emit('update', {}, { [property]: value })
}

const commonFillEnabled = computed(() => {
  const first = props.objects[0]?.style.fillEnabled !== false
  return props.objects.every(({ style }) => (style.fillEnabled !== false) === first) ? first : undefined
})

const commonStrokeMm = computed(() => commonStyle('strokeMm'))
const commonStrokeOpacity = computed(() => {
  const first = props.objects[0]?.style.strokeOpacity ?? 1
  return props.objects.every(({ style }) => (style.strokeOpacity ?? 1) === first) ? first : undefined
})

const uniqueBounds = computed(() => {
  if (!unique.value || unique.value.kind !== 'polygon') return undefined
  const box = shapeBounds(unique.value)
  return `${formatMetres(box.max.x - box.min.x)} × ${formatMetres(box.max.y - box.min.y)}`
})

const reference = computed(() => {
  const shape = unique.value
  if (!shape) return undefined
  if (shape.kind === 'rectangle') return shape.origin
  if (shape.kind === 'circle' || shape.kind === 'ellipse') return shape.center
  return selectionBounds([shape]).min
})

function place(point: Point) {
  const from = reference.value
  if (from) emit('transform', { x: point.x - from.x, y: point.y - from.y }, 0)
}

function applyTransform() {
  error.value = ''
  const x = parseLength(dx.value)
  const y = parseLength(dy.value)
  const degrees = Number(angle.value.trim().replace(',', '.'))
  if (!x.ok || !y.ok || !Number.isFinite(degrees)) {
    error.value = 'Введите смещение в метрах и угол в градусах.'
    return
  }
  emit('transform', { x: x.value, y: y.value }, degrees)
  dx.value = '0'
  dy.value = '0'
  angle.value = '0'
}

function numberStyle(property: 'opacity' | 'strokeOpacity' | 'strokeMm', event: Event) {
  const input = event.target as HTMLInputElement
  const value = input.valueAsNumber
  if (!Number.isFinite(value) || !input.validity.valid) {
    error.value = 'Введите число в указанном диапазоне.'
    return
  }
  error.value = ''
  stylePatch(property, value)
}
</script>

<template>
  <section
    class="drawing-actions object-inspector"
    aria-label="Свойства выделения"
  >
    <h2 class="panel-heading">
      {{ unique ? 'Свойства объекта' : `Выбрано: ${objects.length}` }}
    </h2>
    <div
      class="inspector-actions"
      role="group"
      aria-label="Действия с выделением"
    >
      <div class="inspector-action-grid">
        <button
          v-if="(objects.length === 1 && !objects[0].plant) || (objects.length === 2 && objects.every(({ kind, plant }) => kind !== 'line' && !plant))"
          type="button"
          class="toolbar-button"
          @click="emit('contour')"
        >
          Править контур объекта
        </button>
        <button
          v-if="objects.some(({ kind }) => kind !== 'circle')"
          type="button"
          class="toolbar-button"
          @click="emit('rectify')"
        >
          Выровнять углы (90°/45°)
        </button>
        <button
          v-if="canUnionShapes(objects)"
          type="button"
          class="toolbar-button"
          @click="emit('union')"
        >
          Объединить контуры
        </button>
        <button
          v-if="canSplitByShape"
          type="button"
          class="toolbar-button"
          @click="emit('splitByShape')"
        >
          Разделить по контуру
        </button>
        <button
          type="button"
          class="toolbar-button"
          @click="emit('selectSimilar')"
        >
          Выбрать похожие
        </button>
        <button
          type="button"
          class="toolbar-button"
          :aria-pressed="eyedropper"
          title="Взять стиль с другой фигуры на холсте (I)"
          @click="emit('eyedropper')"
        >
          {{ eyedropper ? 'Щёлкните образец на холсте…' : 'Пипетка стиля (I)' }}
        </button>
      </div>
      <div
        v-if="objects.length === 2 && canUnionShapes(objects)"
        class="inspector-action-grid"
      >
        <button
          type="button"
          class="toolbar-button"
          title="Верхняя фигура вычитается из нижней; резак сохраняется"
          @click="emit('boolean', 'difference')"
        >
          Вычесть верхнюю фигуру
        </button>
        <button
          type="button"
          class="toolbar-button"
          @click="emit('boolean', 'intersection')"
        >
          Пересечение фигур
        </button>
      </div>
      <div class="drawing-actions">
        <div class="inline-actions">
          <button
            type="button"
            class="toolbar-button"
            title="Отразить по горизонтали"
            @click="emit('flip', 'horizontal')"
          >
            Отразить ↔
          </button>
          <button
            type="button"
            class="toolbar-button"
            title="Отразить по вертикали"
            @click="emit('flip', 'vertical')"
          >
            Отразить ↕
          </button>
        </div>
        <div
          v-if="objects.length >= 2"
          class="align-grid"
          role="group"
          aria-label="Выравнивание объектов"
        >
          <button
            type="button"
            class="toolbar-button compact"
            aria-label="По левому краю"
            title="По левому краю"
            @click="emit('align', 'left')"
          >
            ⫷
          </button>
          <button
            type="button"
            class="toolbar-button compact"
            aria-label="По центру по горизонтали"
            title="По центру по горизонтали"
            @click="emit('align', 'centerX')"
          >
            ⫿
          </button>
          <button
            type="button"
            class="toolbar-button compact"
            aria-label="По правому краю"
            title="По правому краю"
            @click="emit('align', 'right')"
          >
            ⫸
          </button>
          <button
            type="button"
            class="toolbar-button compact"
            aria-label="По верхнему краю"
            title="По верхнему краю"
            @click="emit('align', 'top')"
          >
            ⫯
          </button>
          <button
            type="button"
            class="toolbar-button compact"
            aria-label="По центру по вертикали"
            title="По центру по вертикали"
            @click="emit('align', 'centerY')"
          >
            ⫰
          </button>
          <button
            type="button"
            class="toolbar-button compact"
            aria-label="По нижнему краю"
            title="По нижнему краю"
            @click="emit('align', 'bottom')"
          >
            ⫱
          </button>
        </div>
        <div
          v-if="objects.length >= 3"
          class="inline-actions"
        >
          <button
            type="button"
            class="toolbar-button compact"
            @click="emit('distribute', 'horizontal')"
          >
            Распределить ↔
          </button>
          <button
            type="button"
            class="toolbar-button compact"
            @click="emit('distribute', 'vertical')"
          >
            Распределить ↕
          </button>
        </div>
      </div>
    </div>
    <details
      open
      class="inspector-section"
    >
      <summary>Основное</summary>
      <div class="inspector-section-body">
        <template v-if="unique">
          <label class="field">
            Название
            <input
              :value="unique.name"
              type="text"
              @change="emit('update', { name: ($event.target as HTMLInputElement).value })"
            >
          </label>
          <label class="field">
            Тип объекта
            <select
              :value="unique.family"
              @change="emit('replace', assignFamily(unique, ($event.target as HTMLSelectElement).value as ObjectFamily))"
            >
              <option value="figure">Своя фигура</option>
              <option
                v-for="sample in availableFamilies(unique)"
                :key="sample.family"
                :value="sample.family"
              >{{ sample.name }}</option>
            </select>
          </label>
        </template>
        <label class="field">
          Слой объекта
          <select
            :value="commonLayer"
            @change="emit('update', { layerId: ($event.target as HTMLSelectElement).value as LayerId })"
          >
            <option
              v-if="!commonLayer"
              value=""
              disabled
            >Разные</option>
            <option
              v-for="layer in layers"
              :key="layer.id"
              :value="layer.id"
            >{{ layerNames[layer.id] }}</option>
          </select>
        </label>
      </div>
    </details>
    <details
      v-if="unique"
      open
      class="inspector-section"
    >
      <summary>{{ unique.plant ? 'Параметры растения' : 'Геометрия' }}</summary>
      <div class="inspector-section-body">
        <ObjectSizing
          :object="unique"
          embedded
          @apply="emit('replace', $event)"
        />
        <p v-if="unique.kind !== 'line'">
          Площадь объекта {{ formatMeasurement(shapeMetrics(unique).areaM2) }} м²
        </p>
        <p v-if="uniqueBounds">
          Габариты {{ uniqueBounds }}
        </p>
        <label
          v-if="unique && (unique.kind === 'polygon' || unique.kind === 'line')"
          class="view-option"
        >
          <input
            type="checkbox"
            :checked="unique.smooth"
            @change="toggleSmooth"
          > Плавная кривая (Безье)
        </label>
        <details>
          <summary>Положение</summary>
          <CoordinateForm
            v-if="reference"
            :position="reference"
            editing
            @submit="place"
          />
        </details>
      </div>
    </details>
    <details>
      <summary>Перенос и поворот</summary>
      <form
        class="drawing-actions"
        @submit.prevent="applyTransform"
      >
        <div class="coordinate-row">
          <label class="field">Сдвиг X <input
            v-model="dx"
            inputmode="decimal"
          ></label>
          <label class="field">Сдвиг Y <input
            v-model="dy"
            inputmode="decimal"
          ></label>
        </div>
        <label class="field">Угол поворота, ° <input
          v-model="angle"
          inputmode="decimal"
        ></label>
        <button
          type="submit"
          class="toolbar-button"
        >
          Применить преобразование
        </button>
      </form>
    </details>
    <details open>
      <summary>Оформление</summary>
      <div class="drawing-actions">
        <div
          class="color-swatches"
          role="group"
          aria-label="Быстрые цвета"
        >
          <button
            v-for="item in swatches"
            :key="item.color"
            type="button"
            class="swatch-button"
            :style="{ background: item.color }"
            :title="item.label"
            :aria-label="item.label"
            @click="stylePatch('fill', item.color); stylePatch('fillEnabled', true)"
          />
        </div>
        <div class="inline-actions">
          <label class="view-option">
            <input
              type="checkbox"
              :checked="commonFillEnabled === false"
              @change="stylePatch('fillEnabled', !($event.target as HTMLInputElement).checked)"
            >
            Без заливки
          </label>
          <label class="view-option">
            <input
              type="checkbox"
              :checked="commonStrokeMm === 0"
              @change="stylePatch('strokeMm', ($event.target as HTMLInputElement).checked ? 0 : 0.35)"
            >
            Без границы
          </label>
        </div>
        <div class="coordinate-row">
          <label class="field">
            Цвет заливки
            <input
              type="color"
              :disabled="commonFillEnabled === false"
              :value="commonStyle('fill') ?? '#ffffff'"
              @input="stylePatch('fill', ($event.target as HTMLInputElement).value)"
            >
            <small v-if="commonStyle('fill') === undefined">Разные</small>
          </label>
          <label class="field">
            Цвет границы
            <input
              type="color"
              :disabled="commonStrokeMm === 0"
              :value="commonStyle('stroke') ?? '#000000'"
              @input="stylePatch('stroke', ($event.target as HTMLInputElement).value)"
            >
            <small v-if="commonStyle('stroke') === undefined">Разные</small>
          </label>
        </div>
        <label class="field">
          Непрозрачность заливки
          <div class="opacity-control">
            <input
              type="range"
              min="0"
              max="100"
              step="1"
              aria-label="Ползунок непрозрачности заливки"
              :disabled="commonFillEnabled === false"
              :value="Math.round((commonStyle('opacity') ?? 0.8) * 100)"
              @input="stylePatch('opacity', ($event.target as HTMLInputElement).valueAsNumber / 100)"
            >
            <input
              type="number"
              min="0"
              max="1"
              step="any"
              :disabled="commonFillEnabled === false"
              :value="commonStyle('opacity')"
              placeholder="Разные"
              @change="numberStyle('opacity', $event)"
            >
          </div>
        </label>
        <label class="field">
          Непрозрачность границы
          <input
            type="number"
            min="0"
            max="1"
            step="any"
            :disabled="commonStrokeMm === 0"
            :value="commonStrokeOpacity"
            placeholder="Разные"
            @change="numberStyle('strokeOpacity', $event)"
          >
        </label>
        <label class="field">
          Обводка, мм
          <input
            type="number"
            min="0"
            max="10"
            step="any"
            :value="commonStyle('strokeMm')"
            placeholder="Разные"
            @change="numberStyle('strokeMm', $event)"
          >
        </label>
        <label class="field">
          Узор заливки
          <select
            :value="commonStyle('pattern') ?? ''"
            @change="stylePatch('pattern', ($event.target as HTMLSelectElement).value as ShapeStyle['pattern'])"
          >
            <option
              value=""
              disabled
            >Разные</option>
            <option value="solid">Сплошная</option>
            <option value="diagonal">Диагональ</option>
            <option value="cross">Перекрёстная</option>
            <option value="grid">Клетка</option>
            <option value="dots">Точки</option>
            <option value="pavers">Кирпич</option>
            <option value="boardsH">Доска горизонтально</option>
            <option value="boardsV">Доска вертикально</option>
            <option value="diamonds">Ромбы 45°</option>
          </select>
        </label>
        <label class="field">
          Вид границы
          <select
            :value="commonStyle('strokeType') ?? ''"
            @change="stylePatch('strokeType', ($event.target as HTMLSelectElement).value as ShapeStyle['strokeType'])"
          >
            <option
              value=""
              disabled
            >Разные</option>
            <option value="solid">Сплошная</option>
            <option value="dashed">Штриховая</option>
            <option value="dotted">Точечная</option>
            <option value="scalloped">Волнистая (живая изгородь)</option>
          </select>
        </label>
      </div>
    </details>

    <ObjectLabelsForm
      v-if="unique"
      :key="unique.id"
      :object="unique"
      :writable="notesWritable"
      @update="emit('update', $event)"
    />
    <ArrayPanel
      :objects="objects"
      @apply="emit('array', $event)"
    />
    <details v-if="canOffset">
      <summary>Отступ контура (Offset)</summary>
      <div class="drawing-actions">
        <label class="field">
          Расстояние, м
          <input
            v-model="offsetDistance"
            inputmode="decimal"
          >
        </label>
        <div class="inline-actions">
          <button
            type="button"
            class="toolbar-button"
            @click="runOffset(1)"
          >
            Наружу
          </button>
          <button
            type="button"
            class="toolbar-button"
            @click="runOffset(-1)"
          >
            Внутрь
          </button>
        </div>
      </div>
    </details>
    <details v-if="unique">
      <summary>Сохранить как образец</summary>
      <form
        class="drawing-actions"
        @submit.prevent="emit('sample', unique, sampleName.trim()); sampleName = ''"
      >
        <label class="field">Имя образца <input
          v-model="sampleName"
          :placeholder="unique.name"
        ></label>
        <button
          type="submit"
          class="toolbar-button"
        >
          Сохранить образец
        </button>
      </form>
    </details>

    <p
      v-if="error"
      class="field-error"
      role="alert"
    >
      {{ error }}
    </p>
  </section>
</template>
