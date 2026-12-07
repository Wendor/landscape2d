<script setup lang="ts">
import { nextTick, onMounted, onUnmounted, ref, watch } from 'vue'

export type ContextMenuIcon =
  | 'cut'
  | 'copy'
  | 'paste'
  | 'duplicate'
  | 'group'
  | 'ungroup'
  | 'contour'
  | 'rectify'
  | 'raise'
  | 'lower'
  | 'eye'
  | 'eye-off'
  | 'lock'
  | 'unlock'
  | 'delete'
  | 'select-all'
  | 'fit-view'
  | 'rename'
  | 'enter-group'
  | 'select-group'
  | 'union'
  | 'split-shape'
  | 'flip-h'
  | 'flip-v'
  | 'similar'

export type ContextMenuItem =
  | { kind: 'separator'; id: string }
  | {
    kind?: 'action'
    id: string
    label: string
    icon?: ContextMenuIcon
    shortcut?: string
    disabled?: boolean
    danger?: boolean
  }

const props = defineProps<{
  x: number
  y: number
  items: readonly ContextMenuItem[]
}>()

const emit = defineEmits<{
  select: [id: string]
  close: []
}>()

const menuRef = ref<HTMLElement>()
const posX = ref(props.x)
const posY = ref(props.y)

async function adjustPosition() {
  posX.value = props.x
  posY.value = props.y
  await nextTick()
  const el = menuRef.value
  if (!el) return
  const rect = el.getBoundingClientRect()
  const maxX = Math.max(8, window.innerWidth - rect.width - 8)
  const maxY = Math.max(8, window.innerHeight - rect.height - 8)
  posX.value = Math.min(props.x, maxX)
  posY.value = Math.min(props.y, maxY)
}

watch(() => [props.x, props.y, props.items.length], () => { adjustPosition() }, { immediate: true })

function onOutsidePointer(event: PointerEvent) {
  const target = event.target
  if (target instanceof Node && menuRef.value?.contains(target)) return
  emit('close')
}

function onWindowKey(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    event.preventDefault()
    emit('close')
  }
}

function onWindowViewportChange(event: Event) {
  if (event.type === 'scroll' && event.target !== document && event.target !== window) return
  emit('close')
}

onMounted(() => {
  window.addEventListener('pointerdown', onOutsidePointer, true)
  window.addEventListener('keydown', onWindowKey, true)
  window.addEventListener('resize', onWindowViewportChange)
  window.addEventListener('scroll', onWindowViewportChange, true)
})

onUnmounted(() => {
  window.removeEventListener('pointerdown', onOutsidePointer, true)
  window.removeEventListener('keydown', onWindowKey, true)
  window.removeEventListener('resize', onWindowViewportChange)
  window.removeEventListener('scroll', onWindowViewportChange, true)
})
</script>

