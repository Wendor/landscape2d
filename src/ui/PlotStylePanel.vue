<script setup lang="ts">
import type { PlotStyle } from '../domain/project'
import type { ShapeStyle } from '../domain/scene'

defineProps<{
  style: PlotStyle
  customized: boolean
}>()

const emit = defineEmits<{
  update: [patch: Partial<PlotStyle>]
  reset: []
}>()

const presets = [
  { fill: '#c7ddc0', label: 'Газон' },
  { fill: '#e8e1d1', label: 'Светлый грунт' },
  { fill: '#efe4c6', label: 'Песок' },
  { fill: '#ffffff', label: 'Белый' },
] as const

function updateStrokeMm(event: Event) {
  const input = event.target as HTMLInputElement
  const value = input.valueAsNumber
  if (Number.isFinite(value) && value >= 0 && value <= 10) {
    emit('update', { strokeMm: value })
  }
}
</script>

<template>
  <details
    class="inspector-section"
    open
  >
    <summary>Оформление участка</summary>
    <div class="inspector-section-body">
      <label class="view-option">
        <input
          type="checkbox"
          :checked="style.fillEnabled"
          @change="emit('update', { fillEnabled: ($event.target as HTMLInputElement).checked })"
        >
        Заливка фона
      </label>

      <template v-if="style.fillEnabled">
        <div
          class="color-swatches"
          role="group"
          aria-label="Пресеты фона участка"
        >
          <button
            v-for="preset in presets"
            :key="preset.fill"
            type="button"
            class="swatch-button"
            :style="{ background: preset.fill }"
            :title="preset.label"
            :aria-label="preset.label"
            @click="emit('update', { fill: preset.fill })"
          />
        </div>
        <div class="coordinate-row">
          <label class="field">
            Цвет фона
            <input
              type="color"
              :value="style.fill"
              @input="emit('update', { fill: ($event.target as HTMLInputElement).value })"
            >
          </label>
          <label class="field">
            Узор фона
            <select
              :value="style.pattern"
              @change="emit('update', { pattern: ($event.target as HTMLSelectElement).value as ShapeStyle['pattern'] })"
            >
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
        </div>
        <label class="field">
          Прозрачность фона
          <div class="opacity-control">
            <input
              type="range"
              min="0"
              max="100"
              step="1"
              aria-label="Прозрачность фона участка"
              :value="Math.round(style.opacity * 100)"
              @input="emit('update', { opacity: ($event.target as HTMLInputElement).valueAsNumber / 100 })"
            >
            <span class="opacity-percent">{{ Math.round(style.opacity * 100) }} %</span>
          </div>
        </label>
        <label class="view-option">
          <input
            type="checkbox"
            :checked="style.printFill"
            @change="emit('update', { printFill: ($event.target as HTMLInputElement).checked })"
          >
          Печатать заливку фона
        </label>
      </template>

      <div class="coordinate-row">
        <label class="field">
          Цвет границы
          <input
            type="color"
            :value="style.stroke"
            @input="emit('update', { stroke: ($event.target as HTMLInputElement).value })"
          >
        </label>
        <label class="field">
          Толщина, мм
          <input
            type="number"
            min="0"
            max="10"
            step="0.05"
            :value="style.strokeMm"
            @change="updateStrokeMm"
          >
        </label>
      </div>
      <label class="field">
        Вид границы
        <select
          :value="style.strokeType"
          @change="emit('update', { strokeType: ($event.target as HTMLSelectElement).value as ShapeStyle['strokeType'] })"
        >
          <option value="solid">Сплошная</option>
          <option value="dashed">Штриховая</option>
          <option value="dotted">Точечная</option>
        </select>
      </label>

      <button
        v-if="customized"
        type="button"
        class="toolbar-button"
        @click="emit('reset')"
      >
        Сбросить оформление
      </button>
    </div>
  </details>
</template>
