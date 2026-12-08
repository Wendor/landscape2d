<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue'
import fontUrl from '@expo-google-fonts/noto-sans/400Regular/NotoSans_400Regular.ttf?url'
import type { ProjectDocument } from '../domain/project'
import { buildSheet, denominators } from '../print/layout'
import type { MeasureText } from '../print/scene'
import type { PrintSettings } from '../domain/printSettings'
import PrintMarkView from './PrintMarkView.vue'
import { loadPrintFont, writePdf } from '../print/pdf'

const props = defineProps<{ project: ProjectDocument; settings: PrintSettings }>()
const emit = defineEmits<{
  close: []
  settings: [settings: PrintSettings]
}>()

const dialog = ref<HTMLDialogElement>()
const format = ref(props.settings.format)
const orientation = ref(props.settings.orientation)
const preferredOrientation = ref(props.settings.preferredOrientation)
const mode = ref(props.settings.denominator === null ? 'auto' : 'manual')
const denominatorText = ref(String(props.settings.denominator ?? 100))
const marginText = ref(String(props.settings.marginMm))
const legend = ref(props.settings.legend)
const legendPlacement = ref(props.settings.legendPlacement ?? 'below')
const legendPosition = ref(props.settings.legendPosition)
const legendWidthMm = ref(props.settings.legendWidthMm ?? 80)
const planOffset = ref({ ...(props.settings.planOffset ?? { x: 0, y: 0 }) })
const moveTarget = ref<'plan' | 'legend'>('legend')
const preview = ref<SVGSVGElement>()
const dragging = ref(false)
let drag: { pointerId: number; x: number; y: number; origin: { x: number; y: number }; target: 'plan' | 'legend' } | undefined

const grid = ref(props.settings.grid)
const north = ref(props.settings.north)
const northAngle = ref(String(props.settings.northAngle))
const monochrome = ref(props.settings.monochrome)
const balance = ref(props.settings.balance ?? false)
const stampEnabled = ref(!!props.settings.stamp)
const stamp = ref(props.settings.stamp ? { ...props.settings.stamp } : { project: props.project.title, customer: '', date: new Intl.DateTimeFormat('ru-RU').format(new Date()), sheet: '1' })

const fontBytes = shallowRef<Uint8Array>()
const measure = shallowRef<MeasureText>()
const assetError = ref('')
const pdfError = ref('')
const readyPdf = shallowRef<{ sheet: NonNullable<typeof sheet.value>; url: string }>()
let disposed = false

const settingsCheck = computed(() => {
  const margin = marginText.value.trim().replace(',', '.')
  if (!/^(?:\d+(?:\.\d+)?|\.\d+)$/u.test(margin) || !Number.isFinite(Number(margin))) {
    return { error: 'Введите размер полей в миллиметрах.' }
  }
  const denominator = Number(denominatorText.value)
  if (mode.value === 'manual' && (!/^\d+$/u.test(denominatorText.value.trim())
    || !Number.isSafeInteger(denominator) || denominator <= 0)) {
    return { error: 'Введите положительный целый знаменатель масштаба.' }
  }
  const heading = Number(northAngle.value.replace(',', '.'))
  if (north.value && !Number.isFinite(heading)) return { error: 'Введите направление севера в градусах.' }
  if (!Number.isFinite(legendWidthMm.value) || legendWidthMm.value < 30 || legendWidthMm.value > 1000
    || ![planOffset.value.x, planOffset.value.y, ...(legendPosition.value ? [legendPosition.value.x, legendPosition.value.y] : [])].every(Number.isFinite)) {
    return { error: 'Введите координаты и ширину легенды от 30 до 1000 мм.' }
  }
  const settings: PrintSettings = {
    format: format.value, orientation: orientation.value, preferredOrientation: preferredOrientation.value,
    marginMm: Number(margin), denominator: mode.value === 'manual' ? denominator : null,
    legend: legend.value, grid: grid.value, north: north.value, northAngle: Number.isFinite(heading) ? heading : 0,
    monochrome: monochrome.value, balance: balance.value,
    legendPlacement: legendPlacement.value, legendWidthMm: legendWidthMm.value,
    planOffset: { ...planOffset.value },
    ...(legendPosition.value ? { legendPosition: { ...legendPosition.value } } : {}),
    ...(stampEnabled.value ? { stamp: { ...stamp.value } } : {}),
  }
  return { settings }
})

