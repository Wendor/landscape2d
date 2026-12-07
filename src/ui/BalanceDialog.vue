<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import type { ProjectDocument } from '../domain/project'
import { territoryBalance } from '../domain/balance'
import { catalog } from '../catalog/catalog'
import { formatMeasurement } from '../domain/units'
const props = defineProps<{ project: ProjectDocument }>()
const emit = defineEmits<{ close: [] }>()
const dialog = ref<HTMLDialogElement>()
onMounted(() => dialog.value?.showModal())
const balance = computed(() => territoryBalance(props.project))
const label = (family: string) => catalog.find(s => s.family === family)?.name ?? 'Фигуры'
</script>

<template>
  <dialog
    ref="dialog"
    class="studio-dialog balance-dialog"
    aria-labelledby="balance-title"
    @cancel.prevent="emit('close')"
  >
    <header class="studio-dialog-header">
      <h2 id="balance-title">
        Баланс территории
      </h2>
      <button
        type="button"
        class="toolbar-button"
        @click="emit('close')"
      >
        Закрыть
      </button>
    </header>
    <div class="studio-dialog-body drawing-actions">
      <p class="balance-project-title">
        {{ project.title }}
      </p>
      <dl class="balance-summary">
        <div><dt>Площадь участка</dt><dd>{{ formatMeasurement(balance.plotAreaM2) }} м²</dd></div>
        <div><dt>Растений</dt><dd>{{ balance.plantCount }} шт.</dd></div>
        <div><dt>Всего объектов</dt><dd>{{ project.shapes.length }}</dd></div>
      </dl>
      <p>Учитываются все объекты, включая скрытые. Перекрытия суммируются; используйте вычитание для чистых площадей.</p>
      <p v-if="!balance.rows.length">
        Добавьте объекты на план, чтобы увидеть площади, длины и количество по категориям.
      </p>
      <template v-else>
        <section aria-label="Баланс по категориям">
          <h3 class="panel-heading">
            По категориям
          </h3>
          <div class="balance-table-wrap">
            <table class="balance-table">
              <thead>
                <tr>
                  <th scope="col">
                    Категория
                  </th><th scope="col">
                    Площадь, м²
                  </th><th scope="col">
                    От участка, %
                  </th><th scope="col">
                    Длина, м
                  </th><th scope="col">
                    Количество, шт.
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="row in balance.rows"
                  :key="row.id"
                >
                  <th scope="row">
                    {{ label(row.family) }}
                  </th><td>{{ formatMeasurement(row.areaM2) }}</td><td>{{ formatMeasurement(row.percent) }}</td><td>{{ formatMeasurement(row.lengthM) }}</td><td>{{ row.count }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
        <details open>
          <summary>По объектам</summary>
          <div class="balance-table-wrap">
            <table class="balance-table">
              <thead>
                <tr>
                  <th scope="col">
                    Объект
                  </th><th scope="col">
                    Площадь, м²
                  </th><th scope="col">
                    От участка, %
                  </th><th scope="col">
                    Длина, м
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="row in balance.objects"
                  :key="row.id"
                >
                  <th scope="row">
                    {{ row.name }}
                  </th><td>{{ formatMeasurement(row.areaM2) }}</td><td>{{ formatMeasurement(row.percent) }}</td><td>{{ formatMeasurement(row.lengthM) }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </details>
      </template>
    </div>
  </dialog>
</template>
