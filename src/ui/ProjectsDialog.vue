<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { formatMeasurement } from '../domain/units'
import { shapeMetrics } from '../geometry/primitives'
import { renderProjectThumbnail } from '../render/thumbnail'
import type { SavedProject } from '../storage/indexedDb'

defineProps<{
  projects: readonly SavedProject[]
  currentId?: string
}>()

const emit = defineEmits<{
  close: []
  open: [id: string]
  create: []
  remove: [id: string]
}>()

const dialog = ref<HTMLDialogElement>()
const dateFormat = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'short', timeStyle: 'short' })

function formatUpdated(timestamp?: number) {
  return timestamp ? dateFormat.format(timestamp) : ''
}

function projectThumbnail(item: SavedProject) {
  return item.thumbnail ?? renderProjectThumbnail(item.document)
}

onMounted(() => {
  dialog.value?.showModal()
})
</script>

<template>
  <dialog
    ref="dialog"
    class="studio-dialog projects-dialog"
    aria-labelledby="projects-title"
    @cancel.prevent="emit('close')"
  >
    <header class="studio-dialog-header">
      <h2 id="projects-title">
        Локальные проекты
      </h2>
      <div class="studio-dialog-actions">
        <button
          type="button"
          class="toolbar-button primary-action"
          @click="emit('create')"
        >
          Новый проект
        </button>
        <button
          type="button"
          class="toolbar-button"
          @click="emit('close')"
        >
          Закрыть
        </button>
      </div>
    </header>
    <div class="studio-dialog-body">
      <p
        v-if="!projects.length"
        class="dialog-empty"
      >
        Сохранённых локальных проектов пока нет.
      </p>
      <ul
        v-else
        class="projects-list"
      >
        <li
          v-for="item in projects"
          :key="item.document.id"
          class="project-row"
          :class="{ current: item.document.id === currentId }"
        >
          <img
            class="project-thumb"
            :src="projectThumbnail(item)"
            alt=""
            width="64"
            height="46"
          >
          <div class="project-row-info">
            <div class="project-row-title">
              <strong>{{ item.document.title || 'Без названия' }}</strong>
              <span
                v-if="item.document.id === currentId"
                class="project-current-badge"
              >Открыт</span>
            </div>
            <div class="project-row-meta">
              <span>{{ formatMeasurement(shapeMetrics(item.document.plot).areaM2) }} м²</span>
              <span>Объектов: {{ item.document.shapes.length }}</span>
              <span v-if="item.updatedAt">{{ formatUpdated(item.updatedAt) }}</span>
            </div>
          </div>
          <div class="project-row-actions">
            <button
              type="button"
              class="toolbar-button"
              :disabled="item.document.id === currentId"
              @click="emit('open', item.document.id)"
            >
              Открыть
            </button>
            <button
              type="button"
              class="toolbar-button danger-action"
              @click="emit('remove', item.document.id)"
            >
              Удалить
            </button>
          </div>
        </li>
      </ul>
    </div>
  </dialog>
</template>
