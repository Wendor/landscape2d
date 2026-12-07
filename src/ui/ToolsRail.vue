<script setup lang="ts">
import type { SceneObject } from '../domain/scene'
import type { DrawingTool } from '../domain/shapes'
import ObjectPalette from './ObjectPalette.vue'

export type ActiveToolKind =
  | 'select'
  | 'contour'
  | 'draw'
  | 'split'
  | 'merge'
  | 'catalog'
  | 'dimension'
  | 'text'
  | 'measure'
  | 'pan'

defineProps<{
  active: ActiveToolKind
  drawTool: DrawingTool
  flyout: 'draw' | 'catalog' | null
  samples: readonly SceneObject[]
  hasProject: boolean
  drawingAvailable: boolean
  contourAvailable: boolean
  topologyAvailable: boolean
  notesWritable: boolean
}>()

const emit = defineEmits<{
  select: []
  contour: []
  draw: []
  pickDraw: [tool: DrawingTool]
  split: []
  merge: []
  catalog: []
  chooseSample: [sample: SceneObject, dragging?: boolean]
  removeSample: [id: string]
  renameSample: [id: string, name: string]
  dragEnd: []
  dimension: []
  text: []
  measure: []
  pan: []
}>()

const drawShapes: readonly { id: DrawingTool; label: string }[] = [
  { id: 'rectangle', label: 'Прямоугольник' },
  { id: 'circle', label: 'Круг' },
  { id: 'ellipse', label: 'Овал' },
  { id: 'triangle', label: 'Треугольник' },
  { id: 'polygon', label: 'Многоугольник' },
  { id: 'line', label: 'Отрезок' },
  { id: 'arc', label: 'Дуга' },
  { id: 'path', label: 'Дорожка по точкам' },
]
</script>

