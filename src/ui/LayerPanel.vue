<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import type { Annotation } from '../domain/annotations'
import { dimensionGeometry } from '../domain/annotations'
import { layerNames } from '../domain/scene'
import type { Layer, LayerId, ObjectGroup, SceneObject } from '../domain/scene'
import { hasMeasurableEdges, objectLabelLines } from '../render/annotationLayout'

const props = defineProps<{
  layers: Layer[]
  groups: ObjectGroup[]
  objects: SceneObject[]
  annotations: Annotation[]
  selection: readonly string[]
  activeGroupId?: string
  activeNoteId?: string
  plotSelected?: boolean
  siteEditable?: boolean
  notesWritable?: boolean
}>()

const emit = defineEmits<{
  toggle: [layer: LayerId, field: 'visible' | 'locked']
  toggleGroup: [groupId: string, field: 'visible' | 'locked' | 'collapsed']
  toggleObject: [id: string, field: 'visible' | 'locked']
  toggleAnnotation: [id: string, field: 'visible' | 'locked']
  select: [id: string, add: boolean, direct: boolean]
  selectGroup: [groupId: string, add: boolean]
  enterGroup: [groupId: string]
  selectPlot: []
  editPlot: []
  selectNote: [id: string]
  groupSelection: []
  ungroupSelection: [groupId?: string]
  renameGroup: [groupId: string, name: string]
  renameObject: [id: string, name: string]
  moveObject: [id: string, target: { layerId?: LayerId; groupId?: string | null; targetId?: string; position?: 'before' | 'after' }]
  moveAnnotationGroup: [id: string, groupId?: string | null]
  contextMenu: [payload: { x: number; y: number; target: 'shape' | 'group'; id: string }]
}>()

const layerDisplayOrder: readonly LayerId[] = ['notes', 'plants', 'buildings', 'surfaces', 'site']
const filterBadges: Record<LayerId, string> = {
  notes: 'Разм',
  plants: 'Раст',
  buildings: 'Постр',
  surfaces: 'Покр',
  site: 'Уч',
}

const search = ref('')
const collapsedLayers = ref<Partial<Record<LayerId, boolean>>>({})
const groupsSectionCollapsed = ref(false)
const editingId = ref<{ kind: 'group' | 'object'; id: string }>()
const editText = ref('')
const editInput = ref<HTMLInputElement[]>()

const dragState = ref<{ kind: 'object' | 'annotation'; id: string }>()
const dropHighlight = ref<{ kind: 'object' | 'group' | 'layer'; id: string; position?: 'before' | 'after' }>()

const orderedLayers = computed(() => {
  const byId = new Map(props.layers.map((layer) => [layer.id, layer]))
  return layerDisplayOrder.flatMap((id) => byId.get(id) ? [byId.get(id)!] : [])
})

const hasGroupedSelection = computed(() =>
  props.objects.some((object) => props.selection.includes(object.id) && !!object.groupId),
)

const query = computed(() => search.value.trim().toLowerCase())

function matchesSearch(text: string) {
  return !query.value || text.toLowerCase().includes(query.value)
}

function noteTitle(note: Annotation) {
  return note.kind === 'text' ? (note.text.trim() || 'Подпись') : dimensionGeometry(note).text
}

function layerTotalCount(layerId: LayerId) {
  if (layerId === 'notes') return props.annotations.length + attachedNotes.value.length
  return props.objects.reduce((sum, item) => sum + (item.layerId === layerId ? 1 : 0), 0)
}

function layerObjects(layerId: LayerId) {
  const list = props.objects.filter((item) =>
    item.layerId === layerId && !item.groupId && matchesSearch(item.name || 'Объект'),
  )
  return [...list].reverse()
}

function ungroupedNotes() {
  return props.annotations.filter((note) => !note.groupId && matchesSearch(noteTitle(note)))
}

const attachedNotes = computed(() => props.objects.filter((object) =>
  objectLabelLines(object).length || (object.showDimensions && hasMeasurableEdges(object)),
))
const filteredAttachedNotes = computed(() => attachedNotes.value.filter((object) =>
  matchesSearch(`Разметка: ${object.name || 'Объект'}`),
))

function groupObjects(groupId: string) {
  const list = props.objects.filter((item) =>
    item.groupId === groupId && matchesSearch(item.name || 'Объект'),
  )
  return [...list].reverse()
}

function groupNotes(groupId: string) {
  return props.annotations.filter((note) => note.groupId === groupId && matchesSearch(noteTitle(note)))
}