const sheet = computed(() => {
  const settings = settingsCheck.value.settings
  return settings && measure.value ? buildSheet(props.project, settings, measure.value) : null
})

const pdfUrl = computed(() => readyPdf.value?.sheet === sheet.value ? readyPdf.value?.url : undefined)
const warning = computed(() => settingsCheck.value.error || assetError.value || sheet.value?.error || pdfError.value)
const fileName = computed(() => `${props.project.title.replace(/[\\/:*?"<>|]/gu, '_') || 'План участка'}.pdf`)

function paperPoint(event: PointerEvent) {
  const matrix = preview.value?.getScreenCTM()
  if (!matrix) return
  return new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse())
}

function lockScale() {
  if (!sheet.value) return
  denominatorText.value = String(sheet.value.denominator)
  if (orientation.value === 'auto') orientation.value = sheet.value.orientation
  mode.value = 'manual'
}

function startMove(event: PointerEvent) {
  if (event.button !== 0 || !sheet.value) return
  const point = paperPoint(event)
  if (!point) return
  const target = legendPlacement.value === 'free' && legend.value ? moveTarget.value : 'plan'
  if (target === 'legend' && !sheet.value.legendArea) return
  const area = sheet.value.legendArea
  const origin = target === 'plan' ? planOffset.value : legendPosition.value ?? { x: area!.left, y: area!.top }
  drag = { pointerId: event.pointerId, x: point.x, y: point.y, origin: { ...origin }, target }
  lockScale()
  dragging.value = true
  preview.value?.setPointerCapture(event.pointerId)
  event.preventDefault()
}

function moveBlock(event: PointerEvent) {
  if (!drag || drag.pointerId !== event.pointerId) return
  const point = paperPoint(event)
  if (!point) return
  const position = { x: Math.round((drag.origin.x + point.x - drag.x) * 10) / 10,
    y: Math.round((drag.origin.y + point.y - drag.y) * 10) / 10 }
  if (drag.target === 'plan') planOffset.value = position
  else legendPosition.value = position
}

function endMove(event: PointerEvent) {
  if (!drag || drag.pointerId !== event.pointerId) return
  drag = undefined
  dragging.value = false
  if (preview.value?.hasPointerCapture(event.pointerId)) preview.value.releasePointerCapture(event.pointerId)
}

function resetPlacement() {
  planOffset.value = { x: 0, y: 0 }
  legendPosition.value = undefined
}

function setLegendCoordinate(axis: 'x' | 'y', event: Event) {
  const area = sheet.value?.legendArea
  if (!area) return
  legendPosition.value = { ...(legendPosition.value ?? { x: area.left, y: area.top }),
    [axis]: Number((event.target as HTMLInputElement).value) }
}

function closePanel() {
  dialog.value?.close()
  emit('close')
}

watch(settingsCheck, ({ settings }) => {
  if (settings) emit('settings', settings)
})

watch([sheet, dragging], async ([current], _, onCleanup) => {
  if (readyPdf.value) URL.revokeObjectURL(readyPdf.value.url)
  readyPdf.value = undefined
  pdfError.value = ''
  if (!current?.fits || !fontBytes.value || dragging.value) return

  let currentRequest = true
  onCleanup(() => { currentRequest = false })
  try {
    const bytes = await writePdf(current, fontBytes.value)
    if (!currentRequest || disposed) return
    const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: 'application/pdf' }))
    readyPdf.value = { sheet: current, url }
  } catch {
    if (currentRequest && !disposed) pdfError.value = 'Не удалось подготовить PDF.'
  }
})

watch(orientation, (value) => {
  if (value !== 'auto') preferredOrientation.value = value
})

watch(sheet, (current) => {
  if (current?.fits && orientation.value === 'auto' && current.orientation !== preferredOrientation.value) {
    preferredOrientation.value = current.orientation
  }
})

