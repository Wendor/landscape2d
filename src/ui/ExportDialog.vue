<script setup lang="ts">
import { createApp, h, onMounted, ref } from 'vue'
import fontUrl from '@expo-google-fonts/noto-sans/400Regular/NotoSans_400Regular.ttf?url'
import type { ProjectDocument } from '../domain/project'
import type { Bounds } from '../geometry/primitives'
import { boundsOf, shapeBounds } from '../geometry/primitives'
import { markBounds, planMarks } from '../print/scene'
import { serializeProject } from '../storage/format'
import PrintMarkView from './PrintMarkView.vue'

const props = defineProps<{ project: ProjectDocument; viewport?: Bounds }>()
const emit = defineEmits<{ close: [] }>()
const dialog = ref<HTMLDialogElement>()
const scope = ref('plot')
const width = ref(2400)
const busy = ref(false)
const error = ref('')
onMounted(() => dialog.value?.showModal())

async function download(format: 'svg' | 'png') {
  error.value = ''
  if (!Number.isSafeInteger(width.value) || width.value < 100 || width.value > 8192) {
    error.value = 'Ширина должна быть целым числом от 100 до 8192 пикселей.'
    return
  }
  busy.value = true
  let app: ReturnType<typeof createApp> | undefined
  let imageUrl: string | undefined
  try {
    await document.fonts.ready
    const canvas = document.createElement('canvas')
    const context = canvas.getContext('2d')!
    const measure = (text: string, size: number) => {
      context.font = `${size}px "Noto Sans", sans-serif`
      return context.measureText(text).width
    }
    const denominator = props.project.printSettings.denominator ?? 200
    const project = { ...props.project, ...(props.project.plotStyle ? { plotStyle: { ...props.project.plotStyle, printFill: true } } : {}) }
    const marks = planMarks(project, denominator, measure, false)
    const plotBounds = shapeBounds(project.plot)
    const anchor = plotBounds.min
    const corners = [{ x: 0, y: 0 }, { x: (plotBounds.max.x - anchor.x) / denominator, y: (anchor.y - plotBounds.max.y) / denominator }]
    let bounds = boundsOf([...corners, ...marks.flatMap(m => { const b = markBounds(m, measure); return [b.min, b.max] })])
    if (scope.value === 'viewport' && props.viewport) {
      bounds = { min: { x: (props.viewport.min.x - anchor.x) / denominator, y: (anchor.y - props.viewport.max.y) / denominator },
        max: { x: (props.viewport.max.x - anchor.x) / denominator, y: (anchor.y - props.viewport.min.y) / denominator } }
    } else {
      bounds = { min: { x: bounds.min.x - 3, y: bounds.min.y - 3 }, max: { x: bounds.max.x + 3, y: bounds.max.y + 3 } }
    }
    const w = Math.max(.01, bounds.max.x - bounds.min.x)
    const hh = Math.max(.01, bounds.max.y - bounds.min.y)
    const height = Math.round(width.value * hh / w)
    if (height < 1 || height > 8192 || width.value * height > 32_000_000) throw new Error('Слишком вытянутый вид или большое изображение. Уменьшите разрешение или измените вид.')
    const response = await fetch(fontUrl)
    if (!response.ok) throw new Error('Не удалось загрузить шрифт.')
    const font = await new Promise<string>((resolve, reject) => {
      response.blob().then(blob => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = reject; reader.readAsDataURL(blob) }).catch(reject)
    })
    const host = document.createElement('div')
    app = createApp({ render: () => h('svg', { xmlns: 'http://www.w3.org/2000/svg', width: width.value, height, viewBox: `${bounds.min.x} ${bounds.min.y} ${w} ${hh}`, 'font-family': 'ExportSans, sans-serif' }, [
      h('defs', [h('style', `@font-face{font-family:ExportSans;src:url("${font}")}`)]),
      h('rect', { x: bounds.min.x, y: bounds.min.y, width: w, height: hh, fill: '#ffffff' }),
      ...marks.map(mark => h(PrintMarkView, { mark })),
    ]) })
    app.mount(host)
    const svg = new XMLSerializer().serializeToString(host.querySelector('svg')!)
    let blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' })
    if (format === 'png') {
      imageUrl = URL.createObjectURL(blob)
      const image = new Image()
      image.src = imageUrl
      await image.decode()
      canvas.width = width.value
      canvas.height = height
      context.drawImage(image, 0, 0)
      blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(b => b ? resolve(b) : reject(new Error('Не удалось создать PNG.')), 'image/png'))
    }
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `${props.project.title.replace(/[\\/:*?"<>|]/gu, '_') || 'План участка'}.${format}`
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Не удалось экспортировать изображение.'
  } finally {
    app?.unmount()
    if (imageUrl) URL.revokeObjectURL(imageUrl)
    busy.value = false
  }
}

function downloadJson() {
  const url = URL.createObjectURL(new Blob([serializeProject(props.project)], { type: 'application/json' }))
  const link = document.createElement('a')
  link.href = url
  link.download = `${props.project.title.replace(/[\\/:*?"<>|]/gu, '_') || 'План участка'}.landplan.json`
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
</script>

<template>
  <dialog
    ref="dialog"
    class="studio-dialog"
    aria-labelledby="export-title"
    @cancel.prevent="emit('close')"
  >
    <header class="studio-dialog-header">
      <h2 id="export-title">
        Экспорт изображения
      </h2><button
        type="button"
        class="toolbar-button"
        :disabled="busy"
        @click="emit('close')"
      >
        Закрыть
      </button>
    </header>
    <div class="studio-dialog-body drawing-actions">
      <label class="field">Область<select v-model="scope"><option value="plot">Весь план</option><option
        value="viewport"
        :disabled="!viewport"
      >Текущий вид</option></select></label>
      <label class="field">Ширина изображения, пикс.<input
        v-model.number="width"
        type="number"
        min="100"
        max="8192"
        step="1"
      ></label>
      <p>Белый фон, видимые объекты и подписи. SVG сохраняет векторную геометрию.</p>
      <p
        v-if="error"
        role="alert"
        class="field-error"
      >
        {{ error }}
      </p>
      <button
        type="button"
        class="toolbar-button"
        :disabled="busy"
        @click="download('svg')"
      >
        Скачать SVG
      </button>
      <button
        type="button"
        class="toolbar-button"
        :disabled="busy"
        @click="download('png')"
      >
        Скачать PNG
      </button>
      <button
        type="button"
        class="toolbar-button"
        :disabled="busy"
        @click="downloadJson"
      >
        Скачать JSON (.landplan.json)
      </button>
    </div>
  </dialog>
</template>
