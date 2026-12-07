<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { formatShortcut, shortcutGroups } from '../editor/shortcuts'

const emit = defineEmits<{ close: [] }>()
const dialog = ref<HTMLDialogElement>()

onMounted(() => {
  dialog.value?.showModal()
})
</script>

<template>
  <dialog
    ref="dialog"
    class="studio-dialog shortcuts-dialog"
    aria-labelledby="shortcuts-title"
    @cancel.prevent="emit('close')"
  >
    <header class="studio-dialog-header">
      <h2 id="shortcuts-title">
        Горячие клавиши
      </h2>
      <button
        type="button"
        class="toolbar-button"
        @click="emit('close')"
      >
        Закрыть
      </button>
    </header>
    <div class="studio-dialog-body">
      <div class="shortcuts-grid">
        <section
          v-for="group in shortcutGroups"
          :key="group.title"
          class="shortcut-group"
        >
          <h3>{{ group.title }}</h3>
          <ul>
            <li
              v-for="item in group.items"
              :key="item.keys"
              class="shortcut-row"
            >
              <span>{{ item.description }}</span>
              <kbd>{{ formatShortcut(item.keys) }}</kbd>
            </li>
          </ul>
        </section>
      </div>
      <p class="shortcuts-note">
        Горячие клавиши работают в любой раскладке клавиатуры.
      </p>
    </div>
  </dialog>
</template>