onMounted(async () => {
  dialog.value?.showModal()
  try {
    const response = await fetch(fontUrl)
    if (!response.ok) throw new Error('font')
    const bytes = new Uint8Array(await response.arrayBuffer())
    const font = await loadPrintFont(bytes)
    if (disposed) return
    fontBytes.value = bytes
    measure.value = font.measure
  } catch {
    if (!disposed) assetError.value = 'Не удалось загрузить шрифт для печати.'
  }
})

onUnmounted(() => {
  disposed = true
  if (readyPdf.value) URL.revokeObjectURL(readyPdf.value.url)
})
</script>

<template>
  <dialog
    ref="dialog"
    class="print-dialog"
    aria-labelledby="print-title"
    @cancel.prevent="closePanel"
  >
    <header class="print-header">
      <h2 id="print-title">
        Печать плана
      </h2>
      <button
        type="button"
        @click="closePanel"
      >
        Закрыть
      </button>
    </header>
    <div class="print-workspace">
      <section
        class="print-settings"
        aria-label="Параметры листа"
      >
        <label class="view-option"><input
          v-model="balance"
          type="checkbox"
        >Таблица баланса территории</label>
        <label class="view-option"><input
          v-model="stampEnabled"
          type="checkbox"
        >Угловой штамп</label>
        <fieldset
          v-if="stampEnabled"
          class="drawing-actions"
        >
          <label class="field">Проект в штампе<input
            v-model="stamp.project"
            maxlength="200"
          ></label>
          <label class="field">Заказчик<input
            v-model="stamp.customer"
            maxlength="200"
          ></label>
          <label class="field">Дата<input
            v-model="stamp.date"
            maxlength="200"
          ></label>
          <label class="field">Лист<input
            v-model="stamp.sheet"
            maxlength="200"
          ></label>
        </fieldset>
        <label class="field">
          Формат бумаги
          <select v-model="format">
            <option value="A4">A4 · 210 × 297 мм</option>
            <option value="A3">A3 · 297 × 420 мм</option>
          </select>
        </label>
        <label class="field">
          Ориентация
          <select v-model="orientation">
            <option value="auto">Авто</option>
            <option value="portrait">Книжная</option>
            <option value="landscape">Альбомная</option>
          </select>
        </label>
        <label class="field">
          Поля, мм
          <input
            v-model="marginText"
            inputmode="decimal"
          >
        </label>
        <label class="field">
          Подбор масштаба
          <select v-model="mode">
            <option value="auto">Авто</option>
            <option value="manual">Вручную</option>
          </select>
        </label>
        <label
          v-if="mode === 'manual'"
          class="field"
        >
          Знаменатель масштаба
          <input
            v-model="denominatorText"
            inputmode="numeric"
            list="print-denominators"
          >
          <datalist id="print-denominators">
            <option
              v-for="denominator in denominators"
              :key="denominator"
              :value="denominator"
            />
          </datalist>
        </label>

        <details open>
          <summary>Размещение на листе</summary>
          <div class="drawing-actions">
            <label
              v-if="legend"
              class="field"
            >Размещение легенды
              <select v-model="legendPlacement">
                <option value="below">Под планом</option>
                <option value="free">Свободное размещение</option>
              </select>
            </label>
            <template v-if="legend && legendPlacement === 'free'">
              <label class="field">Перемещать на листе
                <select v-model="moveTarget">
                  <option value="legend">Легенду</option>
                  <option value="plan">Рисунок</option>
                </select>
              </label>
              <label class="field">Ширина легенды, мм<input
                v-model.number="legendWidthMm"
                type="number"
                min="30"
                max="1000"
                step="1"
              ></label>
              <div
                v-if="sheet?.legendArea"
                class="print-coordinates"
              >
                <label class="field">Легенда X, мм<input
                  type="number"
                  step="1"
                  :value="legendPosition?.x ?? sheet.legendArea.left"
                  @focus="lockScale"
                  @input="setLegendCoordinate('x', $event)"
                ></label>
                <label class="field">Легенда Y, мм<input
                  type="number"
                  step="1"
                  :value="legendPosition?.y ?? sheet.legendArea.top"
                  @focus="lockScale"
                  @input="setLegendCoordinate('y', $event)"
                ></label>
              </div>
            </template>
            <div class="print-coordinates">
              <label class="field">Сдвиг рисунка X, мм<input
                v-model.number="planOffset.x"
                type="number"
                step="1"
                @focus="lockScale"
              ></label>
              <label class="field">Сдвиг рисунка Y, мм<input
                v-model.number="planOffset.y"
                type="number"
                step="1"
                @focus="lockScale"
              ></label>
            </div>
            <p class="print-placement-hint">
              Тяните выбранный блок в предпросмотре. Координаты заданы в миллиметрах листа, X — вправо, Y — вниз.
            </p>
            <button
              type="button"
              @click="resetPlacement"
            >
              Сбросить размещение
            </button>
          </div>
        </details>

        <details>
          <summary>Состав листа</summary>
          <div class="drawing-actions">
            <label class="view-option"><input
              v-model="legend"
              type="checkbox"
            > Легенда</label>
            <label class="view-option"><input
              v-model="grid"
              type="checkbox"
            > Сетка на листе</label>
            <label class="view-option"><input
              v-model="north"
              type="checkbox"
            > Стрелка севера</label>
            <label
              v-if="north"
              class="field"
            >Направление севера, ° <input
              v-model="northAngle"
              inputmode="decimal"
            ></label>
            <label class="view-option"><input
              v-model="monochrome"
              type="checkbox"
            > Чёрно-белый лист</label>
          </div>
        </details>
        <div
          v-if="sheet"
          class="print-summary"
        >
          <span>{{ sheet.width }} × {{ sheet.height }} мм</span>
          <strong aria-label="Масштаб листа">1:{{ sheet.denominator }}</strong>
        </div>
        <p
          v-if="warning"
          class="field-error"
          role="alert"
        >
          {{ warning }}
        </p>
        <button
          v-if="sheet?.suggestedDenominator"
          type="button"
          @click="denominatorText = String(sheet.suggestedDenominator)"
        >
          Применить 1:{{ sheet.suggestedDenominator }}
        </button>
        <div class="print-actions">
          <template v-if="pdfUrl">
            <a
              class="primary-button"
              :href="pdfUrl"
              :download="fileName"
            >Скачать PDF</a>
            <a
              class="secondary-button"
              :href="pdfUrl"
              target="_blank"
              rel="noopener"
            >Открыть для печати</a>
          </template>
          <button
            v-else
            type="button"
            class="primary-button"
            disabled
          >
            Скачать PDF
          </button>
          <p>В диалоге печати выберите «Фактический размер / 100 %» и формат бумаги как в PDF. Отключите «Вписать / Подогнать». Контрольный отрезок на бумаге должен быть 100 мм.</p>
        </div>
      </section>
      <div class="print-preview">
        <svg
          v-if="sheet"
          ref="preview"
          class="print-movable"
          :viewBox="`0 0 ${sheet.width} ${sheet.height}`"
          role="img"
          aria-label="Предпросмотр печатного листа"
          @pointerdown="startMove"
          @pointermove="moveBlock"
          @pointerup="endMove"
          @pointercancel="endMove"
          @lostpointercapture="endMove"
        >
          <defs>
            <clipPath id="print-plan-overflow">
              <path
                clip-rule="evenodd"
                :d="`M0 0H${sheet.width}V${sheet.height}H0Z
                  M${sheet.planArea.left} ${sheet.planArea.top}
                  h${sheet.planArea.width}v${sheet.planArea.height}h${-sheet.planArea.width}Z`"
              />
            </clipPath>
          </defs>
          <rect
            width="100%"
            height="100%"
            fill="white"
          />
          <rect
            v-if="sheet.planArea.width > 0 && sheet.planArea.height > 0"
            class="print-margin"
            :x="sheet.planArea.left"
            :y="sheet.planArea.top"
            :width="sheet.planArea.width"
            :height="sheet.planArea.height"
          />
          <PrintMarkView
            v-for="(mark, index) in sheet.sheetMarks"
            :key="`sheet${index}`"
            :mark="mark"
          />
          <PrintMarkView
            v-for="(mark, index) in sheet.plan"
            :key="`plan${index}`"
            :mark="mark"
          />
          <g
            v-if="!sheet.fits"
            clip-path="url(#print-plan-overflow)"
            pointer-events="none"
          >
            <PrintMarkView
              v-for="(mark, index) in sheet.plan"
              :key="`overflow${index}`"
              :mark="mark"
              overflow
            />
          </g>
          <PrintMarkView
            v-for="(mark, index) in sheet.legendMarks"
            :key="`legend${index}`"
            :mark="mark"
          />
          <rect
            v-if="legend && legendPlacement === 'free' && moveTarget === 'legend' && sheet.legendArea"
            class="print-block-guide"
            :x="sheet.legendArea.left"
            :y="sheet.legendArea.top"
            :width="sheet.legendArea.width"
            :height="sheet.legendArea.height"
          />
        </svg>
        <p v-else-if="!warning">
          Подготовка предпросмотра…
        </p>
      </div>
    </div>
  </dialog>
</template>

<style>
@font-face {
  font-family: "Noto Sans Print";
  src: url("@expo-google-fonts/noto-sans/400Regular/NotoSans_400Regular.ttf") format("truetype");
  font-display: swap;
}

.print-dialog {
  width: min(1120px, calc(100vw - 32px));
  height: min(830px, calc(100dvh - 32px));
  padding: 0;
  border: 1px solid var(--line);
  border-radius: 10px;
  color: var(--text);
  background: var(--panel);
}
.print-dialog::backdrop { background: rgba(0, 0, 0, .55); }
.print-dialog[open] { display: flex; flex-direction: column; }
.print-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 18px;
  border-bottom: 1px solid var(--line);
  background: var(--panel-header);
}
.print-header h2 { margin: 0; font-size: 18px; }
.print-workspace { display: grid; grid-template-columns: 280px minmax(0, 1fr); min-height: 0; flex: 1; }
.print-settings { display: grid; align-content: start; gap: 12px; padding: 18px; overflow: auto; }
.print-settings .field { font-weight: 600; }
.print-settings input, .print-settings select, .print-header button, .print-settings button:not(.primary-button),
.print-actions .secondary-button {
  border: 1px solid var(--line);
  border-radius: 4px;
  padding: 7px 10px;
  font: inherit;
  font-size: 13px;
  color: var(--text);
  background: var(--input-bg);
}
.print-summary { display: flex; justify-content: space-between; gap: 10px; padding-top: 6px; font-size: 13px; }
.print-actions { display: grid; gap: 8px; margin-top: 5px; }
.print-actions a { text-decoration: none; text-align: center; }
.print-actions p { color: var(--muted); line-height: 1.4; font-size: 12px; margin: 4px 0 0; }
.print-preview {
  display: grid;
  place-items: center;
  min-height: 0;
  padding: 16px;
  overflow: hidden;
  border-left: 1px solid var(--line);
  background: var(--bg);
}
.print-preview svg { display: block; width: 100%; height: 100%; font-family: "Noto Sans Print", sans-serif; }
.print-movable { cursor: grab; touch-action: none; user-select: none; }
.print-movable:active { cursor: grabbing; }
.print-coordinates { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.print-coordinates input { width: 100%; min-width: 0; box-sizing: border-box; }
.print-placement-hint { margin: 0; font-size: 12px; color: var(--muted); line-height: 1.4; }
.print-block-guide { fill: none; stroke: #497faf; stroke-width: .35; stroke-dasharray: 2 1; pointer-events: none; }
.print-margin { fill: none; stroke: #bac8ba; stroke-width: .25; stroke-dasharray: 1.2 1.2; }

@media (max-width: 700px) {
  .print-workspace { grid-template-columns: 1fr; overflow: auto; }
  .print-settings { overflow: visible; }
  .print-preview { height: 540px; border-left: 0; border-top: 1px solid var(--line); }
}
</style>
