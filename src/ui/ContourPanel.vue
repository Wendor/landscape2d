<script setup lang="ts">
import type { SceneObject } from '../domain/scene'
import type { Point } from '../domain/shapes'
import type { SharedBoundary } from '../geometry/topology'
import CoordinateForm from './CoordinateForm.vue'

defineProps<{
  mode: 'inspect' | 'split' | 'merge'
  splitKind?: 'line' | 'arc'
  objects: SceneObject[]
  cut: Point[]
  seams: SharedBoundary[]
  activeSeam?: number
  appearance: 'first' | 'second'
  canApply: boolean
  error: string
}>()
const emit = defineEmits<{
  mode: [value: 'inspect' | 'split' | 'merge' | undefined]
  splitKind: [value: 'line' | 'arc']
  point: [position: Point]
  seam: [index: number]
  appearance: [value: 'first' | 'second']
  apply: []
}>()
</script>

<template>
  <section
    class="drawing-actions"
    aria-label="Правка контура"
  >
    <h2 class="panel-heading">
      Изменить контур
    </h2>
    <template v-if="mode === 'inspect'">
      <button
        v-if="objects.length === 1"
        class="toolbar-button"
        type="button"
        @click="emit('mode', 'split')"
      >
        Разделить
      </button>
      <button
        v-if="objects.length === 2"
        class="toolbar-button"
        type="button"
        @click="emit('mode', 'merge')"
      >
        Найти общую границу
      </button>
    </template>
    <template v-else-if="mode === 'split'">
      <div class="inline-actions">
        <button
          type="button"
          class="toolbar-button compact"
          :aria-pressed="splitKind !== 'arc'"
          @click="emit('splitKind', 'line')"
        >
          Линией
        </button>
        <button
          type="button"
          class="toolbar-button compact"
          :aria-pressed="splitKind === 'arc'"
          @click="emit('splitKind', 'arc')"
        >
          Дугой
        </button>
      </div>
      <p v-if="splitKind === 'arc' && cut.length < 3">
        {{ cut.length < 2 ? 'Укажите начало и конец дуги через фигуру.' : 'Укажите точку прогиба дуги.' }}
      </p>
      <p v-else-if="splitKind !== 'arc' && cut.length < 2">
        Укажите начало и конец отрезка через фигуру.
      </p>
      <CoordinateForm
        v-if="cut.length < (splitKind === 'arc' ? 3 : 2)"
        :from="cut.at(-1)"
        @submit="emit('point', $event)"
      />
      <button
        v-else
        class="toolbar-button"
        type="button"
        @click="emit('mode', 'split')"
      >
        {{ splitKind === 'arc' ? 'Провести другую дугу' : 'Провести другой отрезок' }}
      </button>
      <button
        class="primary-button"
        type="button"
        :disabled="!canApply"
        @click="emit('apply')"
      >
        Применить разрез
      </button>
    </template>
    <template v-else>
      <p v-if="!seams.length">
        У этих фигур нет общей прямой стороны на одном слое.
      </p>
      <p v-else>
        Выберите подсвеченную границу на поле. Для применения доступна клавиша Delete.
      </p>
      <button
        v-for="(_, index) in seams"
        :key="index"
        type="button"
        class="toolbar-button"
        :aria-pressed="activeSeam === index"
        @click="emit('seam', index)"
      >
        Общая граница {{ index + 1 }}
      </button>
      <label
        v-if="seams.length"
        class="field"
      >
        Тип и стиль результата
        <select
          :value="appearance"
          @change="emit('appearance', ($event.target as HTMLSelectElement).value as 'first' | 'second')"
        >
          <option value="first">Первый объект · {{ objects[0]?.name }}</option>
          <option value="second">Второй объект · {{ objects[1]?.name }}</option>
        </select>
      </label>
      <button
        class="primary-button"
        type="button"
        :disabled="!canApply"
        @click="emit('apply')"
      >
        Убрать общую границу
      </button>
    </template>
    <p
      v-if="error"
      class="field-error"
      role="alert"
    >
      {{ error }}
    </p>
    <button
      class="toolbar-button"
      type="button"
      @click="emit('mode', undefined)"
    >
      Выйти из правки
    </button>
  </section>
</template>