function groupItemCount(groupId: string) {
  return props.objects.filter((item) => item.groupId === groupId).length
    + props.annotations.filter((note) => note.groupId === groupId).length
}

function filteredGroups() {
  if (!query.value) return props.groups
  return props.groups.filter((group) =>
    matchesSearch(group.name)
    || groupObjects(group.id).length > 0
    || groupNotes(group.id).length > 0,
  )
}

function isGroupSelected(groupId: string) {
  const members = props.objects.filter((item) => item.groupId === groupId)
  return members.length > 0 && members.every((item) => props.selection.includes(item.id))
}

function toggleLayerCollapse(layerId: LayerId) {
  collapsedLayers.value = { ...collapsedLayers.value, [layerId]: !collapsedLayers.value[layerId] }
}

async function beginRename(kind: 'group' | 'object', id: string, current: string) {
  editingId.value = { kind, id }
  editText.value = current
  await nextTick()
  const input = editInput.value?.[0]
  input?.focus()
  input?.select()
}

function commitRename() {
  const target = editingId.value
  editingId.value = undefined
  if (!target) return
  const next = editText.value.trim()
  if (!next) return
  if (target.kind === 'group') emit('renameGroup', target.id, next)
  else emit('renameObject', target.id, next)
}

function cancelRename() {
  editingId.value = undefined
}

function startDrag(kind: 'object' | 'annotation', id: string, event: DragEvent) {
  dragState.value = { kind, id }
  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData('text/plain', id)
  }
}

function endDrag() {
  dragState.value = undefined
  dropHighlight.value = undefined
}

function onObjectDragOver(targetId: string, event: DragEvent) {
  if (dragState.value?.kind !== 'object' || dragState.value.id === targetId) return
  event.preventDefault()
  const rect = (event.currentTarget as HTMLElement).getBoundingClientRect()
  const position = event.clientY < rect.top + rect.height / 2 ? 'before' : 'after'
  dropHighlight.value = { kind: 'object', id: targetId, position }
}

function onObjectDrop(targetObject: SceneObject, event: DragEvent) {
  event.preventDefault()
  const dragged = dragState.value
  const visualPos = dropHighlight.value?.position ?? 'before'
  endDrag()
  if (dragged?.kind !== 'object' || dragged.id === targetObject.id) return
  const orderPos = visualPos === 'before' ? 'after' : 'before'
  emit('moveObject', dragged.id, {
    layerId: targetObject.layerId,
    groupId: targetObject.groupId ?? null,
    targetId: targetObject.id,
    position: orderPos,
  })
}

function onGroupDragOver(groupId: string, event: DragEvent) {
  if (!dragState.value) return
  event.preventDefault()
  dropHighlight.value = { kind: 'group', id: groupId }
}

function onGroupDrop(groupId: string, event: DragEvent) {
  event.preventDefault()
  const dragged = dragState.value
  endDrag()
  if (!dragged) return
  if (dragged.kind === 'object') {
    emit('moveObject', dragged.id, { groupId })
  } else {
    emit('moveAnnotationGroup', dragged.id, groupId)
  }
}

function onLayerDragOver(layerId: LayerId, event: DragEvent) {
  if (!dragState.value) return
  if (dragState.value.kind === 'annotation' && layerId !== 'notes') return
  if (dragState.value.kind === 'object' && layerId === 'notes') return
  event.preventDefault()
  dropHighlight.value = { kind: 'layer', id: layerId }
}

function onLayerDrop(layerId: LayerId, event: DragEvent) {
  event.preventDefault()
  const dragged = dragState.value
  endDrag()
  if (!dragged) return
  if (dragged.kind === 'annotation' && layerId === 'notes') {
    emit('moveAnnotationGroup', dragged.id, null)
  } else if (dragged.kind === 'object' && layerId !== 'notes') {
    emit('moveObject', dragged.id, { layerId, groupId: null })
  }
}

function objectRowLocked(object: SceneObject, group?: ObjectGroup) {
  const layer = props.layers.find((entry) => entry.id === object.layerId)
  return !layer?.visible || layer.locked || object.visible === false || !!object.locked
    || (group ? !group.visible || group.locked : false)
}

function noteRowLocked(note: Annotation, group?: ObjectGroup) {
  const layer = props.layers.find((entry) => entry.id === 'notes')
  return !layer?.visible || layer.locked || note.visible === false || !!note.locked
    || (group ? !group.visible || group.locked : false)
}

function objectSwatchColor(object: SceneObject) {
  return object.style.fillEnabled === false ? object.style.stroke : object.style.fill
}

