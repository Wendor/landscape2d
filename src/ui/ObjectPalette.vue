<script setup lang="ts">
import { computed } from 'vue'
import type { SceneObject } from '../domain/scene'
import { catalog } from '../catalog/catalog'
import { objectBounds } from '../domain/scene'
import { fitBounds } from '../editor/camera'
import ShapeMark from './ShapeMark.vue'

const props = defineProps<{ samples: readonly SceneObject[] }>()
const emit = defineEmits<{
  choose: [sample: SceneObject, dragging?: boolean]
  remove: [id: string]
  dragEnd: []
}>()
const entries = computed(() => [
  ...catalog.map((sample) => ({ sample, removable: false })),
  ...props.samples.map((sample) => ({ sample, removable: true })),
])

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
              :path-width-mm="sample.pathWidthMm"
            />
          </svg>
          <span>{{ sample.name }}</span>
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