<template>
  <nav
    class="tools-rail"
    aria-label="Панель инструментов"
    @pointerdown.stop
  >
    <button
      type="button"
      class="tool-button"
      :aria-pressed="active === 'select'"
      aria-label="Выбрать"
      title="Выбрать и переместить (V)"
      :disabled="!hasProject"
      @click="emit('select')"
    >
      <svg
        viewBox="0 0 20 20"
        aria-hidden="true"
      >
        <path
          d="M5 3l10 8.5-4.4.8 2.4 4.7-1.9 1-2.4-4.7-3.7 3.2z"
          fill="currentColor"
        />
      </svg>
    </button>

    <button
      type="button"
      class="tool-button"
      :aria-pressed="active === 'contour'"
      aria-label="Изменить контур"
      :title="contourAvailable ? 'Правка контура и вершин (A)' : 'Правка контура (A) — выберите фигуру или разблокируйте слой «Участок»'"
      :disabled="!hasProject || !contourAvailable"
      @click="emit('contour')"
    >
      <svg
        viewBox="0 0 20 20"
        aria-hidden="true"
      >
        <path
          d="M4 15L9 5l7 5-3 6z"
          fill="none"
          stroke="currentColor"
          stroke-width="1.5"
        />
        <rect
          x="2.5"
          y="13.5"
          width="3"
          height="3"
          fill="currentColor"
        />
        <rect
          x="7.5"
          y="3.5"
          width="3"
          height="3"
          fill="currentColor"
        />
        <rect
          x="14.5"
          y="8.5"
          width="3"
          height="3"
          fill="currentColor"
        />
      </svg>
    </button>

    <div class="tool-divider" />

    <div class="tool-slot">
      <button
        type="button"
        class="tool-button has-submenu"
        :aria-pressed="active === 'draw' || flyout === 'draw'"
        :aria-expanded="flyout === 'draw'"
        aria-label="Нарисовать"
        :title="drawingAvailable ? 'Нарисовать фигуру (U)' : 'Нарисовать фигуру (U) — покажите и разблокируйте слой «Покрытия»'"
        :disabled="!hasProject || !drawingAvailable"
        @click="emit('draw')"
      >
        <svg
          viewBox="0 0 20 20"
          aria-hidden="true"
        >
          <circle
            v-if="drawTool === 'circle'"
            cx="10"
            cy="10"
            r="6"
            fill="none"
            stroke="currentColor"
            stroke-width="1.6"
          />
          <ellipse
            v-else-if="drawTool === 'ellipse'"
            cx="10"
            cy="10"
            rx="6.5"
            ry="4.5"
            fill="none"
            stroke="currentColor"
            stroke-width="1.6"
          />
          <polygon
            v-else-if="drawTool === 'triangle'"
            points="10,4 16.5,15.5 3.5,15.5"
            fill="none"
            stroke="currentColor"
            stroke-width="1.6"
          />
          <path
            v-else-if="drawTool === 'polygon'"
            d="M6 4h8l3 6-4 6H5l-2-6z"
            fill="none"
            stroke="currentColor"
            stroke-width="1.5"
          />
          <line
            v-else-if="drawTool === 'line'"
            x1="4"
            y1="16"
            x2="16"
            y2="4"
            stroke="currentColor"
            stroke-width="1.8"
            stroke-linecap="round"
          />
          <path
            v-else-if="drawTool === 'arc'"
            d="M4 14Q10 3 16 14"
            fill="none"
            stroke="currentColor"
            stroke-width="1.8"
            stroke-linecap="round"
          />
          <path
            v-else-if="drawTool === 'path'"
            d="M4 15c3-5 9-5 12-10"
            fill="none"
            stroke="currentColor"
            stroke-width="2.6"
            stroke-linecap="round"
          />
          <rect
            v-else
            x="3.5"
            y="4.5"
            width="13"
            height="11"
            rx="1"
            fill="none"
            stroke="currentColor"
            stroke-width="1.6"
          />
        </svg>
      </button>
      <div
        v-if="flyout === 'draw'"
        class="tool-flyout draw-flyout"
        role="menu"
        aria-label="Фигуры для рисования"
      >
        <div class="flyout-header">
          Нарисовать фигуру
        </div>
        <button
          v-for="item in drawShapes"
          :key="item.id"
          type="button"
          role="menuitem"
          class="flyout-item"
          :aria-pressed="drawTool === item.id"
          @click="emit('pickDraw', item.id)"
        >
          <svg
            viewBox="0 0 20 20"
            aria-hidden="true"
          >
            <circle
              v-if="item.id === 'circle'"
              cx="10"
              cy="10"
              r="6"
              fill="none"
              stroke="currentColor"
              stroke-width="1.6"
            />
            <ellipse
              v-else-if="item.id === 'ellipse'"
              cx="10"
              cy="10"
              rx="6.5"
              ry="4.5"
              fill="none"
              stroke="currentColor"
              stroke-width="1.6"
            />
            <polygon
              v-else-if="item.id === 'triangle'"
              points="10,4 16.5,15.5 3.5,15.5"
              fill="none"
              stroke="currentColor"
              stroke-width="1.6"
            />
            <path
              v-else-if="item.id === 'polygon'"
              d="M6 4h8l3 6-4 6H5l-2-6z"
              fill="none"
              stroke="currentColor"
              stroke-width="1.5"
            />
            <line
              v-else-if="item.id === 'line'"
              x1="4"
              y1="16"
              x2="16"
              y2="4"
              stroke="currentColor"
              stroke-width="1.8"
              stroke-linecap="round"
            />
            <path
              v-else-if="item.id === 'arc'"
              d="M4 14Q10 3 16 14"
              fill="none"
              stroke="currentColor"
              stroke-width="1.8"
              stroke-linecap="round"
            />
            <path
              v-else-if="item.id === 'path'"
              d="M4 15c3-5 9-5 12-10"
              fill="none"
              stroke="currentColor"
              stroke-width="2.6"
              stroke-linecap="round"
            />
            <rect
              v-else
              x="3.5"
              y="4.5"
              width="13"
              height="11"
              rx="1"
              fill="none"
              stroke="currentColor"
              stroke-width="1.6"
            />
          </svg>
          <span>{{ item.label }}</span>
        </button>
      </div>
    </div>

    <div class="tool-slot">
      <button
        type="button"
        class="tool-button has-submenu"
        :aria-pressed="active === 'catalog' || flyout === 'catalog'"
        :aria-expanded="flyout === 'catalog'"
        aria-label="Добавить объект"
        title="Вставить объект из каталога (B)"
        :disabled="!hasProject"
        @click="emit('catalog')"
      >
        <svg
          viewBox="0 0 20 20"
          aria-hidden="true"
        >
          <path
            d="M3.5 9.5L10 4l6.5 5.5v6.5h-4.5v-4h-4v4H3.5z"
            fill="none"
            stroke="currentColor"
            stroke-width="1.5"
            stroke-linejoin="round"
          />
        </svg>
      </button>
      <div
        v-if="flyout === 'catalog'"
        class="tool-flyout catalog-flyout"
      >
        <ObjectPalette
          :samples="samples"
          @choose="(sample, dragging) => emit('chooseSample', sample, dragging)"
          @remove="emit('removeSample', $event)"
          @rename="(id, name) => emit('renameSample', id, name)"
          @drag-end="emit('dragEnd')"
        />
      </div>
    </div>

    <div class="tool-divider" />

    <button
      type="button"
      class="tool-button"
      :aria-pressed="active === 'split'"
      aria-label="Нож — разрез"
      :title="topologyAvailable ? 'Разделить фигуру линией (C)' : 'Разделить фигуру (C) — покажите и разблокируйте слой с фигурами'"
      :disabled="!hasProject || !topologyAvailable"
      @click="emit('split')"
    >
      <svg
        viewBox="0 0 20 20"
        aria-hidden="true"
      >
        <path
          d="M4 16L15.5 4.5"
          stroke="currentColor"
          stroke-width="1.7"
          stroke-linecap="round"
        />
        <path
          d="M5.5 5.5h5v5"
          fill="none"
          stroke="currentColor"
          stroke-width="1.3"
          stroke-dasharray="2 2"
        />
      </svg>
    </button>

    <button
      type="button"
      class="tool-button"
      :aria-pressed="active === 'merge'"
      aria-label="Объединить фигуры"
      :title="topologyAvailable ? 'Убрать общий шов (J). Для нахлёста выделите фигуры с Shift.' : 'Объединить фигуры (J) — покажите и разблокируйте слой с фигурами'"
      :disabled="!hasProject || !topologyAvailable"
      @click="emit('merge')"
    >
      <svg
        viewBox="0 0 20 20"
        aria-hidden="true"
      >
        <rect
          x="3"
          y="5"
          width="8"
          height="10"
          fill="none"
          stroke="currentColor"
          stroke-width="1.5"
        />
        <rect
          x="9"
          y="5"
          width="8"
          height="10"
          fill="none"
          stroke="currentColor"
          stroke-width="1.5"
        />
        <line
          x1="10"
          y1="6"
          x2="10"
          y2="14"
          stroke="var(--accent)"
          stroke-width="2"
          stroke-dasharray="2 2"
        />
      </svg>
    </button>

    <div class="tool-divider" />

    <button
      type="button"
      class="tool-button"
      :aria-pressed="active === 'dimension'"
      aria-label="Размер"
      :title="notesWritable ? 'Размерная линия (M)' : 'Размер (M) — покажите и разблокируйте слой «Размеры и подписи»'"
      :disabled="!hasProject || !notesWritable"
      @click="emit('dimension')"
    >
      <svg
        viewBox="0 0 20 20"
        aria-hidden="true"
      >
        <path
          d="M3 10h14M5 7v6M15 7v6"
          fill="none"
          stroke="currentColor"
          stroke-width="1.5"
          stroke-linecap="round"
        />
      </svg>
    </button>

    <button
      type="button"
      class="tool-button"
      :aria-pressed="active === 'text'"
      aria-label="Подпись"
      :title="notesWritable ? 'Подпись или выноска (T)' : 'Подпись (T) — покажите и разблокируйте слой «Размеры и подписи»'"
      :disabled="!hasProject || !notesWritable"
      @click="emit('text')"
    >
      <svg
        viewBox="0 0 20 20"
        aria-hidden="true"
      >
        <path
          d="M4.5 5h11M10 5v11M7.5 16h5"
          fill="none"
          stroke="currentColor"
          stroke-width="1.7"
          stroke-linecap="round"
        />
      </svg>
    </button>

    <button
      type="button"
      class="tool-button"
      :aria-pressed="active === 'measure'"
      aria-label="Рулетка"
      title="Рулетка — быстрый замер (R)"
      :disabled="!hasProject"
      @click="emit('measure')"
    >
      <svg
        viewBox="0 0 20 20"
        aria-hidden="true"
      >
        <path
          d="M3 13.5L13.5 3 17 6.5 6.5 17z"
          fill="none"
          stroke="currentColor"
          stroke-width="1.4"
          stroke-linejoin="round"
        />
        <path
          d="M6.5 10l1.5 1.5M9 7.5L10.5 9M11.5 5L13 6.5"
          stroke="currentColor"
          stroke-width="1.3"
          stroke-linecap="round"
        />
      </svg>
    </button>

    <div class="tool-divider" />

    <button
      type="button"
      class="tool-button"
      :aria-pressed="active === 'pan'"
      aria-label="Перемещать вид"
      title="Перемещать вид (H / Пробел)"
      :disabled="!hasProject"
      @click="emit('pan')"
    >
      <svg
        viewBox="0 0 20 20"
        aria-hidden="true"
      >
        <path
          d="M10 3v14M3 10h14M10 3l-2 2M10 3l2 2M10 17l-2-2M10 17l2-2M3 10l2-2M3 10l2 2M17 10l-2-2M17 10l-2 2"
          fill="none"
          stroke="currentColor"
          stroke-width="1.4"
          stroke-linecap="round"
        />
      </svg>
    </button>
  </nav>
</template>