function startRenameGroup(groupId: string) {
  const group = props.groups.find((entry) => entry.id === groupId)
  if (group) beginRename('group', group.id, group.name)
}

defineExpose({ startRenameGroup })
</script>

<template>
  <section
    class="layers-panel"
    aria-label="Слои"
  >
    <div
      class="layer-filters"
      role="group"
      aria-label="Фильтры видимости категорий"
    >
      <button
        v-for="layer in orderedLayers"
        :key="`flt-${layer.id}`"
        type="button"
        class="layer-filter-chip"
        :aria-pressed="layer.visible"
        :aria-label="`Фильтр категории «${layerNames[layer.id]}»`"
        :title="`${layerNames[layer.id]}: ${layer.visible ? 'показано' : 'скрыто'}`"
        @click="emit('toggle', layer.id, 'visible')"
      >
        {{ filterBadges[layer.id] }}
      </button>
    </div>

    <div class="layer-toolbar">
      <input
        v-model="search"
        type="search"
        class="layer-search-input"
        placeholder="Поиск в слоях…"
        aria-label="Поиск по слоям и группам"
      >
      <button
        type="button"
        class="layer-action-btn"
        :disabled="!selection.length"
        title="Сгруппировать выделенные объекты"
        aria-label="Сгруппировать"
        @click="emit('groupSelection')"
      >
        + Гр
      </button>
      <button
        type="button"
        class="layer-action-btn"
        :disabled="!hasGroupedSelection"
        title="Разгруппировать"
        aria-label="Разгруппировать"
        @click="emit('ungroupSelection')"
      >
        − Гр
      </button>
    </div>

    <section
      v-if="groups.length"
      class="layer-row layer-groups-section"
    >
      <div class="layer-header layer-groups-header">
        <button
          type="button"
          class="layer-collapse-btn"
          :aria-expanded="!groupsSectionCollapsed"
          aria-label="Свернуть или развернуть группы"
          @click="groupsSectionCollapsed = !groupsSectionCollapsed"
        >
          {{ groupsSectionCollapsed ? '▸' : '▾' }}
        </button>
        <div class="layer-title-wrap">
          <h3>Группы</h3>
          <span class="layer-count">{{ groups.length }}</span>
        </div>
      </div>

      <div
        v-if="!groupsSectionCollapsed"
        class="layer-groups-list"
      >
        <div
          v-for="group in filteredGroups()"
          :key="group.id"
          class="layer-group-row"
          :class="{
            'layer-hidden': !group.visible,
            'group-active': activeGroupId === group.id,
            'layer-drop-into': dropHighlight?.kind === 'group' && dropHighlight.id === group.id,
          }"
          @dragover="onGroupDragOver(group.id, $event)"
          @dragleave="dropHighlight = undefined"
          @drop="onGroupDrop(group.id, $event)"
          @contextmenu.prevent.stop="emit('contextMenu', { x: $event.clientX, y: $event.clientY, target: 'group', id: group.id })"
        >
          <div class="layer-group-header">
            <button
              type="button"
              class="layer-collapse-btn"
              :aria-expanded="!group.collapsed"
              :aria-label="`Развернуть группу «${group.name}»`"
              @click="emit('toggleGroup', group.id, 'collapsed')"
            >
              {{ group.collapsed ? '▸' : '▾' }}
            </button>
            <button
              type="button"
              class="layer-mini-btn"
              :class="{ active: group.visible }"
              :title="group.visible ? 'Скрыть группу' : 'Показать группу'"
              :aria-label="`Видимость группы «${group.name}»`"
              :aria-pressed="group.visible"
              @click="emit('toggleGroup', group.id, 'visible')"
            >
              <svg
                viewBox="0 0 18 18"
                aria-hidden="true"
              >
                <path
                  v-if="group.visible"
                  d="M1.5 9s2.8-4.5 7.5-4.5S16.5 9 16.5 9s-2.8 4.5-7.5 4.5S1.5 9 1.5 9z"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.4"
                />
                <circle
                  v-if="group.visible"
                  cx="9"
                  cy="9"
                  r="2.2"
                  fill="currentColor"
                />
                <path
                  v-else
                  d="M2.5 9c2.2 2.4 4.3 3.2 6.5 3.2s4.3-.8 6.5-3.2M4 11.2l-1.2 1.8M9 12.2v2M14 11.2l1.2 1.8"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.4"
                  stroke-linecap="round"
                />
              </svg>
            </button>
            <input
              v-if="editingId?.kind === 'group' && editingId.id === group.id"
              ref="editInput"
              v-model="editText"
              type="text"
              class="layer-rename-input"
              aria-label="Новое имя группы"
              @blur="commitRename"
              @keydown.enter.prevent="commitRename"
              @keydown.escape.prevent="cancelRename"
            >
            <button
              v-else
              type="button"
              class="layer-item-button layer-group-button"
              :disabled="!group.visible || group.locked"
              :aria-pressed="isGroupSelected(group.id)"
              :title="`${group.name} (${groupItemCount(group.id)}) · Двойной клик: переименовать`"
              @click="emit('selectGroup', group.id, $event.shiftKey)"
              @dblclick="beginRename('group', group.id, group.name)"
            >
              {{ group.name }}
            </button>
            <span class="layer-count">{{ groupItemCount(group.id) }}</span>
            <button
              type="button"
              class="layer-mini-btn"
              :class="{ active: group.locked, locked: group.locked }"
              :title="group.locked ? 'Разблокировать группу' : 'Заблокировать группу'"
              :aria-label="`Блокировка группы «${group.name}»`"
              :aria-pressed="group.locked"
              @click="emit('toggleGroup', group.id, 'locked')"
            >
              <svg
                viewBox="0 0 18 18"
                aria-hidden="true"
              >
                <rect
                  x="4"
                  y="8"
                  width="10"
                  height="7"
                  rx="1.5"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.4"
                />
                <path
                  v-if="group.locked"
                  d="M6.2 8V5.8a2.8 2.8 0 0 1 5.6 0V8"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.4"
                />
                <path
                  v-else
                  d="M6.2 8V5.8a2.8 2.8 0 0 1 5.2-1.4"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.4"
                  stroke-linecap="round"
                />
              </svg>
            </button>
          </div>

          <ul
            v-if="!group.collapsed"
            class="layer-group-children"
          >
            <li
              v-for="object in groupObjects(group.id)"
              :key="object.id"
              class="layer-item-row"
              :class="{
                'item-hidden': object.visible === false,
                'layer-drop-before': dropHighlight?.kind === 'object' && dropHighlight.id === object.id && dropHighlight.position === 'before',
                'layer-drop-after': dropHighlight?.kind === 'object' && dropHighlight.id === object.id && dropHighlight.position === 'after',
              }"
              draggable="true"
              @dragstart="startDrag('object', object.id, $event)"
              @dragend="endDrag"
              @dragover="onObjectDragOver(object.id, $event)"
              @drop="onObjectDrop(object, $event)"
              @contextmenu.prevent.stop="emit('contextMenu', { x: $event.clientX, y: $event.clientY, target: 'shape', id: object.id })"
            >
              <span
                class="layer-swatch"
                :style="{ background: objectSwatchColor(object) }"
                aria-hidden="true"
              />
              <input
                v-if="editingId?.kind === 'object' && editingId.id === object.id"
                ref="editInput"
                v-model="editText"
                type="text"
                class="layer-rename-input"
                aria-label="Новое имя объекта"
                @blur="commitRename"
                @keydown.enter.prevent="commitRename"
                @keydown.escape.prevent="cancelRename"
              >
              <button
                v-else
                type="button"
                class="layer-item-button"
                :disabled="objectRowLocked(object, group)"
                :aria-pressed="selection.includes(object.id)"
                :title="`${object.name || 'Объект'} (${layerNames[object.layerId]})`"
                @click="emit('select', object.id, $event.shiftKey, true)"
                @dblclick="beginRename('object', object.id, object.name || 'Объект')"
              >
                {{ object.name || 'Объект' }}
              </button>
              <button
                type="button"
                class="layer-mini-btn"
                :class="{ active: object.visible !== false }"
                :title="object.visible === false ? 'Показать объект' : 'Скрыть объект'"
                :aria-label="`Видимость объекта «${object.name || 'Объект'}»`"
                :aria-pressed="object.visible !== false"
                @click="emit('toggleObject', object.id, 'visible')"
              >
                <svg
                  viewBox="0 0 18 18"
                  aria-hidden="true"
                >
                  <path
                    v-if="object.visible !== false"
                    d="M1.5 9s2.8-4.5 7.5-4.5S16.5 9 16.5 9s-2.8 4.5-7.5 4.5S1.5 9 1.5 9z"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.4"
                  />
                  <circle
                    v-if="object.visible !== false"
                    cx="9"
                    cy="9"
                    r="2.2"
                    fill="currentColor"
                  />
                  <path
                    v-else
                    d="M2.5 9c2.2 2.4 4.3 3.2 6.5 3.2s4.3-.8 6.5-3.2"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.4"
                    stroke-linecap="round"
                  />
                </svg>
              </button>
              <button
                type="button"
                class="layer-mini-btn"
                :class="{ active: !!object.locked, locked: !!object.locked }"
                :title="object.locked ? 'Разблокировать объект' : 'Заблокировать объект'"
                :aria-label="`Блокировка объекта «${object.name || 'Объект'}»`"
                :aria-pressed="!!object.locked"
                @click="emit('toggleObject', object.id, 'locked')"
              >
                <svg
                  viewBox="0 0 18 18"
                  aria-hidden="true"
                >
                  <rect
                    x="4"
                    y="8"
                    width="10"
                    height="7"
                    rx="1.5"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.4"
                  />
                  <path
                    v-if="object.locked"
                    d="M6.2 8V5.8a2.8 2.8 0 0 1 5.6 0V8"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.4"
                  />
                  <path
                    v-else
                    d="M6.2 8V5.8a2.8 2.8 0 0 1 5.2-1.4"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.4"
                    stroke-linecap="round"
                  />
                </svg>
              </button>
            </li>
            <li
              v-for="note in groupNotes(group.id)"
              :key="note.id"
              class="layer-item-row"
              :class="{ 'item-hidden': note.visible === false }"
              draggable="true"
              @dragstart="startDrag('annotation', note.id, $event)"
              @dragend="endDrag"
            >
              <span
                class="layer-swatch note-swatch"
                aria-hidden="true"
              />
              <button
                type="button"
                class="layer-item-button"
                :disabled="noteRowLocked(note, group)"
                :aria-pressed="activeNoteId === note.id"
                @click="emit('selectNote', note.id)"
              >
                {{ noteTitle(note) }}
              </button>
              <button
                type="button"
                class="layer-mini-btn"
                :class="{ active: note.visible !== false }"
                :aria-label="`Видимость разметки «${noteTitle(note)}»`"
                :aria-pressed="note.visible !== false"
                @click="emit('toggleAnnotation', note.id, 'visible')"
              >
                <svg
                  viewBox="0 0 18 18"
                  aria-hidden="true"
                >
                  <path
                    v-if="note.visible !== false"
                    d="M1.5 9s2.8-4.5 7.5-4.5S16.5 9 16.5 9s-2.8 4.5-7.5 4.5S1.5 9 1.5 9z"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.4"
                  />
                  <circle
                    v-if="note.visible !== false"
                    cx="9"
                    cy="9"
                    r="2.2"
                    fill="currentColor"
                  />
                  <path
                    v-else
                    d="M2.5 9c2.2 2.4 4.3 3.2 6.5 3.2s4.3-.8 6.5-3.2"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.4"
                    stroke-linecap="round"
                  />
                </svg>
              </button>
              <button
                type="button"
                class="layer-mini-btn"
                :class="{ active: !!note.locked, locked: !!note.locked }"
                :aria-label="`Блокировка разметки «${noteTitle(note)}»`"
                :aria-pressed="!!note.locked"
                @click="emit('toggleAnnotation', note.id, 'locked')"
              >
                <svg
                  viewBox="0 0 18 18"
                  aria-hidden="true"
                >
                  <rect
                    x="4"
                    y="8"
                    width="10"
                    height="7"
                    rx="1.5"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.4"
                  />
                  <path
                    v-if="note.locked"
                    d="M6.2 8V5.8a2.8 2.8 0 0 1 5.6 0V8"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.4"
                  />
                  <path
                    v-else
                    d="M6.2 8V5.8a2.8 2.8 0 0 1 5.2-1.4"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.4"
                    stroke-linecap="round"
                  />
                </svg>
              </button>
            </li>
          </ul>
        </div>
      </div>
    </section>

    <section
      v-for="layer in orderedLayers"
      :key="layer.id"
      class="layer-row"
      :class="{
        'layer-hidden': !layer.visible,
        'layer-drop-into': dropHighlight?.kind === 'layer' && dropHighlight.id === layer.id,
      }"
      @dragover="onLayerDragOver(layer.id, $event)"
      @dragleave="dropHighlight = undefined"
      @drop="onLayerDrop(layer.id, $event)"
    >
      <div class="layer-header">
        <button
          type="button"
          class="layer-collapse-btn"
          :aria-expanded="!collapsedLayers[layer.id]"
          :aria-label="`Свернуть слой «${layerNames[layer.id]}»`"
          @click="toggleLayerCollapse(layer.id)"
        >
          {{ collapsedLayers[layer.id] ? '▸' : '▾' }}
        </button>

        <label
          class="layer-icon-toggle layer-eye"
          :class="{ active: layer.visible }"
          :title="layer.visible ? 'Скрыть слой' : 'Показать слой'"
        >
          <input
            type="checkbox"
            class="layer-icon-input"
            :checked="layer.visible"
            :aria-label="`Видимость слоя «${layerNames[layer.id]}»`"
            @change="emit('toggle', layer.id, 'visible')"
          >
          <svg
            viewBox="0 0 18 18"
            aria-hidden="true"
          >
            <path
              v-if="layer.visible"
              d="M1.5 9s2.8-4.5 7.5-4.5S16.5 9 16.5 9s-2.8 4.5-7.5 4.5S1.5 9 1.5 9z"
              fill="none"
              stroke="currentColor"
              stroke-width="1.4"
            />
            <circle
              v-if="layer.visible"
              cx="9"
              cy="9"
              r="2.2"
              fill="currentColor"
            />
            <path
              v-else
              d="M2.5 9c2.2 2.4 4.3 3.2 6.5 3.2s4.3-.8 6.5-3.2M4 11.2l-1.2 1.8M9 12.2v2M14 11.2l1.2 1.8"
              fill="none"
              stroke="currentColor"
              stroke-width="1.4"
              stroke-linecap="round"
            />
          </svg>
        </label>

        <div class="layer-title-wrap">
          <h3>{{ layerNames[layer.id] }}</h3>
          <span
            v-if="layerTotalCount(layer.id)"
            class="layer-count"
          >{{ layerTotalCount(layer.id) }}</span>
        </div>

        <label
          class="layer-icon-toggle layer-lock"
          :class="{ active: layer.locked }"
          :title="layer.locked ? 'Разблокировать слой' : 'Заблокировать слой'"
        >
          <input
            type="checkbox"
            class="layer-icon-input"
            :checked="layer.locked"
            :aria-label="`Блокировка слоя «${layerNames[layer.id]}»`"
            @change="emit('toggle', layer.id, 'locked')"
          >
          <svg
            viewBox="0 0 18 18"
            aria-hidden="true"
          >
            <rect
              x="4"
              y="8"
              width="10"
              height="7"
              rx="1.5"
              fill="none"
              stroke="currentColor"
              stroke-width="1.4"
            />
            <path
              v-if="layer.locked"
              d="M6.2 8V5.8a2.8 2.8 0 0 1 5.6 0V8"
              fill="none"
              stroke="currentColor"
              stroke-width="1.4"
            />
            <path
              v-else
              d="M6.2 8V5.8a2.8 2.8 0 0 1 5.2-1.4"
              fill="none"
              stroke="currentColor"
              stroke-width="1.4"
              stroke-linecap="round"
            />
          </svg>
        </label>
      </div>

      <template v-if="!collapsedLayers[layer.id]">
        <ul v-if="layer.id === 'site'">
          <li
            v-if="matchesSearch('Граница участка')"
            class="layer-item-row"
          >
            <span
              class="layer-swatch plot-swatch"
              aria-hidden="true"
            />
            <button
              type="button"
              class="layer-item-button"
              :disabled="!siteEditable"
              :aria-pressed="plotSelected"
              title="Выбрать границу участка · Двойной клик: править контур"
              @click="emit('selectPlot')"
              @dblclick="emit('editPlot')"
            >
              Граница участка
            </button>
          </li>
          <li
            v-for="object in layerObjects('site')"
            :key="object.id"
            class="layer-item-row"
            :class="{
              'item-hidden': object.visible === false,
              'layer-drop-before': dropHighlight?.kind === 'object' && dropHighlight.id === object.id && dropHighlight.position === 'before',
              'layer-drop-after': dropHighlight?.kind === 'object' && dropHighlight.id === object.id && dropHighlight.position === 'after',
            }"
            draggable="true"
            @dragstart="startDrag('object', object.id, $event)"
            @dragend="endDrag"
            @dragover="onObjectDragOver(object.id, $event)"
            @drop="onObjectDrop(object, $event)"
            @contextmenu.prevent.stop="emit('contextMenu', { x: $event.clientX, y: $event.clientY, target: 'shape', id: object.id })"
          >
            <span
              class="layer-swatch"
              :style="{ background: objectSwatchColor(object) }"
              aria-hidden="true"
            />
            <input
              v-if="editingId?.kind === 'object' && editingId.id === object.id"
              ref="editInput"
              v-model="editText"
              type="text"
              class="layer-rename-input"
              aria-label="Новое имя объекта"
              @blur="commitRename"
              @keydown.enter.prevent="commitRename"
              @keydown.escape.prevent="cancelRename"
            >
            <button
              v-else
              type="button"
              class="layer-item-button"
              :disabled="objectRowLocked(object)"
              :aria-pressed="selection.includes(object.id)"
              @click="emit('select', object.id, $event.shiftKey, true)"
              @dblclick="beginRename('object', object.id, object.name || 'Объект')"
            >
              {{ object.name || 'Объект' }}
            </button>
            <button
              type="button"
              class="layer-mini-btn"
              :class="{ active: object.visible !== false }"
              :aria-label="`Видимость объекта «${object.name || 'Объект'}»`"
              :aria-pressed="object.visible !== false"
              @click="emit('toggleObject', object.id, 'visible')"
            >
              <svg
                viewBox="0 0 18 18"
                aria-hidden="true"
              >
                <path
                  v-if="object.visible !== false"
                  d="M1.5 9s2.8-4.5 7.5-4.5S16.5 9 16.5 9s-2.8 4.5-7.5 4.5S1.5 9 1.5 9z"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.4"
                />
                <circle
                  v-if="object.visible !== false"
                  cx="9"
                  cy="9"
                  r="2.2"
                  fill="currentColor"
                />
                <path
                  v-else
                  d="M2.5 9c2.2 2.4 4.3 3.2 6.5 3.2s4.3-.8 6.5-3.2"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.4"
                  stroke-linecap="round"
                />
              </svg>
            </button>
            <button
              type="button"
              class="layer-mini-btn"
              :class="{ active: !!object.locked, locked: !!object.locked }"
              :aria-label="`Блокировка объекта «${object.name || 'Объект'}»`"
              :aria-pressed="!!object.locked"
              @click="emit('toggleObject', object.id, 'locked')"
            >
              <svg
                viewBox="0 0 18 18"
                aria-hidden="true"
              >
                <rect
                  x="4"
                  y="8"
                  width="10"
                  height="7"
                  rx="1.5"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.4"
                />
                <path
                  v-if="object.locked"
                  d="M6.2 8V5.8a2.8 2.8 0 0 1 5.6 0V8"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.4"
                />
                <path
                  v-else
                  d="M6.2 8V5.8a2.8 2.8 0 0 1 5.2-1.4"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.4"
                  stroke-linecap="round"
                />
              </svg>
            </button>
          </li>
        </ul>

        <ul v-else-if="layer.id === 'notes' && (ungroupedNotes().length || filteredAttachedNotes.length)">
          <li
            v-for="object in filteredAttachedNotes"
            :key="`attached:${object.id}`"
            class="layer-item-row"
          >
            <span
              class="layer-swatch note-swatch"
              aria-hidden="true"
            />
            <button
              type="button"
              class="layer-item-button"
              :disabled="!notesWritable || objectRowLocked(object)"
              :aria-pressed="selection.includes(object.id)"
              @click="emit('select', object.id, false, true)"
            >
              Разметка: {{ object.name || 'Объект' }}
            </button>
          </li>
          <li
            v-for="note in ungroupedNotes()"
            :key="note.id"
            class="layer-item-row"
            :class="{ 'item-hidden': note.visible === false }"
            draggable="true"
            @dragstart="startDrag('annotation', note.id, $event)"
            @dragend="endDrag"
          >
            <span
              class="layer-swatch note-swatch"
              aria-hidden="true"
            />
            <button
              type="button"
              class="layer-item-button"
              :disabled="noteRowLocked(note)"
              :aria-pressed="activeNoteId === note.id"
              @click="emit('selectNote', note.id)"
            >
              {{ noteTitle(note) }}
            </button>
            <button
              type="button"
              class="layer-mini-btn"
              :class="{ active: note.visible !== false }"
              :aria-label="`Видимость разметки «${noteTitle(note)}»`"
              :aria-pressed="note.visible !== false"
              @click="emit('toggleAnnotation', note.id, 'visible')"
            >
              <svg
                viewBox="0 0 18 18"
                aria-hidden="true"
              >
                <path
                  v-if="note.visible !== false"
                  d="M1.5 9s2.8-4.5 7.5-4.5S16.5 9 16.5 9s-2.8 4.5-7.5 4.5S1.5 9 1.5 9z"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.4"
                />
                <circle
                  v-if="note.visible !== false"
                  cx="9"
                  cy="9"
                  r="2.2"
                  fill="currentColor"
                />
                <path
                  v-else
                  d="M2.5 9c2.2 2.4 4.3 3.2 6.5 3.2s4.3-.8 6.5-3.2"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.4"
                  stroke-linecap="round"
                />
              </svg>
            </button>
            <button
              type="button"
              class="layer-mini-btn"
              :class="{ active: !!note.locked, locked: !!note.locked }"
              :aria-label="`Блокировка разметки «${noteTitle(note)}»`"
              :aria-pressed="!!note.locked"
              @click="emit('toggleAnnotation', note.id, 'locked')"
            >
              <svg
                viewBox="0 0 18 18"
                aria-hidden="true"
              >
                <rect
                  x="4"
                  y="8"
                  width="10"
                  height="7"
                  rx="1.5"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.4"
                />
                <path
                  v-if="note.locked"
                  d="M6.2 8V5.8a2.8 2.8 0 0 1 5.6 0V8"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.4"
                />
                <path
                  v-else
                  d="M6.2 8V5.8a2.8 2.8 0 0 1 5.2-1.4"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.4"
                  stroke-linecap="round"
                />
              </svg>
            </button>
          </li>
        </ul>

        <ul v-else-if="layerObjects(layer.id).length">
          <li
            v-for="object in layerObjects(layer.id)"
            :key="object.id"
            class="layer-item-row"
            :class="{
              'item-hidden': object.visible === false,
              'layer-drop-before': dropHighlight?.kind === 'object' && dropHighlight.id === object.id && dropHighlight.position === 'before',
              'layer-drop-after': dropHighlight?.kind === 'object' && dropHighlight.id === object.id && dropHighlight.position === 'after',
            }"
            draggable="true"
            @dragstart="startDrag('object', object.id, $event)"
            @dragend="endDrag"
            @dragover="onObjectDragOver(object.id, $event)"
            @drop="onObjectDrop(object, $event)"
            @contextmenu.prevent.stop="emit('contextMenu', { x: $event.clientX, y: $event.clientY, target: 'shape', id: object.id })"
          >
            <span
              class="layer-swatch"
              :style="{ background: objectSwatchColor(object) }"
              aria-hidden="true"
            />
            <input
              v-if="editingId?.kind === 'object' && editingId.id === object.id"
              ref="editInput"
              v-model="editText"
              type="text"
              class="layer-rename-input"
              aria-label="Новое имя объекта"
              @blur="commitRename"
              @keydown.enter.prevent="commitRename"
              @keydown.escape.prevent="cancelRename"
            >
            <button
              v-else
              type="button"
              class="layer-item-button"
              :disabled="objectRowLocked(object)"
              :aria-pressed="selection.includes(object.id)"
              @click="emit('select', object.id, $event.shiftKey, true)"
              @dblclick="beginRename('object', object.id, object.name || 'Объект')"
            >
              {{ object.name || 'Объект' }}
            </button>
            <button
              type="button"
              class="layer-mini-btn"
              :class="{ active: object.visible !== false }"
              :aria-label="`Видимость объекта «${object.name || 'Объект'}»`"
              :aria-pressed="object.visible !== false"
              @click="emit('toggleObject', object.id, 'visible')"
            >
              <svg
                viewBox="0 0 18 18"
                aria-hidden="true"
              >
                <path
                  v-if="object.visible !== false"
                  d="M1.5 9s2.8-4.5 7.5-4.5S16.5 9 16.5 9s-2.8 4.5-7.5 4.5S1.5 9 1.5 9z"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.4"
                />
                <circle
                  v-if="object.visible !== false"
                  cx="9"
                  cy="9"
                  r="2.2"
                  fill="currentColor"
                />
                <path
                  v-else
                  d="M2.5 9c2.2 2.4 4.3 3.2 6.5 3.2s4.3-.8 6.5-3.2"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.4"
                  stroke-linecap="round"
                />
              </svg>
            </button>
            <button
              type="button"
              class="layer-mini-btn"
              :class="{ active: !!object.locked, locked: !!object.locked }"
              :aria-label="`Блокировка объекта «${object.name || 'Объект'}»`"
              :aria-pressed="!!object.locked"
              @click="emit('toggleObject', object.id, 'locked')"
            >
              <svg
                viewBox="0 0 18 18"
                aria-hidden="true"
              >
                <rect
                  x="4"
                  y="8"
                  width="10"
                  height="7"
                  rx="1.5"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.4"
                />
                <path
                  v-if="object.locked"
                  d="M6.2 8V5.8a2.8 2.8 0 0 1 5.6 0V8"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.4"
                />
                <path
                  v-else
                  d="M6.2 8V5.8a2.8 2.8 0 0 1 5.2-1.4"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.4"
                  stroke-linecap="round"
                />
              </svg>
            </button>
          </li>
        </ul>
      </template>
    </section>
  </section>
</template>