<template>
  <div
    ref="menuRef"
    class="context-menu"
    role="menu"
    aria-label="Контекстное меню"
    :style="{ left: `${posX}px`, top: `${posY}px` }"
  >
    <template
      v-for="item in items"
      :key="item.id"
    >
      <div
        v-if="item.kind === 'separator'"
        class="context-menu-separator"
        role="separator"
      />
      <button
        v-else
        type="button"
        class="context-menu-item"
        :class="{ danger: item.danger }"
        role="menuitem"
        :disabled="item.disabled"
        @click="emit('select', item.id)"
      >
        <span
          class="context-menu-icon"
          aria-hidden="true"
        >
          <svg
            v-if="item.icon"
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            stroke-width="1.35"
            stroke-linecap="round"
            stroke-linejoin="round"
          >
            <template v-if="item.icon === 'cut'">
              <circle
                cx="4.5"
                cy="12"
                r="2"
              />
              <circle
                cx="11.5"
                cy="12"
                r="2"
              />
              <path d="M5.7 10.4L12 3M10.3 10.4L4 3" />
            </template>
            <template v-else-if="item.icon === 'copy'">
              <rect
                x="5.5"
                y="5"
                width="7.5"
                height="8.5"
                rx="1"
              />
              <path d="M3.5 10.5V3.5a1 1 0 0 1 1-1h5.5" />
            </template>
            <template v-else-if="item.icon === 'paste'">
              <rect
                x="3.5"
                y="3.5"
                width="9"
                height="10.5"
                rx="1"
              />
              <path d="M6 2.5h4v2H6z" />
            </template>
            <template v-else-if="item.icon === 'duplicate'">
              <rect
                x="2.5"
                y="2.5"
                width="7"
                height="7"
                rx="1"
              />
              <rect
                x="6.5"
                y="6.5"
                width="7"
                height="7"
                rx="1"
              />
            </template>
            <template v-else-if="item.icon === 'group'">
              <path d="M2.5 4.8V2.5h2.3M11.2 2.5h2.3v2.3M13.5 11.2v2.3h-2.3M4.8 13.5H2.5v-2.3" />
              <rect
                x="5"
                y="5"
                width="6"
                height="6"
                rx="0.8"
              />
            </template>
            <template v-else-if="item.icon === 'ungroup'">
              <rect
                x="2.5"
                y="2.5"
                width="4.5"
                height="4.5"
                rx="0.6"
              />
              <rect
                x="9"
                y="9"
                width="4.5"
                height="4.5"
                rx="0.6"
              />
              <path d="M9.5 3.5h3v3M6.5 12.5h-3v-3" />
            </template>
            <template v-else-if="item.icon === 'contour'">
              <path d="M3.5 12L5.5 4l7 2-2 6z" />
              <circle
                cx="3.5"
                cy="12"
                r="1.1"
                fill="currentColor"
              />
              <circle
                cx="5.5"
                cy="4"
                r="1.1"
                fill="currentColor"
              />
              <circle
                cx="12.5"
                cy="6"
                r="1.1"
                fill="currentColor"
              />
            </template>
            <template v-else-if="item.icon === 'rectify'">
              <path d="M3.5 12.5v-9h9M3.5 8.5h4v4" />
            </template>
            <template v-else-if="item.icon === 'raise'">
              <path d="M8 13V3.5M4.5 7L8 3.5 11.5 7" />
            </template>
            <template v-else-if="item.icon === 'lower'">
              <path d="M8 3v9.5M4.5 9L8 12.5 11.5 9" />
            </template>
            <template v-else-if="item.icon === 'eye'">
              <path d="M1.5 8s2.5-4 6.5-4 6.5 4 6.5 4-2.5 4-6.5 4-6.5-4-6.5-4z" />
              <circle
                cx="8"
                cy="8"
                r="1.8"
                fill="currentColor"
              />
            </template>
            <template v-else-if="item.icon === 'eye-off'">
              <path d="M2.5 8c2 2.2 3.8 3 5.5 3s3.5-.8 5.5-3M3.5 12.5l9-9" />
            </template>
            <template v-else-if="item.icon === 'lock'">
              <rect
                x="3.5"
                y="7.5"
                width="9"
                height="6"
                rx="1.2"
              />
              <path d="M5.5 7.5V5.5a2.5 2.5 0 0 1 5 0v2" />
            </template>
            <template v-else-if="item.icon === 'unlock'">
              <rect
                x="3.5"
                y="7.5"
                width="9"
                height="6"
                rx="1.2"
              />
              <path d="M5.5 7.5V5.5a2.5 2.5 0 0 1 4.6-1.3" />
            </template>
            <template v-else-if="item.icon === 'delete'">
              <path d="M3 4.5h10M6 4.5V3h4v1.5M4.5 4.5l.7 8.5h5.6l.7-8.5" />
            </template>
            <template v-else-if="item.icon === 'select-all'">
              <path d="M2.5 5V2.5H5M11 2.5h2.5V5M13.5 11v2.5H11M5 13.5H2.5V11" />
              <rect
                x="5"
                y="5"
                width="6"
                height="6"
              />
            </template>
            <template v-else-if="item.icon === 'fit-view'">
              <path d="M2.5 6V2.5H6M10 2.5h3.5V6M13.5 10v3.5H10M6 13.5H2.5V10" />
            </template>
            <template v-else-if="item.icon === 'rename'">
              <path d="M10.5 3l2.5 2.5L6 12.5H3.5V10z" />
            </template>
            <template v-else-if="item.icon === 'enter-group'">
              <path d="M7 3h5.5v10H7M2.5 8h7M7 5.5L9.5 8 7 10.5" />
            </template>
            <template v-else-if="item.icon === 'select-group'">
              <rect
                x="3"
                y="3"
                width="10"
                height="10"
                rx="1"
                stroke-dasharray="2.5 2"
              />
              <rect
                x="5.5"
                y="5.5"
                width="5"
                height="5"
              />
            </template>
            <template v-else-if="item.icon === 'union'">
              <path d="M2.5 3.5h7v3h4v7h-7v-3h-4z" />
            </template>
            <template v-else-if="item.icon === 'split-shape'">
              <rect
                x="2.5"
                y="4"
                width="6.5"
                height="8"
              />
              <rect
                x="7"
                y="4"
                width="6.5"
                height="8"
                stroke-dasharray="2 1.5"
              />
            </template>
            <template v-else-if="item.icon === 'flip-h'">
              <path d="M8 2.5v11M5.5 5.5L2.5 8l3 2.5zM10.5 5.5L13.5 8l-3 2.5z" />
            </template>
            <template v-else-if="item.icon === 'flip-v'">
              <path d="M2.5 8h11M5.5 5.5L8 2.5l2.5 3zM5.5 10.5L8 13.5l2.5-3z" />
            </template>
            <template v-else-if="item.icon === 'similar'">
              <circle
                cx="5"
                cy="5"
                r="2"
              />
              <circle
                cx="11"
                cy="11"
                r="2"
              />
              <path d="M9.5 4.5h3v3M3.5 9.5v3h3" />
            </template>
          </svg>
        </span>
        <span class="context-menu-label">{{ item.label }}</span>
        <kbd
          v-if="item.shortcut"
          class="context-menu-shortcut"
        >{{ item.shortcut }}</kbd>
      </button>
    </template>
  </div>
</template>
