<script setup lang="ts">
import { computed, ref } from 'vue'
import type { SceneObject } from '../domain/scene'
import { catalog } from '../catalog/catalog'
import { objectBounds } from '../domain/scene'
import { fitBounds } from '../editor/camera'
import ShapeMark from './ShapeMark.vue'

const props = defineProps<{ samples: readonly SceneObject[] }>()
const emit = defineEmits<{
  choose: [sample: SceneObject, dragging?: boolean]
  remove: [id: string]
  rename: [id: string, name: string]
  dragEnd: []
}>()
const search = ref('')
const category = ref('all')
const renaming = ref<string>()
const name = ref('')
function rename(id: string) {
  const value = name.value.trim()
  if (value) emit('rename', id, value)
  renaming.value = undefined
}
const entries = computed(() => [
  ...catalog.map((sample) => ({ sample, removable: false })),
  ...props.samples.map((sample) => ({ sample, removable: true })),
].filter(({ sample, removable }) => (category.value === 'all' || (category.value === 'custom' ? removable : sample.layerId === category.value))
  && `${sample.name} ${sample.plant?.species ?? ''}`.toLocaleLowerCase('ru').includes(search.value.trim().toLocaleLowerCase('ru'))))

function drag(event: DragEvent, sample: SceneObject) {
  if (event.dataTransfer) {
    event.dataTransfer.setData('application/x-landplan-sample', sample.id)
    event.dataTransfer.effectAllowed = 'copy'
  }
  emit('choose', sample, true)
}

function paletteCamera(object: SceneObject) {
  const bounds = objectBounds(object)
  if (bounds.min.y === bounds.max.y) {
    bounds.min.y -= 1200
    bounds.max.y += 1200
  }
  return fitBounds(bounds, { width: 52, height: 36 })
}
</script>

<template>
  <section
    class="palette-flyout-body"
    aria-label="Палитра объектов"
  >
    <div class="flyout-header">
      Добавить объект
    </div>
    <label class="field">Поиск в каталоге<input
      v-model="search"
      type="search"
      placeholder="Название или вид растения"
    ></label>
    <label class="field">Категория каталога<select v-model="category">
      <option value="all">Все категории</option><option value="buildings">Постройки и оборудование</option><option value="surfaces">Покрытия и благоустройство</option><option value="plants">Растения</option><option value="custom">Мои образцы</option>
    </select></label>
    <p v-if="!entries.length">
      Ничего не найдено
    </p>
    <div class="catalog-items">
      <div
        v-for="{ sample, removable } in entries"
        :key="sample.id"
        class="catalog-tile"
      >
        <button
          type="button"
          class="toolbar-button catalog-item"
          draggable="true"
          @dragstart="drag($event, sample)"
          @dragend="emit('dragEnd')"
          @click="emit('choose', sample)"
        >
          <svg
            viewBox="0 0 52 36"
            aria-hidden="true"
          >
            <ShapeMark
              :shape="sample"
              :camera="paletteCamera(sample)"
              :appearance="sample.style"
              :plant="sample.plant"
              :symbol="sample.symbol"
              :path-width-mm="sample.pathWidthMm"
            />
          </svg>
          <span>{{ sample.name }}</span>
        </button>
        <form
          v-if="renaming === sample.id"
          class="catalog-rename"
          @submit.prevent="rename(sample.id)"
        >
          <input
            v-model="name"
            aria-label="Название образца"
            @keydown.esc="renaming = undefined"
          >
          <button
            type="submit"
            class="toolbar-button"
          >
            Сохранить имя
          </button>
        </form>
        <button
          v-else-if="removable"
          type="button"
          class="toolbar-button catalog-rename-button"
          :aria-label="`Переименовать образец «${sample.name}»`"
          @click="renaming = sample.id; name = sample.name"
        >
          ✎
        </button>
        <button
          v-if="removable"

          type="button"
          class="toolbar-button danger-action catalog-remove"
          :aria-label="`Удалить образец «${sample.name}»`"
          title="Удалить образец"
          @click="emit('remove', sample.id)"
        >
          ×
        </button>
      </div>
    </div>
  </section>
</template>
