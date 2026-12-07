<script setup lang="ts">
import { ref } from 'vue'
import type { ProjectDocument } from '../domain/project'
import { applyView, captureView } from '../domain/views'
const props = defineProps<{ project: ProjectDocument }>()
const emit = defineEmits<{ change: [project: ProjectDocument] }>()
const name = ref('')
function save() {
  if (!name.value.trim()) return
  const preset = captureView(props.project, name.value)
  const others = (props.project.viewPresets ?? []).filter(p => p.name !== preset.name)
  emit('change', { ...props.project, viewPresets: [...others, preset] })
  name.value = ''
}
function standard(name: string, ids: string[]) {
  const preset = captureView(props.project, name)
  for (const layer of props.project.layers) preset.layers[layer.id] = ids.includes(layer.id)
  emit('change', applyView(props.project, preset))
}
</script>

<template>
  <details class="view-presets">
    <summary>Виды чертежа</summary>
    <div class="drawing-actions">
      <div class="compact-actions">
        <button
          type="button"
          class="toolbar-button"
          @click="standard('Обмерный план', ['site', 'buildings', 'notes'])"
        >
          Обмерный
        </button>
        <button
          type="button"
          class="toolbar-button"
          @click="standard('План покрытий', ['site', 'surfaces', 'buildings', 'notes'])"
        >
          Покрытия
        </button>
        <button
          type="button"
          class="toolbar-button"
          @click="standard('Посадочный план', ['site', 'buildings', 'plants', 'notes'])"
        >
          Посадки
        </button>
      </div>
      <form
        class="drawing-actions"
        @submit.prevent="save"
      >
        <label class="field">Название вида<input
          v-model="name"
          maxlength="200"
          placeholder="Текущая видимость"
        ></label>
        <button
          type="submit"
          class="toolbar-button"
          :disabled="!name.trim()"
        >
          Сохранить вид
        </button>
      </form>
      <div
        v-for="preset in project.viewPresets"
        :key="preset.id"
        class="compact-actions"
      >
        <button
          type="button"
          class="toolbar-button"
          :aria-label="`Вид: ${preset.name}`"
          @click="emit('change', applyView(project, preset))"
        >
          {{ preset.name }}
        </button>
        <button
          type="button"
          class="toolbar-button"
          :aria-label="`Удалить вид: ${preset.name}`"
          @click="emit('change', { ...project, viewPresets: project.viewPresets?.filter(p => p.id !== preset.id) })"
        >
          ×
        </button>
      </div>
    </div>
  </details>
</template>
