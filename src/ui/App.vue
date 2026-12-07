<script setup lang="ts">
import { computed, defineAsyncComponent, nextTick, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue'
import type { SceneObject } from '../domain/scene'
import { createObject, visibleObjects } from '../domain/scene'
import { bendEdge, insertVertex, rectifyObject, removeVertex, roundCorner } from '../geometry/contourEditing'
import { useTopology } from '../editor/useTopology'
import { useSelection } from '../editor/useSelection'
import { cloneObject } from '../editor/selection'
import { catalog, placeSample, saveSample } from '../catalog/catalog'
import { createProject, darkPlotStyle, defaultPlotStyle, defaultSetbackSettings, resizePlot, setPlot } from '../domain/project'
import type { Annotation } from '../domain/annotations'
import { notesLayerVisible } from '../domain/annotations'
import { useAnnotations } from '../editor/useAnnotations'
import type { PlotStyle, ProjectDocument, SetbackSettings } from '../domain/project'
import type { InsolationMode } from '../domain/insolation'
import { evaluateSetbacks } from '../geometry/setbacks'
import type { DrawingTool, Line, Point, Polygon, Rectangle } from '../domain/shapes'
import type { Bounds } from '../geometry/primitives'
import {
  buildPolygon, distance, editLineVertex, editVertex, geometryToleranceMm, makeShape, polygonIssue, shapeBounds, shapeMetrics, shapeVertices,
} from '../geometry/primitives'
import { denominators } from '../print/layout'
import { renderProjectThumbnail } from '../render/thumbnail'
import type { PrintSettings } from '../domain/printSettings'
import { formatMeasurement, formatMetres, parseLength } from '../domain/units'
import { booleanShapes, canUnionShapes, unionShapes, splitShapeByShape } from '../geometry/booleanOps'
import { offsetPlot, offsetShape } from '../geometry/offset'
import { pruneEmptyGroups } from '../editor/selection'
import { commit, redo, startHistory, undo } from '../editor/history'
import type { ProjectHistory } from '../editor/history'
import { Autosave } from '../storage/autosave'
import type { SaveStatus } from '../storage/autosave'
import { packProjectArchive, unpackProjectArchive } from '../storage/archive'
import { ProjectStore } from '../storage/indexedDb'
import type { SavedProject } from '../storage/indexedDb'
import type { SharedSeamEntry } from '../geometry/topology'
import { formatShortcut } from '../editor/shortcuts'
import { parseDirectInput } from '../editor/directInput'
import type { UserGuide } from '../editor/snapping'
import { setupPwaUpdate } from '../pwa'
import PlotSizeForm from './PlotSizeForm.vue'
import PlotCanvas from './PlotCanvas.vue'
import ViewPresets from './ViewPresets.vue'
import ExportDialog from './ExportDialog.vue'
import CoordinateForm from './CoordinateForm.vue'
import ObjectInspector from './ObjectInspector.vue'
import BackdropPanel from './BackdropPanel.vue'
import BalanceDialog from './BalanceDialog.vue'
import type { RasterBackdrop } from '../domain/backdrop'
import ObjectSizing from './ObjectSizing.vue'
import LayerPanel from './LayerPanel.vue'
import ContourPanel from './ContourPanel.vue'
import ContourDetails from './ContourDetails.vue'
import AnnotationEditor from './AnnotationEditor.vue'
import ToolsRail from './ToolsRail.vue'
import type { ActiveToolKind } from './ToolsRail.vue'
import ProjectsDialog from './ProjectsDialog.vue'
import ShortcutsDialog from './ShortcutsDialog.vue'
import PlotStylePanel from './PlotStylePanel.vue'
import ContextMenu from './ContextMenu.vue'
import type { ContextMenuItem } from './ContextMenu.vue'

const themeKey = 'landplan-theme'
const dockWidthKey = 'landplan-dock-width'
const layersHeightKey = 'landplan-layers-height'

function readNumberPref(key: string, fallback: number, min: number, max: number) {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null
    const num = raw ? Number(raw) : NaN
    return Number.isFinite(num) ? Math.min(max, Math.max(min, num)) : fallback
  } catch {
    return fallback
  }
}

const savedTheme = typeof localStorage !== 'undefined' ? localStorage.getItem(themeKey) : null
const theme = ref<'dark' | 'light'>(savedTheme === 'light' ? 'light' : 'dark')
const dockWidth = ref(readNumberPref(dockWidthKey, 290, 220, 520))
const layersHeight = ref(readNumberPref(layersHeightKey, 230, 120, 520))

watch(theme, (next) => {
  const root = document.documentElement
  root.dataset.theme = next
  const windowColor = getComputedStyle(root).getPropertyValue('--panel-header').trim()
  if (windowColor) {
    document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')?.setAttribute('content', windowColor)
  }
  try {
    localStorage.setItem(themeKey, next)
  } catch {
    void 0
  }
}, { immediate: true })

watch(dockWidth, (next) => {
  try {
    localStorage.setItem(dockWidthKey, String(Math.round(next)))
  } catch {
    void 0
  }
})

watch(layersHeight, (next) => {
  try {
    localStorage.setItem(layersHeightKey, String(Math.round(next)))
  } catch {
    void 0
  }
})

const initialSize = { widthMm: 20_000, lengthMm: 30_000 }
const draftSize = ref(initialSize)
const history = shallowRef<ProjectHistory>()
const project = computed(() => history.value?.present)
const showExport = ref(false)
const printing = ref(false)
const printDraft = shallowRef<PrintSettings>()
const PrintPanel = defineAsyncComponent(() => import('./PrintPanel.vue'))
const plot = computed(() => project.value?.plot ?? {
  id: 'preview', kind: 'rectangle' as const, origin: { x: 0, y: 0 }, angle: 0, ...draftSize.value,
})
const metrics = computed(() => shapeMetrics(plot.value))

const tool = ref<DrawingTool | 'boundary'>()
const lastDrawShape = ref<DrawingTool>('rectangle')
const flyout = ref<'draw' | 'catalog' | null>(null)
const draft = shallowRef<Point[]>([])
const scene = useSelection(() => project.value, applyDocument)
const { selected, selectedIds, selectableIds, activeGroupId } = scene
const clipboard = shallowRef<SceneObject[]>([])
const plotSelected = ref(false)
const layerPanelRef = ref<InstanceType<typeof LayerPanel>>()
const contextMenu = shallowRef<{ x: number; y: number; target: 'shape' | 'group' | 'canvas'; id?: string }>()

const grid = ref(true)
const snapping = ref(true)
const snapStep = ref(500)
const angleLock = ref(false)
const lengthSnap = ref(false)
const showTransformControls = ref(true)
const showEdgeLengths = ref(true)
const userGuides = shallowRef<UserGuide[]>([])
const panMode = ref(false)
const measureMode = ref(false)
const measurePoints = shallowRef<Point[]>([])
const cursorWorld = ref<Point>()
const eyedropperActive = ref(false)
const insolationMode = ref<InsolationMode>('off')
const setbackSettings = computed<SetbackSettings>(() => project.value?.setbacks ?? defaultSetbackSettings)
const setbackEvaluation = computed(() => project.value
  ? evaluateSetbacks(project.value)
  : { enabled: false, zones: [], violations: [] })
const quickInput = ref('')
const canvasRef = ref<InstanceType<typeof PlotCanvas>>()
const editingTitle = ref(false)
const titleInput = ref<HTMLInputElement>()
const titleDraft = ref('')
const savedProjects = shallowRef<SavedProject[]>([])
const recentProjects = computed(() => savedProjects.value.slice(0, 4))
const recentDateFormat = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'short', timeStyle: 'short' })
const thumbnailCache = new Map<string, string>()

function projectThumbnail(item: SavedProject) {
  if (item.thumbnail) return item.thumbnail
  const key = `${item.document.id}:${item.revision}`
  const cached = thumbnailCache.get(key)
  if (cached) return cached
  const generated = renderProjectThumbnail(item.document)
  if (thumbnailCache.size >= 32) thumbnailCache.clear()
  thumbnailCache.set(key, generated)
  return generated
}

const showProjects = ref(false)
const showBalance = ref(false)
const showShortcuts = ref(false)
const updateReady = ref(false)
let stopPwaUpdate: (() => void) | undefined
const toast = ref('')
let toastTimer: ReturnType<typeof setTimeout> | undefined

function showToast(message: string) {
  toast.value = message
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => { toast.value = '' }, 2200)
}

watch(() => project.value?.title, (next) => {
  titleDraft.value = next ?? ''
}, { immediate: true })

const notes = useAnnotations(() => project.value, applyDocument)
const { mode: annotationMode, existing: activeNote, points: notePoints, nextPoint: nextNotePoint,
  leader: noteLeader, visible: visibleNotes, writable: notesWritable } = notes
const topology = useTopology(() => project.value, () => selected.value, applyDocument)
const {
  mode: topologyMode, splitKind, cut, activeSeam, appearance, seams, canvasSeams, selectionSeams,
  pairObjects, activePairDifferentStyle, preview: topologyPreview, error: topologyError,
} = topology
const plotOffsetDistance = ref('3')

const visibleShapes = computed(() => project.value ? visibleObjects(project.value) : [])
const siteLayer = computed(() => project.value?.layers.find(({ id }) => id === 'site'))
const surfaceLayer = computed(() => project.value?.layers.find(({ id }) => id === 'surfaces'))
const siteEditable = computed(() => !project.value || (!!siteLayer.value?.visible && !siteLayer.value.locked))
const drawingAvailable = computed(() => !!surfaceLayer.value?.visible && !surfaceLayer.value.locked)
const topologyAvailable = computed(() => !!project.value?.layers.some((layer) => layer.visible && !layer.locked && layer.id !== 'notes' && layer.id !== 'site'))

const pendingSample = shallowRef<SceneObject>()
const lastSample = shallowRef<SceneObject>()
const placementError = ref('')
const editingPlot = ref(false)
const selectedVertex = ref<string>()
const draftSelection = ref<number>()
const liveLabelPreview = ref<
  | { kind: 'note'; id: string; position: Point; angle: number }
  | { kind: 'object'; id: string; offset: Point; angle: number }
>()
const drawingError = ref('')
const rejectedEdit = shallowRef<Point[]>()
const draftPoints = computed(() => rejectedEdit.value ?? draft.value)
const draftIssue = computed(() => {
  if (draftPoints.value.length < 3) return
  return polygonIssue(draftPoints.value)
})
const geometryPreview = shallowRef<Polygon | Line>()
const geometrySource = computed(() => editingPlot.value ? plot.value
  : topologyMode.value === 'inspect' && selected.value.length === 1 ? selected.value[0] : undefined)
const activeContour = computed<Polygon | Line | undefined>(() => {
  const shape = geometrySource.value
  if (shape?.kind === 'rectangle') return { id: shape.id, kind: 'polygon', vertices: shapeVertices(shape) }
  return shape?.kind === 'polygon' || shape?.kind === 'line' ? shape : undefined
})
const editVertices = computed(() => activeContour.value?.vertices ?? [])
const contourPreviews = computed(() => {
  if (geometryPreview.value && activeContour.value) return [createObject(geometryPreview.value)]
  return topologyPreview.value
})
const showSizeForm = computed(() => !tool.value && !editingPlot.value && !selected.value.length
  && !pendingSample.value && !annotationMode.value && siteEditable.value
  && plot.value.kind === 'rectangle')
const isClosingTool = computed(() => tool.value === 'polygon' || tool.value === 'boundary')
const drawingHelp = computed(() => {
  if (tool.value === 'path') return 'Укажите точки оси дорожки на холсте или введите координаты.'
  if (tool.value === 'arc') {
    if (draft.value.length === 0) return 'Укажите начало дуги на холсте.'
    if (draft.value.length === 1) return 'Укажите конец дуги (Shift — 45°).'
    return 'Укажите точку прогиба дуги.'
  }
  if (tool.value === 'circle') return draft.value.length ? 'Укажите точку на окружности.' : 'Потяните или укажите центр круга.'
  if (tool.value === 'ellipse') return draft.value.length ? 'Укажите противоположный угол овала.' : 'Потяните или укажите первый угол овала (Shift — круг).'
  if (tool.value === 'rectangle') return draft.value.length ? 'Укажите противоположный угол.' : 'Потяните или укажите первый угол (Shift — квадрат).'
  if (tool.value === 'line') return draft.value.length ? 'Укажите конец отрезка.' : 'Потяните или укажите начало отрезка (Shift — 45°).'
  return 'Укажите вершины на поле или введите координаты.'
})

const activeRailTool = computed<ActiveToolKind>(() => {
  if (panMode.value) return 'pan'
  if (measureMode.value) return 'measure'
  if (annotationMode.value === 'dimension') return 'dimension'
  if (annotationMode.value === 'text') return 'text'
  if (tool.value) return 'draw'
  if (topologyMode.value === 'split') return 'split'
  if (topologyMode.value === 'merge' || topologyMode.value === 'merge-canvas') return 'merge'
  if (editingPlot.value || topologyMode.value === 'inspect') return 'contour'
  if (flyout.value === 'catalog' || pendingSample.value) return 'catalog'
  return 'select'
})

const contourAvailable = computed(() => {
  if (selected.value.length === 1 && !selected.value[0].plant) return true
  if (selected.value.length === 2 && selected.value.every(({ kind, plant }) => kind !== 'line' && !plant)) return true
  return siteEditable.value
})

const displayedSeams = computed(() => {
  if (topologyMode.value === 'merge-canvas') return canvasSeams.value
  if (!tool.value && !topologyMode.value && !editingPlot.value) return selectionSeams.value
  return []
})

const activeSeamEntry = computed<SharedSeamEntry | undefined>(() => {
  const [first, second] = pairObjects.value
  if (!first || !second || activeSeam.value === undefined) return undefined
  const boundary = seams.value[activeSeam.value]
  return boundary ? { firstId: first.id, secondId: second.id, boundary } : undefined
})

const pairNames = computed<readonly [string, string] | undefined>(() => {
  const [first, second] = pairObjects.value
  return first && second ? [first.name || 'Первый', second.name || 'Второй'] : undefined
})

const workspaceStyle = computed(() => project.value ? { '--dock-width': `${dockWidth.value}px` } : undefined)

const fileInput = ref<HTMLInputElement>()
const openError = ref('')
const fileDropActive = ref(false)
let fileDragDepth = 0
const saveStatus = ref<SaveStatus>('saving')
const saveLabels: Record<SaveStatus, string> = {
  saving: 'Сохраняется',
  saved: 'Сохранено',
  error: 'Ошибка — скачать копию',
  conflict: 'Проект открыт в другой вкладке или изменился после загрузки.',
}
const store = new ProjectStore()
const autosave = new Autosave(store, (status) => { saveStatus.value = status }, renderProjectThumbnail)
let openAttempt = 0
let resizeMode: { kind: 'dock' | 'layers'; startCoord: number; startSize: number } | undefined

function closeFlyoutOnOutsidePointer(event: PointerEvent) {
  if (!flyout.value) return
  const target = event.target
  if (target instanceof Element && target.closest('.tools-rail')) return
  flyout.value = null
}

function onPanelResizeMove(event: PointerEvent) {
  if (!resizeMode) return
  if (resizeMode.kind === 'dock') {
    const delta = resizeMode.startCoord - event.clientX
    dockWidth.value = Math.min(520, Math.max(220, resizeMode.startSize + delta))
  } else {
    const delta = resizeMode.startCoord - event.clientY
    layersHeight.value = Math.min(520, Math.max(120, resizeMode.startSize + delta))
  }
}

function stopPanelResize() {
  resizeMode = undefined
}

function startDockResize(event: PointerEvent) {
  event.preventDefault()
  resizeMode = { kind: 'dock', startCoord: event.clientX, startSize: dockWidth.value }
}

function startLayersResize(event: PointerEvent) {
  event.preventDefault()
  resizeMode = { kind: 'layers', startCoord: event.clientY, startSize: layersHeight.value }
}

async function refreshProjects() {
  try {
    savedProjects.value = await store.list()
  } catch {
    if (!project.value) openError.value = 'Не удалось прочитать последний локальный проект.'
  }
}

function isExternalFileDrag(event: DragEvent): boolean {
  const types = event.dataTransfer?.types ? Array.from(event.dataTransfer.types) : []
  return types.includes('Files') && !types.includes('application/x-landplan-sample')
}

function resetFileDrop() {
  fileDragDepth = 0
  fileDropActive.value = false
}

function onWindowDragEnter(event: DragEvent) {
  if (!isExternalFileDrag(event)) return
  event.preventDefault()
  fileDragDepth += 1
  fileDropActive.value = true
}

function onWindowDragOver(event: DragEvent) {
  if (!isExternalFileDrag(event)) return
  event.preventDefault()
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy'
  fileDropActive.value = true
}

function onWindowDragLeave() {
  if (!fileDropActive.value) return
  fileDragDepth = Math.max(0, fileDragDepth - 1)
  if (fileDragDepth === 0) fileDropActive.value = false
}

function onWindowDrop(event: DragEvent) {
  if (!isExternalFileDrag(event)) {
    resetFileDrop()
    return
  }
  event.preventDefault()
  resetFileDrop()
  const file = event.dataTransfer?.files?.[0]
  if (file) void openProjectFile(file)
}

onMounted(async () => {
  document.addEventListener('visibilitychange', flushWhenHidden)
  window.addEventListener('keydown', onKeyDown)
  window.addEventListener('pointerdown', closeFlyoutOnOutsidePointer)
  window.addEventListener('pointermove', onPanelResizeMove)
  window.addEventListener('pointerup', stopPanelResize)
  window.addEventListener('pointercancel', stopPanelResize)
  window.addEventListener('dragenter', onWindowDragEnter)
  window.addEventListener('dragover', onWindowDragOver)
  window.addEventListener('dragleave', onWindowDragLeave)
  window.addEventListener('drop', onWindowDrop)
  window.addEventListener('blur', resetFileDrop)
  stopPwaUpdate = setupPwaUpdate(() => { updateReady.value = true })
  await refreshProjects()
})

onUnmounted(() => {
  document.removeEventListener('visibilitychange', flushWhenHidden)
  window.removeEventListener('keydown', onKeyDown)
  window.removeEventListener('pointerdown', closeFlyoutOnOutsidePointer)
  window.removeEventListener('pointermove', onPanelResizeMove)
  window.removeEventListener('pointerup', stopPanelResize)
  window.removeEventListener('pointercancel', stopPanelResize)
  window.removeEventListener('dragenter', onWindowDragEnter)
  window.removeEventListener('dragover', onWindowDragOver)
  window.removeEventListener('dragleave', onWindowDragLeave)
  window.removeEventListener('drop', onWindowDrop)
  window.removeEventListener('blur', resetFileDrop)
  stopPwaUpdate?.()
  clearTimeout(toastTimer)
  autosave.close()
})

async function reloadForUpdate() {
  await autosave.close()
  window.location.reload()
}

function flushWhenHidden() {
  if (document.visibilityState === 'hidden') autosave.flush()
}

function activate(document: ProjectDocument, revision?: number | null, restored = false) {
  openAttempt += 1
  openError.value = ''
  editingTitle.value = false
  stopDrawing()
  scene.clear()
  plotSelected.value = false
  lastSample.value = undefined
  userGuides.value = []
  history.value = startHistory(document)
  autosave.open(document, revision, restored)
}

function changeHistory(next: ProjectHistory) {
  if (next === history.value) return
  history.value = next
  autosave.schedule(next.present)
}

function applyDocument(next: ProjectDocument) {
  const current = history.value
  if (current) changeHistory(commit(current, next))
}

function applySize(widthMm: number, lengthMm: number) {
  const current = history.value
  if (!current) {
    activate(createProject(widthMm, lengthMm), null)
    return
  }
  if (!siteEditable.value) return
  const boundary = current.present.plot
  if (boundary.kind === 'rectangle' && widthMm === boundary.widthMm && lengthMm === boundary.lengthMm) return
  const result = resizePlot(current.present, widthMm, lengthMm)
  if (result.ok) changeHistory(commit(current, result.value))
}

function applyResizedPlot(next: Rectangle) {
  const current = project.value
  if (!current || !siteEditable.value) return
  applyDocument(setPlot(current, next))
}

function applyResizedShapes(updated: SceneObject[]) {
  const current = project.value
  if (!current || !updated.length) return
  const map = new Map(updated.map((item) => [item.id, item]))
  applyDocument({
    ...current,
    shapes: current.shapes.map((shape) => map.get(shape.id) ?? shape),
  })
}

function stopDrawing() {
  tool.value = undefined
  pendingSample.value = undefined
  flyout.value = null
  notes.stop()
  placementError.value = ''
  topology.setMode()
  draft.value = []
  editingPlot.value = false
  selectedVertex.value = undefined
  draftSelection.value = undefined
  drawingError.value = ''
  rejectedEdit.value = undefined
  geometryPreview.value = undefined
  panMode.value = false
  measureMode.value = false
  measurePoints.value = []
  eyedropperActive.value = false
  quickInput.value = ''
}

const effectivePlotStyle = computed<PlotStyle>(() =>
  project.value?.plotStyle ?? (theme.value === 'dark' ? darkPlotStyle : defaultPlotStyle),
)

const canvasScaleDenominator = computed(() => {
  const fixed = project.value?.printSettings.denominator
  if (fixed) return fixed
  const { min, max } = shapeBounds(plot.value)
  const need = Math.max((max.x - min.x) / 190, (max.y - min.y) / 240, 50)
  return denominators.find((item) => item >= need) ?? Math.ceil(need / 100) * 100
})

const activeGroup = computed(() =>
  activeGroupId.value ? project.value?.groups.find(({ id }) => id === activeGroupId.value) : undefined,
)

const activeModeBanner = computed(() => {
  if (editingPlot.value) return { label: 'Правка контура участка', exitLabel: 'Выйти из правки' }
  if (topologyMode.value === 'inspect') return { label: 'Правка контура фигуры', exitLabel: 'Выйти из правки' }
  if (topologyMode.value === 'split') return { label: 'Нож — разрез фигуры', exitLabel: 'Выйти' }
  if (topologyMode.value === 'merge' || topologyMode.value === 'merge-canvas') {
    return { label: 'Объединение фигур', exitLabel: 'Выйти' }
  }
  if (tool.value === 'boundary') return { label: 'Граница участка', exitLabel: 'Выйти' }
  if (tool.value) return { label: 'Рисование', exitLabel: 'Выйти' }
  if (pendingSample.value) return { label: `Размещение: ${pendingSample.value.name}`, exitLabel: 'Выйти' }
  if (annotationMode.value === 'dimension') return { label: 'Размерная линия', exitLabel: 'Выйти' }
  if (annotationMode.value === 'text') return { label: 'Подпись / выноска', exitLabel: 'Выйти' }
  if (eyedropperActive.value) return { label: 'Пипетка стиля', exitLabel: 'Выйти' }
  if (measureMode.value) return { label: 'Рулетка', exitLabel: 'Выйти' }
  if (panMode.value) return { label: 'Рука', exitLabel: 'Выйти' }
  if (activeGroup.value) return { label: `Группа: ${activeGroup.value.name}`, exitLabel: 'Выйти из группы' }
  return undefined
})

function exitActiveMode() {
  if (editingPlot.value || topologyMode.value || tool.value || pendingSample.value
    || annotationMode.value || eyedropperActive.value || panMode.value || measureMode.value) {
    stopDrawing()
    return
  }
  if (activeGroupId.value) scene.exitGroup()
}

const measureSummary = computed(() => {
  const pts = measurePoints.value
  if (pts.length < 2) return undefined
  let total = 0
  for (let i = 1; i < pts.length; i += 1) total += distance(pts[i - 1], pts[i])
  const last = distance(pts[pts.length - 2], pts[pts.length - 1])
  return { total, last, count: pts.length - 1 }
})

function toggleMeasure() {
  if (measureMode.value) {
    stopDrawing()
    return
  }
  stopDrawing()
  scene.clear()
  plotSelected.value = false
  measureMode.value = true
}

function groupSelectionCommand() {
  const created = scene.groupSelection()
  if (created) showToast(`Создана группа: ${created.name}`)
}

function ungroupSelectionCommand(groupId?: string) {
  if (scene.ungroupSelection(groupId)) showToast('Группа расформирована')
}

function selectObjectCommand(id?: string, add = false, direct = false) {
  stopDrawing()
  plotSelected.value = false
  scene.select(id, add, direct)
}

function selectGroupCommand(groupId: string, add = false) {
  stopDrawing()
  plotSelected.value = false
  scene.selectGroup(groupId, add)
}

function enterGroupCommand(groupId: string) {
  stopDrawing()
  plotSelected.value = false
  scene.enterGroup(groupId)
}

function selectFrameCommand(bounds: Bounds, add: boolean) {
  stopDrawing()
  plotSelected.value = false
  scene.selectFrame(bounds, add)
}

function selectPlotCommand(selectedFlag: boolean) {
  if (selectedFlag) {
    stopDrawing()
    scene.clear()
    plotSelected.value = true
  } else {
    plotSelected.value = false
  }
}

function selectPlotFromLayers() {
  if (!siteEditable.value) return
  selectPlotCommand(true)
}

function openContextMenu(payload: { x: number; y: number; target: 'shape' | 'group' | 'canvas'; id?: string }) {
  flyout.value = null
  if (payload.target === 'shape' && payload.id) {
    notes.stop()
    editingPlot.value = false
    plotSelected.value = false
    if (!selectedIds.value.includes(payload.id)) {
      scene.select(payload.id, false, false)
    }
  }
  contextMenu.value = { x: payload.x, y: payload.y, target: payload.target, id: payload.id }
}

const contextMenuItems = computed<ContextMenuItem[]>(() => {
  const menu = contextMenu.value
  if (!menu || !project.value) return []
  if (menu.target === 'group' && menu.id) {
    const group = project.value.groups.find(({ id }) => id === menu.id)
    if (!group) return []
    return [
      { id: 'select-group', label: 'Выделить группу', icon: 'select-group', disabled: !group.visible || group.locked },
      { id: 'enter-group', label: 'Войти в группу', icon: 'enter-group', disabled: !group.visible || group.locked },
      { id: 'rename-group', label: 'Переименовать', icon: 'rename' },
      { id: 'toggle-group-visible', label: group.visible ? 'Скрыть группу' : 'Показать группу', icon: group.visible ? 'eye-off' : 'eye' },
      { id: 'toggle-group-locked', label: group.locked ? 'Разблокировать группу' : 'Заблокировать группу', icon: group.locked ? 'unlock' : 'lock' },
      { kind: 'separator', id: 'sep-group' },
      { id: 'ungroup-by-id', label: 'Разгруппировать', icon: 'ungroup' },
    ]
  }
  if (menu.target === 'shape') {
    const hasGrouped = selected.value.some((item) => !!item.groupId)
    const canContour = (selected.value.length === 1 && !selected.value[0].plant)
      || (selected.value.length === 2 && selected.value.every(({ kind, plant }) => kind !== 'line' && !plant))
    const canRectify = selected.value.some(({ kind }) => kind !== 'circle')
    const canSplitByShape = selected.value.length === 2 && selected.value.every(({ kind, plant }) => kind !== 'line' && !plant)
    return [
      { id: 'cut', label: 'Вырезать', icon: 'cut', shortcut: formatShortcut('Ctrl+X'), disabled: !selected.value.length },
      { id: 'copy', label: 'Копировать', icon: 'copy', shortcut: formatShortcut('Ctrl+C'), disabled: !selected.value.length },
      { id: 'paste', label: 'Вставить', icon: 'paste', shortcut: formatShortcut('Ctrl+V'), disabled: !clipboard.value.length },
      { id: 'duplicate', label: 'Дублировать', icon: 'duplicate', shortcut: formatShortcut('Ctrl+D'), disabled: !selected.value.length },
      { kind: 'separator', id: 'sep-shape-1' },
      { id: 'group', label: 'Сгруппировать', icon: 'group', shortcut: formatShortcut('Ctrl+G'), disabled: !selected.value.length },
      { id: 'ungroup', label: 'Разгруппировать', icon: 'ungroup', shortcut: formatShortcut('Ctrl+Shift+G'), disabled: !hasGrouped },
      { id: 'contour', label: 'Изменить контур', icon: 'contour', shortcut: 'A', disabled: !canContour },
      { id: 'rectify', label: 'Выровнять углы (90°/45°)', icon: 'rectify', disabled: !canRectify },
      { id: 'flip-h', label: 'Отразить по горизонтали', icon: 'flip-h', disabled: !selected.value.length },
      { id: 'flip-v', label: 'Отразить по вертикали', icon: 'flip-v', disabled: !selected.value.length },
      { id: 'select-similar', label: 'Выбрать похожие', icon: 'similar', disabled: !selected.value.length },
      ...(canUnionShapes(selected.value) ? [{ id: 'union', label: 'Объединить контуры', icon: 'union' as const }] : []),
      ...(canSplitByShape ? [{ id: 'split-by-shape', label: 'Разделить по контуру', icon: 'split-shape' as const }] : []),
      { kind: 'separator', id: 'sep-shape-2' },
      { id: 'raise', label: 'Выше', icon: 'raise', shortcut: ']', disabled: selected.value.length !== 1 },
      { id: 'lower', label: 'Ниже', icon: 'lower', shortcut: '[', disabled: selected.value.length !== 1 },
      { id: 'hide', label: 'Скрыть', icon: 'eye-off', disabled: !selected.value.length },
      { id: 'lock', label: 'Заблокировать', icon: 'lock', disabled: !selected.value.length },
      { kind: 'separator', id: 'sep-shape-3' },
      { id: 'delete', label: 'Удалить', icon: 'delete', shortcut: 'Del', disabled: !selected.value.length, danger: true },
    ]
  }
  return [
    { id: 'paste', label: 'Вставить', icon: 'paste', shortcut: formatShortcut('Ctrl+V'), disabled: !clipboard.value.length },
    { id: 'select-all', label: 'Выделить все', icon: 'select-all', shortcut: formatShortcut('Ctrl+A') },
    { id: 'fit-view', label: 'Показать весь участок', icon: 'fit-view', shortcut: formatShortcut('Ctrl+0') },
    { id: 'edit-plot', label: 'Править контур участка', icon: 'contour', disabled: !siteEditable.value },
    ...(userGuides.value.length ? [{ id: 'clear-guides', label: 'Очистить направляющие', icon: 'delete' as const }] : []),
  ]
})

function runContextAction(actionId: string) {
  const menu = contextMenu.value
  contextMenu.value = undefined
  if (!menu) return
  if (actionId === 'cut') cutToClipboard()
  else if (actionId === 'copy') copyToClipboard()
  else if (actionId === 'paste') pasteFromClipboard()
  else if (actionId === 'duplicate') { scene.copy(); showToast('Объекты продублированы') }
  else if (actionId === 'group') groupSelectionCommand()
  else if (actionId === 'ungroup') ungroupSelectionCommand()
  else if (actionId === 'contour') editContourContextual()
  else if (actionId === 'rectify') rectifySelection()
  else if (actionId === 'flip-h') scene.flip('horizontal')
  else if (actionId === 'flip-v') scene.flip('vertical')
  else if (actionId === 'select-similar') selectSimilarCommand()
  else if (actionId === 'union') unionSelection()
  else if (actionId === 'split-by-shape') splitByShapeSelection()
  else if (actionId === 'raise') scene.reorder(1)
  else if (actionId === 'lower') scene.reorder(-1)
  else if (actionId === 'hide') {
    for (const id of selectedIds.value) scene.toggleObject(id, 'visible')
    showToast('Скрыто')
  } else if (actionId === 'lock') {
    for (const id of selectedIds.value) scene.toggleObject(id, 'locked')
    showToast('Заблокировано')
  } else if (actionId === 'delete') scene.remove()
  else if (actionId === 'select-all') {
    stopDrawing()
    plotSelected.value = false
    scene.selectAll()
  } else if (actionId === 'fit-view') canvasRef.value?.fitView()
  else if (actionId === 'edit-plot') editPlot()
  else if (actionId === 'clear-guides') {
    userGuides.value = []
    showToast('Направляющие очищены')
  } else if (menu.id) {
    if (actionId === 'select-group') selectGroupCommand(menu.id, false)
    else if (actionId === 'enter-group') enterGroupCommand(menu.id)
    else if (actionId === 'rename-group') layerPanelRef.value?.startRenameGroup(menu.id)
    else if (actionId === 'toggle-group-visible') scene.toggleGroup(menu.id, 'visible')
    else if (actionId === 'toggle-group-locked') scene.toggleGroup(menu.id, 'locked')
    else if (actionId === 'ungroup-by-id') ungroupSelectionCommand(menu.id)
  }
}

function selectSimilarCommand() {
  const count = scene.selectSimilar()
  if (count > 1) showToast(`Выбрано похожих объектов: ${count}`)
  else if (count === 1) showToast('Других похожих объектов не найдено')
}

function addGuide(guide: UserGuide) {
  userGuides.value = [...userGuides.value, guide]
}

function moveGuide(id: string, value: number) {
  userGuides.value = userGuides.value.map((guide) => guide.id === id ? { ...guide, value } : guide)
}

function removeGuide(id: string) {
  userGuides.value = userGuides.value.filter((guide) => guide.id !== id)
}

function updateBackdrop(backdrop: RasterBackdrop | undefined) {
  const current = project.value
  if (current && siteEditable.value) applyDocument({ ...current, backdrop })
}

function booleanSelection(op: 'difference' | 'intersection') {
  const current = project.value
  if (!current || selected.value.length !== 2) return
  const ordered = visibleObjects(current).filter(s => selectedIds.value.includes(s.id))
  const [target, cutter] = ordered
  const result = booleanShapes(target, cutter, op)
  if (!result.ok) { showToast(result.error); return }
  const shapes = current.shapes.flatMap(s => s.id === target.id ? result.value : [s])
  applyDocument(pruneEmptyGroups({ ...current, shapes }))
  scene.clear()
  result.value.forEach((s, i) => scene.select(s.id, i > 0))
  showToast(op === 'difference' ? 'Верхняя фигура вычтена из нижней' : 'Пересечение построено')
}

function addArray(objects: SceneObject[]) {
  const current = project.value
  if (!current || !objects.length) return
  if (objects.some(s => !current.layers.some(l => l.id === s.layerId && l.visible && !l.locked))) {
    showToast('Разблокируйте слой образца.'); return
  }
  applyDocument({ ...current, shapes: [...current.shapes, ...objects] })
  scene.clear()
  objects.forEach((s, i) => scene.select(s.id, i > 0))
  showToast(`Добавлено объектов: ${objects.length}`)
}

function unionSelection() {
  const current = project.value
  if (!current || selected.value.length < 2) return
  const result = unionShapes(selected.value)
  if (!result.ok) {
    showToast(result.error)
    return
  }
  const merged = result.value
  const removeIds = new Set(selected.value.slice(1).map(({ id }) => id))
  const shapes = current.shapes.flatMap((shape) => {
    if (shape.id === merged.id) return [merged]
    return removeIds.has(shape.id) ? [] : [shape]
  })
  applyDocument(pruneEmptyGroups({ ...current, shapes }))
  scene.select(merged.id)
  showToast('Контуры объединены')
}

function splitByShapeSelection() {
  const current = project.value
  if (!current || selected.value.length !== 2) return
  const [a, b] = selected.value
  const idxA = current.shapes.findIndex(({ id }) => id === a.id)
  const idxB = current.shapes.findIndex(({ id }) => id === b.id)
  const target = idxA <= idxB ? a : b
  const cutter = idxA <= idxB ? b : a
  const result = splitShapeByShape(target, cutter)
  if (!result.ok) {
    showToast(result.error)
    return
  }
  const parts = result.value
  const shapes = current.shapes.flatMap((shape) => shape.id === target.id ? parts : [shape])
  applyDocument({ ...current, shapes })
  scene.clear()
  for (const [index, part] of parts.entries()) {
    scene.select(part.id, index > 0)
  }
  showToast(`Фигура разделена на частей: ${parts.length}`)
}

function offsetSelection(distanceMm: number) {
  const current = project.value
  if (!current || selected.value.length !== 1) return
  const source = selected.value[0]
  const result = offsetShape(source, distanceMm)
  if (!result.ok) {
    showToast(result.error)
    return
  }
  const layer = current.layers.find(({ id }) => id === result.value.layerId)
  if (!layer?.visible || layer.locked) {
    showToast('Целевой слой скрыт или заблокирован')
    return
  }
  applyDocument({ ...current, shapes: [...current.shapes, result.value] })
  scene.select(result.value.id)
  showToast('Построен отступ контура')
}

function offsetPlotCommand(sign: 1 | -1) {
  const current = project.value
  if (!current) return
  const parsed = parseLength(plotOffsetDistance.value)
  if (!parsed.ok || parsed.value <= 0) {
    showToast('Введите положительное расстояние отступа.')
    return
  }
  const surface = current.layers.find(({ id }) => id === 'surfaces')
  if (!surface?.visible || surface.locked) {
    showToast('Покажите и разблокируйте слой «Покрытия»')
    return
  }
  const result = offsetPlot(current.plot, sign * parsed.value)
  if (!result.ok) {
    showToast(result.error)
    return
  }
  applyDocument({ ...current, shapes: [...current.shapes, result.value] })
  scene.select(result.value.id)
  showToast('Построен отступ от границы участка')
}

function toggleSetbacks(enabled = !setbackSettings.value.enabled) {
  const current = project.value
  if (!current) return
  applyDocument({ ...current, setbacks: { ...setbackSettings.value, enabled } })
}

function updateSetbackDistance(field: 'houseMm' | 'outbuildingMm' | 'treeMm' | 'shrubMm', raw: string) {
  const current = project.value
  if (!current) return
  const metres = Number(raw.trim().replace(',', '.'))
  if (!Number.isFinite(metres) || metres < 0) return
  applyDocument({
    ...current,
    setbacks: { ...setbackSettings.value, [field]: Math.round(metres * 1000) },
  })
}

function formatMetreInput(mm: number): string {
  return String(mm / 1000).replace('.', ',')
}

async function focusSetbackViolation(objectId: string) {
  stopDrawing()
  plotSelected.value = false
  scene.select(objectId, false, true)
  await nextTick()
  canvasRef.value?.fitSelection()
}

function rectifySelection() {
  const current = project.value
  if (!current || !selected.value.length) return
  const replacements = new Map<string, SceneObject>()
  let errorMessage = ''
  for (const item of selected.value) {
    const res = rectifyObject(item)
    if (!res.ok) {
      errorMessage = res.error
      continue
    }
    if (JSON.stringify(res.value) !== JSON.stringify(item)) {
      replacements.set(item.id, res.value)
    }
  }
  if (replacements.size) {
    applyDocument({
      ...current,
      shapes: current.shapes.map((shape) => replacements.get(shape.id) ?? shape),
    })
    showToast('Углы выровнены')
  } else if (errorMessage) {
    showToast(errorMessage)
  } else {
    showToast('Углы уже выровнены')
  }
}

function updatePlotStyle(patch: Partial<PlotStyle>) {
  const current = project.value
  if (!current) return
  applyDocument({ ...current, plotStyle: { ...effectivePlotStyle.value, ...patch } })
}

function resetPlotStyle() {
  const current = project.value
  if (!current || !current.plotStyle) return
  const { plotStyle: _removed, ...rest } = current
  void _removed
  applyDocument(rest)
}

function updateObjectLabel(id: string, labelLayout: NonNullable<SceneObject['labelLayout']>) {
  const current = project.value
  if (!current) return
  const cleaned: NonNullable<SceneObject['labelLayout']> = {
    sizeMm: labelLayout.sizeMm,
    ...(labelLayout.offset ? { offset: labelLayout.offset } : {}),
    ...(labelLayout.angle ? { angle: labelLayout.angle } : {}),
    ...(labelLayout.color ? { color: labelLayout.color } : {}),
    ...(labelLayout.fontFamily && labelLayout.fontFamily !== 'sans' ? { fontFamily: labelLayout.fontFamily } : {}),
    ...(labelLayout.bold ? { bold: true } : {}),
    ...(labelLayout.italic ? { italic: true } : {}),
  }
  applyDocument({
    ...current,
    shapes: current.shapes.map((shape) => shape.id === id ? { ...shape, labelLayout: cleaned } : shape),
  })
}

function rotateNorth(angle: number) {
  const current = project.value
  if (!current) return
  applyDocument({
    ...current,
    printSettings: { ...current.printSettings, northAngle: angle },
  })
}

function applyPickedStyle(sourceId: string) {
  const current = project.value
  if (!current) return
  const source = current.shapes.find(({ id }) => id === sourceId)
  eyedropperActive.value = false
  if (!source || !selected.value.length) return
  scene.edit({}, { ...source.style })
  showToast(`Стиль скопирован: ${source.name || 'Объект'}`)
}

function selectTool() {
  stopDrawing()
}

function startNote(kind: Annotation['kind']) {
  stopDrawing()
  scene.clear()
  plotSelected.value = false
  notes.start(kind)
}

function openNote(id: string) {
  stopDrawing()
  scene.clear()
  plotSelected.value = false
  notes.select(id)
}

function toggleCatalogFlyout() {
  const opening = flyout.value !== 'catalog'
  stopDrawing()
  scene.clear()
  plotSelected.value = false
  if (opening) flyout.value = 'catalog'
}

function toggleDrawTool() {
  if (!drawingAvailable.value) return
  const alreadyOpen = flyout.value === 'draw'
  if (tool.value && tool.value !== 'boundary') {
    flyout.value = alreadyOpen ? null : 'draw'
    return
  }
  startDrawing(lastDrawShape.value, true)
}

function chooseSample(sample: SceneObject, dragging = false) {
  if (!dragging) flyout.value = null
  pendingSample.value = sample
  placementError.value = ''
}

function addSample(point: Point) {
  const current = project.value
  const sample = pendingSample.value
  if (!current || !sample) return
  const layer = current.layers.find(({ id }) => id === sample.layerId)
  if (!layer?.visible || layer.locked) {
    placementError.value = 'Сделайте слой видимым и разблокируйте его перед размещением.'
    return
  }
  const object = placeSample(sample, point)
  applyDocument({ ...current, shapes: [...current.shapes, object] })
  lastSample.value = sample
  pendingSample.value = undefined
  flyout.value = null
  scene.select(object.id)
}

function storeSample(object: SceneObject, name: string) {
  const current = project.value
  if (!current) return
  applyDocument({ ...current, samples: [...current.samples, saveSample(object, name || object.name)] })
}

function renameSample(id: string, name: string) {
  const current = project.value
  if (!current || !name.trim()) return
  applyDocument({ ...current, samples: current.samples.map(s => s.id === id ? { ...s, name: name.trim() } : s) })
  if (pendingSample.value?.id === id) pendingSample.value = { ...pendingSample.value, name: name.trim() }
  if (lastSample.value?.id === id) lastSample.value = { ...lastSample.value, name: name.trim() }
}

function removeSample(id: string) {
  const current = project.value
  if (!current) return
  const samples = current.samples.filter((sample) => sample.id !== id)
  if (samples.length === current.samples.length) return
  if (pendingSample.value?.id === id) pendingSample.value = undefined
  if (lastSample.value?.id === id) lastSample.value = undefined
  applyDocument({ ...current, samples })
  showToast('Образец удалён')
}

function replaceObject(next: SceneObject) {
  const current = project.value
  if (!current || !selectableIds.value.has(next.id)) return
  applyDocument({ ...current, shapes: current.shapes.map((shape) => shape.id === next.id ? next : shape) })
}

function startDrawing(next: DrawingTool | 'boundary', openFlyout = false) {
  stopDrawing()
  scene.clear()
  plotSelected.value = false
  if (next !== 'boundary') lastDrawShape.value = next
  tool.value = next
  if (openFlyout) flyout.value = 'draw'
}

function editPlot() {
  if (!siteEditable.value) return
  stopDrawing()
  scene.clear()
  plotSelected.value = true
  editingPlot.value = true
  selectedVertex.value = editVertices.value[0]?.id
}

function editContourContextual() {
  if (selected.value.length === 1 && !selected.value[0].plant) {
    setTopologyMode('inspect')
    return
  }
  if (selected.value.length === 2 && selected.value.every(({ kind, plant }) => kind !== 'line' && !plant)) {
    setTopologyMode('inspect')
    return
  }
  editPlot()
}

function editShapeContour(id: string) {
  stopDrawing()
  plotSelected.value = false
  scene.select(id)
  setTopologyMode('inspect')
}

function startCanvasSplit() {
  const kept = selected.value.length === 1 && selected.value[0].kind !== 'line' && !selected.value[0].plant
    ? selected.value[0].id
    : undefined
  stopDrawing()
  plotSelected.value = false
  if (kept) scene.select(kept)
  else scene.clear()
  topology.setMode('split')
}

function startCanvasMerge() {
  stopDrawing()
  plotSelected.value = false
  scene.clear()
  topology.setMode('merge-canvas')
}

function setTopologyMode(next?: 'inspect' | 'split' | 'merge' | 'merge-canvas') {
  geometryPreview.value = undefined
  topology.setMode(next)
  if (next === 'inspect') selectedVertex.value = editVertices.value[0]?.id
}

function copyToClipboard() {
  if (!selected.value.length) return
  clipboard.value = selected.value.map((item) => cloneObject(item, { x: 0, y: 0 }))
  showToast(`Скопировано объектов: ${selected.value.length}`)
}

function cutToClipboard() {
  if (!selected.value.length) return
  const count = selected.value.length
  copyToClipboard()
  scene.remove()
  showToast(`Вырезано объектов: ${count}`)
}

function pasteFromClipboard() {
  const current = project.value
  if (!current || !clipboard.value.length) return
  const valid = clipboard.value.filter((item) => {
    const layer = current.layers.find(({ id }) => id === item.layerId)
    return layer?.visible && !layer.locked
  })
  if (!valid.length) {
    showToast('Нельзя вставить: целевой слой скрыт или заблокирован')
    return
  }
  const pasted = valid.map((item) => cloneObject(item, { x: 1000, y: -1000 }))
  applyDocument({ ...current, shapes: [...current.shapes, ...pasted] })
  clipboard.value = pasted.map((item) => cloneObject(item, { x: 0, y: 0 }))
  stopDrawing()
  plotSelected.value = false
  scene.selectFrame({ min: { x: -Infinity, y: -Infinity }, max: { x: -Infinity, y: -Infinity } }, false)
  for (const [index, item] of pasted.entries()) {
    scene.select(item.id, index > 0)
  }
  showToast(`Вставлено объектов: ${pasted.length}`)
}

function onKeyDown(event: KeyboardEvent) {
  if (printing.value || showExport.value || showProjects.value || showBalance.value) return
  if (showShortcuts.value) {
    if (event.key === 'Escape' || event.key === '?') {
      event.preventDefault()
      showShortcuts.value = false
    }
    return
  }
  const target = event.target
  const inInput = target instanceof Element && target.closest('input, textarea, select, [contenteditable]')

  if (!inInput && tool.value && draft.value.length >= 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
    if (quickInput.value) {
      if (event.key === 'Backspace') {
        event.preventDefault()
        quickInput.value = quickInput.value.slice(0, -1)
        return
      }
      if (event.key === 'Escape' && measureMode.value) {
    if (measurePoints.value.length) measurePoints.value = []
    else measureMode.value = false
    return
  }
  if (event.key === 'Escape') {
        event.preventDefault()
        quickInput.value = ''
        return
      }
      if (event.key === 'Enter') {
        event.preventDefault()
        const parsed = parseDirectInput(quickInput.value, tool.value, draft.value, cursorWorld.value, angleLock.value)
        if (!parsed.ok) {
          drawingError.value = parsed.error
          return
        }
        quickInput.value = ''
        placePoint(parsed.value)
        return
      }
      if (event.key.length === 1 && /^[0-9.,xXхХ*@<°dDrRдДрРмсм\s−-]$/u.test(event.key)) {
        event.preventDefault()
        quickInput.value += event.key
        drawingError.value = ''
        return
      }
    } else if (
      event.key.length === 1
      && (/^[0-9−-]$/u.test(event.key) || (tool.value === 'circle' && /^[dDrRдДрР]$/u.test(event.key)))
    ) {
      event.preventDefault()
      quickInput.value = event.key
      drawingError.value = ''
      return
    }
  }

  if ((event.metaKey || event.ctrlKey) && !event.altKey && !inInput) {
    const code = event.code
    if (code === 'KeyZ' && !event.shiftKey && history.value?.past.length) {
      event.preventDefault()
      changeHistory(undo(history.value))
      return
    }
    if ((code === 'KeyY' || (code === 'KeyZ' && event.shiftKey)) && history.value?.future.length) {
      event.preventDefault()
      changeHistory(redo(history.value))
      return
    }
    if (code === 'KeyX' && selected.value.length && !window.getSelection()?.toString()) {
      event.preventDefault()
      cutToClipboard()
      return
    }
    if (code === 'KeyC' && selected.value.length && !window.getSelection()?.toString()) {
      event.preventDefault()
      copyToClipboard()
      return
    }
    if (code === 'KeyV' && clipboard.value.length) {
      event.preventDefault()
      pasteFromClipboard()
      return
    }
    if (code === 'KeyD' && selected.value.length) {
      event.preventDefault()
      scene.copy()
      showToast('Объекты продублированы')
      return
    }
    if (code === 'KeyG' && !event.shiftKey && selected.value.length) {
      event.preventDefault()
      groupSelectionCommand()
      return
    }
    if (code === 'KeyG' && event.shiftKey && selected.value.length) {
      event.preventDefault()
      ungroupSelectionCommand()
      return
    }
    if (code === 'KeyA' && project.value) {
      event.preventDefault()
      stopDrawing()
      plotSelected.value = false
      const count = scene.selectAll()
      if (count) showToast(`Выбрано объектов: ${count}`)
      return
    }
    if (code === 'KeyS' && project.value) {
      event.preventDefault()
      void downloadProject()
      showToast('Файл проекта сохранён')
      return
    }
    if (code === 'KeyP' && project.value) {
      event.preventDefault()
      openPrint()
      return
    }
    if (code === 'Digit0' && project.value) {
      event.preventDefault()
      canvasRef.value?.fitView()
      return
    }
    if ((code === 'Equal' || code === 'NumpadAdd') && project.value) {
      event.preventDefault()
      canvasRef.value?.zoomIn()
      return
    }
    if ((code === 'Minus' || code === 'NumpadSubtract') && project.value) {
      event.preventDefault()
      canvasRef.value?.zoomOut()
      return
    }
  }

  if (event.key === 'Escape' && contextMenu.value) {
    contextMenu.value = undefined
    return
  }

  if (event.key === 'Escape' && flyout.value) {
    flyout.value = null
    return
  }

  if (event.key === 'Escape' && annotationMode.value) {
    if (notePoints.value.length) {
      notePoints.value = []
      nextNotePoint.value = 0
    } else notes.stop()
    return
  }
  if (event.key === 'Escape' && geometryPreview.value) {
    geometryPreview.value = undefined
    return
  }
  if (event.key === 'Escape' && topologyMode.value) {
    if (cut.value.length) topology.setMode('split')
    else if (activeSeam.value !== undefined) topology.setMode(topologyMode.value === 'merge-canvas' ? 'merge-canvas' : 'merge')
    else setTopologyMode()
    return
  }
  if (event.key === 'Escape' && measureMode.value) {
    if (measurePoints.value.length) measurePoints.value = []
    else measureMode.value = false
    return
  }
  if (event.key === 'Escape') {
    if (draft.value.length || rejectedEdit.value) {
      draft.value = []
      rejectedEdit.value = undefined
      draftSelection.value = undefined
      drawingError.value = ''
    } else if (tool.value || editingPlot.value || pendingSample.value || eyedropperActive.value || panMode.value) {
      stopDrawing()
    } else if (activeGroupId.value) {
      scene.exitGroup()
    } else {
      stopDrawing()
      scene.clear()
      plotSelected.value = false
    }
    return
  }

  if (inInput) return

  if (event.shiftKey && !event.metaKey && !event.ctrlKey && !event.altKey && event.code === 'Digit2' && project.value) {
    event.preventDefault()
    canvasRef.value?.fitSelection()
    return
  }

  if (event.key === '?' || (event.code === 'Slash' && event.shiftKey)) {
    event.preventDefault()
    showShortcuts.value = true
    return
  }

  if (event.key === 'Enter') {
    if (tool.value && (
      (isClosingTool.value && draft.value.length >= 3)
      || (tool.value === 'path' && draft.value.length >= 2)
      || (tool.value === 'triangle' && draft.value.length === 3)
    )) {
      event.preventDefault()
      finishDrawing()
      return
    }
    if (topologyMode.value && topologyPreview.value.length > 0) {
      event.preventDefault()
      topology.commit()
      return
    }
  }

  if (!event.metaKey && !event.ctrlKey && !event.altKey && project.value) {
    const code = event.code
    if (code === 'KeyV') { selectTool(); return }
    if (code === 'KeyA') {
      if (contourAvailable.value) editContourContextual()
      else showToast('Выберите фигуру или разблокируйте слой «Участок»')
      return
    }
    if (code === 'KeyU') {
      if (drawingAvailable.value) toggleDrawTool()
      else showToast('Слой «Покрытия» скрыт или заблокирован')
      return
    }
    if (code === 'KeyC') {
      if (topologyAvailable.value) startCanvasSplit()
      else showToast('Нет доступных разблокированных слоёв')
      return
    }
    if (code === 'KeyJ') {
      if (topologyAvailable.value) startCanvasMerge()
      else showToast('Нет доступных разблокированных слоёв')
      return
    }
    if (code === 'KeyB') { toggleCatalogFlyout(); return }
    if (code === 'KeyM') {
      if (notesWritable.value) startNote('dimension')
      else showToast('Слой «Размеры и подписи» скрыт или заблокирован')
      return
    }
    if (code === 'KeyT') {
      if (notesWritable.value) startNote('text')
      else showToast('Слой «Размеры и подписи» скрыт или заблокирован')
      return
    }
    if (code === 'KeyH') { panMode.value = !panMode.value; return }
    if (code === 'KeyR') { toggleMeasure(); return }
    if (code === 'KeyI' && selected.value.length) {
      eyedropperActive.value = !eyedropperActive.value
      return
    }
    if (code === 'BracketLeft' && selected.value.length === 1) {
      event.preventDefault()
      scene.reorder(-1)
      return
    }
    if (code === 'BracketRight' && selected.value.length === 1) {
      event.preventDefault()
      scene.reorder(1)
      return
    }
    if (code === 'Equal' || code === 'NumpadAdd') {
      event.preventDefault()
      canvasRef.value?.zoomIn()
      return
    }
    if (code === 'Minus' || code === 'NumpadSubtract') {
      event.preventDefault()
      canvasRef.value?.zoomOut()
      return
    }
  }

  if (activeContour.value && selectedVertex.value && (event.key === 'Delete' || event.key === 'Backspace')) {
    event.preventDefault()
    const removed = removeVertex(activeContour.value, selectedVertex.value)
    if (removed.ok) applyContour(removed.value)
    else drawingError.value = removed.error
    return
  }

  if (topologyMode.value) {
    if ((event.key === 'Delete' || event.key === 'Backspace') && (topologyMode.value === 'merge' || topologyMode.value === 'merge-canvas') && topologyPreview.value.length) {
      event.preventDefault()
      topology.commit()
    }
    return
  }
  if ((event.key === 'Delete' || event.key === 'Backspace') && activeNote.value) {
    event.preventDefault()
    notes.remove()
    showToast('Разметка удалена')
    return
  }
  if ((event.key === 'Delete' || event.key === 'Backspace') && selected.value.length) {
    event.preventDefault()
    scene.remove()
    return
  }
  if (!tool.value && !editingPlot.value && !annotationMode.value && selected.value.length) {
    const step = event.shiftKey ? 1000 : 100
    const direction: Record<string, Point> = {
      ArrowLeft: { x: -step, y: 0 }, ArrowRight: { x: step, y: 0 },
      ArrowUp: { x: 0, y: step }, ArrowDown: { x: 0, y: -step },
    }
    if (Object.hasOwn(direction, event.key)) {
      event.preventDefault()
      scene.move(selectedIds.value, direction[event.key])
    }
  }
}

function placePoint(point: Point) {
  if (topologyMode.value === 'split') {
    topology.point(point)
    return
  }
  if (!tool.value) return
  if (tool.value === 'triangle' && draft.value.length === 3) {
    drawingError.value = 'Исправьте одну из трёх вершин или уберите последнюю точку.'
    return
  }
  if (draft.value.some((vertex) => distance(vertex, point) <= geometryToleranceMm)) {
    drawingError.value = 'Эта вершина уже есть. Укажите новую точку или замкните контур.'
    return
  }
  drawingError.value = ''
  quickInput.value = ''
  draft.value = [...draft.value, point]
  if (!isClosingTool.value && tool.value !== 'path'
    && draft.value.length === (tool.value === 'triangle' || tool.value === 'arc' ? 3 : 2)) {
    finishDrawing()
  }
}

function trimPoint() {
  draft.value = draft.value.slice(0, -1)
  draftSelection.value = undefined
  drawingError.value = ''
}

function correctDraft(point: Point) {
  draft.value = draft.value.map((vertex, index) => index === draftSelection.value ? point : vertex)
  drawingError.value = ''
}

function finishDrawing() {
  const active = tool.value
  if (!active) return
  const current = history.value
  if (active === 'boundary') {
    const boundary = buildPolygon(draft.value)
    if (!boundary.ok) {
      drawingError.value = boundary.error
      return
    }
    if (!current) activate(setPlot(createProject(initialSize.widthMm, initialSize.lengthMm), boundary.value), null)
    else changeHistory(commit(current, setPlot(current.present, boundary.value)))
  } else if (current) {
    if (!drawingAvailable.value) {
      drawingError.value = 'Сделайте слой покрытий видимым и разблокируйте его.'
      return
    }
    const shape = makeShape(active, draft.value)
    if (!shape.ok) {
      if (active !== 'polygon' && active !== 'triangle') trimPoint()
      drawingError.value = shape.error
      return
    }
    const template = active === 'path' ? catalog.find(({ family }) => family === 'path') : undefined
    const baseObject = template ? { ...template, ...shape.value } : createObject(shape.value)
    const object = active === 'arc' ? { ...baseObject, name: 'Дуга' } : baseObject
    changeHistory(commit(current, { ...current.present, shapes: [...current.present.shapes, object] }))
    scene.select(object.id)
  }
  stopDrawing()
}

function applyContour(next: Polygon | Line) {
  const current = project.value
  if (!current) return
  if (editingPlot.value ? !siteEditable.value : !selectableIds.value.has(next.id)) return
  drawingError.value = ''
  rejectedEdit.value = undefined
  geometryPreview.value = undefined
  if (!next.vertices.some(({ id }) => id === selectedVertex.value)) selectedVertex.value = next.vertices[0]?.id
  if (editingPlot.value && next.kind === 'polygon') applyDocument(setPlot(current, next))
  else applyDocument({ ...current, shapes: current.shapes.map((object): SceneObject =>
    object.id === next.id ? { ...object, ...next } : object) })
}

function changeVertex(id: string, point: Point) {
  const contour = activeContour.value
  if (!contour) return
  selectedVertex.value = id
  const updated = contour.kind === 'polygon' ? editVertex(contour, id, point) : editLineVertex(contour, id, point)
  if (!updated.ok) {
    rejectedEdit.value = contour.vertices.map((vertex) => vertex.id === id ? point : vertex)
    drawingError.value = updated.error
    return
  }
  applyContour(updated.value)
}

function insertEdgeVertex(edgeId: string, point: Point) {
  const contour = activeContour.value
  if (!contour) return
  const result = insertVertex(contour, edgeId, point)
  if (!result.ok) {
    drawingError.value = result.error
    return
  }
  const added = result.value.vertices.find((v) => !contour.vertices.some((old) => old.id === v.id))
  if (added) selectedVertex.value = added.id
  applyContour(result.value)
}

function previewRoundCorner(id: string, radiusMm: number, commitChange = false) {
  const contour = activeContour.value
  if (!contour || contour.kind !== 'polygon') return
  const result = roundCorner(contour, id, radiusMm)
  drawingError.value = result.ok ? '' : result.error
  if (!result.ok) {
    geometryPreview.value = undefined
    return
  }
  if (commitChange) applyContour(result.value)
  else geometryPreview.value = result.value
}

function previewBend(id: string, bend: number, commitChange = false) {
  const contour = activeContour.value
  if (!contour) return
  const result = bendEdge(contour, id, bend)
  drawingError.value = result.ok ? '' : result.error
  if (!result.ok) {
    geometryPreview.value = undefined
    return
  }
  if (commitChange) applyContour(result.value)
  else geometryPreview.value = result.value
}

function openPrint() {
  printDraft.value = project.value?.printSettings
  printing.value = true
}

function closePrint() {
  printing.value = false
  const current = history.value
  const settings = printDraft.value
  if (!current || !settings) return
  const previous = current.present.printSettings
  if (settings.format !== previous.format || settings.orientation !== previous.orientation
    || settings.preferredOrientation !== previous.preferredOrientation
    || settings.marginMm !== previous.marginMm || settings.denominator !== previous.denominator
    || settings.legend !== previous.legend || settings.grid !== previous.grid || settings.north !== previous.north
    || settings.northAngle !== previous.northAngle || settings.monochrome !== previous.monochrome
    || settings.balance !== previous.balance || JSON.stringify(settings.stamp) !== JSON.stringify(previous.stamp)) {
    changeHistory(commit(current, { ...current.present, printSettings: settings }))
  }
}

async function openProjectFile(file: File) {
  const attempt = ++openAttempt
  try {
    const buffer = await file.arrayBuffer()
    const parsed = await unpackProjectArchive(new Uint8Array(buffer))
    if (attempt !== openAttempt) return
    if (parsed.ok) {
      openError.value = ''
      activate(parsed.value)
    } else {
      openError.value = parsed.error
      if (project.value) showToast(parsed.error)
    }
  } catch {
    if (attempt === openAttempt) {
      const msg = 'Не удалось прочитать файл проекта.'
      openError.value = msg
      if (project.value) showToast(msg)
    }
  }
}

async function openFile(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  await openProjectFile(file)
}

async function downloadProject() {
  const current = project.value
  if (!current) return
  const archive = await packProjectArchive(current)
  const url = URL.createObjectURL(new Blob([archive.slice()], { type: 'application/octet-stream' }))
  const link = document.createElement('a')
  link.download = `${current.title.replace(/[\\/:*?"<>|]/gu, '_') || 'План участка'}.landplan`
  link.href = url
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

async function startRename() {
  if (!project.value) return
  titleDraft.value = project.value.title
  editingTitle.value = true
  await nextTick()
  titleInput.value?.focus()
  titleInput.value?.select()
}

function renameProject() {
  editingTitle.value = false
  const current = project.value
  if (!current) return
  const nextTitle = titleDraft.value.trim()
  if (!nextTitle) {
    titleDraft.value = current.title
    return
  }
  if (nextTitle !== current.title) {
    applyDocument({ ...current, title: nextTitle })
  }
}

function cancelRename() {
  editingTitle.value = false
  if (project.value) titleDraft.value = project.value.title
}

async function closeToStart() {
  await autosave.close()
  history.value = undefined
  stopDrawing()
  scene.clear()
  userGuides.value = []
  plotSelected.value = false
  showProjects.value = false
  await refreshProjects()
}

async function openSavedProject(id: string) {
  const attempt = ++openAttempt
  try {
    const saved = await store.read(id)
    if (attempt !== openAttempt) return
    if (!saved) throw new Error('Проект недоступен.')
    showProjects.value = false
    activate(saved.document, saved.revision, true)
  } catch {
    if (attempt === openAttempt) openError.value = 'Не удалось открыть локальный проект.'
  }
}

async function removeSavedProject(id: string) {
  if (project.value?.id === id) {
    await closeToStart()
  }
  await store.remove(id)
  await refreshProjects()
  showToast('Проект удалён')
}

function makeCopy() {
  const current = project.value
  if (!current) return
  activate({ ...current, id: crypto.randomUUID(), title: `${current.title} (копия)` }, null)
}
</script>

<template>
  <header class="topbar">
    <div class="brand">
      <svg
        viewBox="0 0 32 32"
        width="20"
        height="20"
        aria-hidden="true"
      >
        <path
          d="M5 8h22v16H5z M5 13h22 M12 13v11 M20 13v11"
          fill="none"
          stroke="currentColor"
          stroke-width="1.8"
        />
        <path
          d="M9 10.5h8"
          stroke="currentColor"
          stroke-width="1.8"
        />
      </svg>
      <span class="brand-title">Ландшафтный план 2D</span>
      <template v-if="history">
        <span
          class="brand-sep"
          aria-hidden="true"
        >/</span>
        <input
          v-if="editingTitle"
          ref="titleInput"
          v-model="titleDraft"
          type="text"
          class="project-title-input"
          aria-label="Название проекта"
          @blur="renameProject"
          @keydown.enter="($event.target as HTMLInputElement).blur()"
          @keydown.escape="cancelRename"
        >
        <button
          v-else
          type="button"
          class="project-title-button"
          title="Нажмите, чтобы переименовать проект"
          @click="startRename"
        >
          {{ history.present.title }}
        </button>
        <span
          class="save-badge"
          role="status"
          :class="{ 'field-error': saveStatus === 'error' || saveStatus === 'conflict' }"
        >
          {{ saveLabels[saveStatus] }}
        </span>
        <button
          v-if="saveStatus === 'conflict'"
          class="toolbar-button compact"
          type="button"
          @click="makeCopy"
        >
          Создать отдельную копию
        </button>
      </template>
    </div>
    <div class="project-actions">
      <template v-if="history">
        <button
          class="toolbar-button icon-button"
          type="button"
          aria-label="Новый проект"
          title="Новый проект"
          @click="closeToStart"
        >
          <svg
            viewBox="0 0 16 16"
            aria-hidden="true"
          >
            <path
              d="M4 2.5h5l3 3v8H4z"
              fill="none"
              stroke="currentColor"
              stroke-width="1.3"
              stroke-linejoin="round"
            />
            <path
              d="M8 7v4M6 9h4"
              fill="none"
              stroke="currentColor"
              stroke-width="1.3"
              stroke-linecap="round"
            />
          </svg>
        </button>
        <button
          class="toolbar-button icon-button"
          type="button"
          aria-label="Сохранить в файл"
          :title="`Сохранить в файл (.landplan, ${formatShortcut('Ctrl+S')})`"
          @click="downloadProject"
        >
          <svg
            viewBox="0 0 16 16"
            aria-hidden="true"
          >
            <path
              d="M3 2.5h8l2.5 2.5v8.5h-10.5z"
              fill="none"
              stroke="currentColor"
              stroke-width="1.3"
              stroke-linejoin="round"
            />
            <path
              d="M5.5 2.5v3.5h4.5V2.5M5 13.5v-4h6v4"
              fill="none"
              stroke="currentColor"
              stroke-width="1.2"
            />
          </svg>
        </button>
      </template>
      <button
        class="toolbar-button icon-button"
        type="button"
        aria-label="Открыть файл"
        title="Открыть файл (.landplan, .landplan.json, .gz)"
        @click="fileInput?.click()"
      >
        <svg
          viewBox="0 0 16 16"
          aria-hidden="true"
        >
          <path
            d="M2.5 4.5h4l1.5 1.5h5.5v7h-11z"
            fill="none"
            stroke="currentColor"
            stroke-width="1.3"
            stroke-linejoin="round"
          />
        </svg>
      </button>
      <button
        class="toolbar-button icon-button"
        type="button"
        aria-label="Проекты"
        title="Локальные проекты"
        @click="refreshProjects(); showProjects = true"
      >
        <svg
          viewBox="0 0 16 16"
          aria-hidden="true"
        >
          <path
            d="M3 4h10M3 8h10M3 12h6"
            fill="none"
            stroke="currentColor"
            stroke-width="1.4"
            stroke-linecap="round"
          />
        </svg>
      </button>
      <template v-if="project">
        <span
          class="topbar-divider"
          aria-hidden="true"
        />
        <button
          type="button"
          class="toolbar-button icon-button"
          aria-label="Экспорт изображения"
          title="Экспорт PNG / SVG"
          @click="showExport = true"
        >
          <svg
            viewBox="0 0 16 16"
            aria-hidden="true"
          >
            <rect
              x="2.5"
              y="3"
              width="11"
              height="10"
              rx="1.2"
              fill="none"
              stroke="currentColor"
              stroke-width="1.3"
            />
            <circle
              cx="5.5"
              cy="6"
              r="1"
              fill="currentColor"
            />
            <path
              d="M4 11.5l2.8-2.8 2 2 1.7-1.7 2 2.5"
              fill="none"
              stroke="currentColor"
              stroke-width="1.3"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
        </button>
      </template>
      <button
        v-if="history"
        class="toolbar-button icon-button primary-action"
        type="button"
        aria-label="Печать"
        :title="`Печать и PDF (${formatShortcut('Ctrl+P')})`"
        @click="openPrint"
      >
        <svg
          viewBox="0 0 16 16"
          aria-hidden="true"
        >
          <path
            d="M4.5 5.5V2.5h7v3M4.5 11.5H2.5V6.5h11v5h-2M4.5 9.5h7v4h-7z"
            fill="none"
            stroke="currentColor"
            stroke-width="1.3"
            stroke-linejoin="round"
          />
        </svg>
      </button>
      <template v-if="project">
        <span
          class="topbar-divider"
          aria-hidden="true"
        />
        <button
          class="toolbar-button icon-button"
          type="button"
          aria-label="Баланс территории"
          title="Баланс территории: площади, длины и растения"
          aria-haspopup="dialog"
          @click="showBalance = true"
        >
          <svg
            viewBox="0 0 16 16"
            aria-hidden="true"
            fill="none"
            stroke="currentColor"
            stroke-width="1.3"
            stroke-linejoin="round"
          >
            <path d="M2.5 2.5h11v11h-11zM2.5 6h11M7 2.5v11M7 9.5h6.5" />
          </svg>
        </button>
      </template>
      <template v-if="updateReady">
        <span
          class="topbar-divider"
          aria-hidden="true"
        />
        <button
          class="toolbar-button with-icon update-button"
          type="button"
          aria-label="Перезагрузить для обновления"
          title="Доступна новая версия приложения — нажмите для перезагрузки"
          @click="reloadForUpdate"
        >
          <svg
            viewBox="0 0 16 16"
            aria-hidden="true"
          >
            <path
              d="M13 8a5 5 0 1 1-1.4-3.5M13 2.5v2.8h-2.8"
              fill="none"
              stroke="currentColor"
              stroke-width="1.35"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
          <span>Обновить</span>
        </button>
      </template>
      <span
        class="topbar-divider"
        aria-hidden="true"
      />
      <button
        class="toolbar-button icon-button theme-toggle"
        type="button"
        aria-label="Переключить тему"
        :title="theme === 'dark' ? 'Светлая тема' : 'Тёмная тема'"
        @click="theme = theme === 'dark' ? 'light' : 'dark'"
      >
        <svg
          viewBox="0 0 16 16"
          aria-hidden="true"
        >
          <circle
            v-if="theme === 'dark'"
            cx="8"
            cy="8"
            r="3"
            fill="none"
            stroke="currentColor"
            stroke-width="1.3"
          />
          <path
            v-if="theme === 'dark'"
            d="M8 1.8v1.6M8 12.6v1.6M1.8 8h1.6M12.6 8h1.6M3.6 3.6l1.1 1.1M11.3 11.3l1.1 1.1M12.4 3.6l-1.1 1.1M4.7 11.3l-1.1 1.1"
            stroke="currentColor"
            stroke-width="1.3"
            stroke-linecap="round"
          />
          <path
            v-else
            d="M11.5 10.6A4.8 4.8 0 0 1 5.4 4.5a4.8 4.8 0 1 0 6.1 6.1z"
            fill="none"
            stroke="currentColor"
            stroke-width="1.3"
            stroke-linejoin="round"
          />
        </svg>
      </button>
      <button
        class="toolbar-button icon-button"
        type="button"
        aria-label="Горячие клавиши"
        title="Горячие клавиши (?)"
        @click="showShortcuts = true"
      >
        <svg
          viewBox="0 0 16 16"
          aria-hidden="true"
        >
          <path
            d="M6 6.2a2.2 2.2 0 0 1 4.2.7c0 1.4-2.2 1.6-2.2 3M8 12.3v.5"
            fill="none"
            stroke="currentColor"
            stroke-width="1.4"
            stroke-linecap="round"
          />
        </svg>
      </button>
      <input
        ref="fileInput"
        type="file"
        accept=".landplan,.landplan.json,.json,.gz,application/json,application/gzip"
        hidden
        @change="openFile"
      >
    </div>
  </header>

  <div
    v-if="project || tool === 'boundary'"
    class="options-bar"
    role="region"
    aria-label="Параметры инструмента"
  >
    <div
      v-if="project"
      class="options-group options-main"
    >
      <template v-if="history">
        <button
          class="toolbar-button icon-button compact-icon"
          type="button"
          :disabled="history.past.length === 0"
          aria-label="Отменить"
          :title="`Отменить (${formatShortcut('Ctrl+Z')})`"
          @click="changeHistory(undo(history))"
        >
          <svg
            viewBox="0 0 16 16"
            aria-hidden="true"
          >
            <path
              d="M6.5 4L3 7.5 6.5 11M3.5 7.5H10a3.5 3.5 0 0 1 0 7H8"
              fill="none"
              stroke="currentColor"
              stroke-width="1.4"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
        </button>
        <button
          class="toolbar-button icon-button compact-icon"
          type="button"
          :disabled="history.future.length === 0"
          aria-label="Повторить"
          :title="`Повторить (${formatShortcut('Ctrl+Shift+Z')})`"
          @click="changeHistory(redo(history))"
        >
          <svg
            viewBox="0 0 16 16"
            aria-hidden="true"
          >
            <path
              d="M9.5 4L13 7.5 9.5 11M12.5 7.5H6a3.5 3.5 0 0 0 0 7h2"
              fill="none"
              stroke="currentColor"
              stroke-width="1.4"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
        </button>
        <span
          class="options-divider"
          aria-hidden="true"
        />
        <button
          class="toolbar-button icon-button compact-icon"
          type="button"
          :disabled="!selected.length"
          aria-label="Вырезать"
          :title="`Вырезать (${formatShortcut('Ctrl+X')})`"
          @click="cutToClipboard"
        >
          <svg
            viewBox="0 0 16 16"
            aria-hidden="true"
          >
            <circle
              cx="4.5"
              cy="12"
              r="2"
              fill="none"
              stroke="currentColor"
              stroke-width="1.3"
            />
            <circle
              cx="11.5"
              cy="12"
              r="2"
              fill="none"
              stroke="currentColor"
              stroke-width="1.3"
            />
            <path
              d="M5.7 10.4L12 3M10.3 10.4L4 3"
              fill="none"
              stroke="currentColor"
              stroke-width="1.3"
              stroke-linecap="round"
            />
          </svg>
        </button>
        <button
          class="toolbar-button icon-button compact-icon"
          type="button"
          :disabled="!selected.length"
          aria-label="Копировать"
          :title="`Копировать (${formatShortcut('Ctrl+C')})`"
          @click="copyToClipboard"
        >
          <svg
            viewBox="0 0 16 16"
            aria-hidden="true"
          >
            <rect
              x="5.5"
              y="5"
              width="7.5"
              height="8.5"
              rx="1"
              fill="none"
              stroke="currentColor"
              stroke-width="1.3"
            />
            <path
              d="M3.5 10.5V3.5a1 1 0 0 1 1-1h5.5"
              fill="none"
              stroke="currentColor"
              stroke-width="1.3"
              stroke-linecap="round"
            />
          </svg>
        </button>
        <button
          class="toolbar-button icon-button compact-icon"
          type="button"
          :disabled="!clipboard.length"
          aria-label="Вставить"
          :title="`Вставить (${formatShortcut('Ctrl+V')})`"
          @click="pasteFromClipboard"
        >
          <svg
            viewBox="0 0 16 16"
            aria-hidden="true"
          >
            <rect
              x="3.5"
              y="3.5"
              width="9"
              height="10.5"
              rx="1"
              fill="none"
              stroke="currentColor"
              stroke-width="1.3"
            />
            <path
              d="M6 2.5h4v2H6z"
              fill="none"
              stroke="currentColor"
              stroke-width="1.3"
            />
          </svg>
        </button>
        <button
          class="toolbar-button icon-button compact-icon"
          type="button"
          :disabled="!selected.length"
          aria-label="Дублировать"
          :title="`Дублировать (${formatShortcut('Ctrl+D')})`"
          @click="scene.copy()"
        >
          <svg
            viewBox="0 0 16 16"
            aria-hidden="true"
          >
            <rect
              x="2.5"
              y="2.5"
              width="7"
              height="7"
              rx="1"
              fill="none"
              stroke="currentColor"
              stroke-width="1.3"
            />
            <rect
              x="6.5"
              y="6.5"
              width="7"
              height="7"
              rx="1"
              fill="none"
              stroke="currentColor"
              stroke-width="1.3"
            />
          </svg>
        </button>
        <button
          class="toolbar-button icon-button compact-icon danger-action"
          type="button"
          :disabled="!selected.length && !activeNote"
          aria-label="Удалить"
          title="Удалить (Del / Backspace)"
          @click="activeNote ? notes.remove() : scene.remove()"
        >
          <svg
            viewBox="0 0 16 16"
            aria-hidden="true"
          >
            <path
              d="M3 4.5h10M6 4.5V3h4v1.5M4.5 4.5l.7 8.5h5.6l.7-8.5"
              fill="none"
              stroke="currentColor"
              stroke-width="1.3"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
        </button>
        <span
          v-if="activeModeBanner || tool || editingPlot || topologyMode || measureMode || (lastSample && !pendingSample) || selected.length || plotSelected"
          class="options-divider"
          aria-hidden="true"
        />
      </template>
      <div
        v-if="activeModeBanner"
        class="mode-banner"
      >
        <span class="mode-pill">{{ activeModeBanner.label }}</span>
        <button
          type="button"
          class="toolbar-button compact mode-exit-button"
          @click="exitActiveMode()"
        >
          {{ activeModeBanner.exitLabel }} (Esc)
        </button>
      </div>
      <template v-if="tool">
        <label
          v-if="tool !== 'boundary'"
          class="option-inline"
        >
          Фигура
          <select
            :value="tool"
            @change="startDrawing(($event.target as HTMLSelectElement).value as DrawingTool)"
          >
            <option value="rectangle">Прямоугольник</option>
            <option value="circle">Круг</option>
            <option value="ellipse">Овал</option>
            <option value="triangle">Треугольник</option>
            <option value="polygon">Многоугольник</option>
            <option value="line">Отрезок</option>
            <option value="arc">Дуга</option>
            <option value="path">Дорожка по точкам</option>
          </select>
        </label>
        <label class="view-option"><input
          v-model="angleLock"
          type="checkbox"
        > Угол 45°</label>
        <label class="view-option"><input
          v-model="lengthSnap"
          type="checkbox"
        > Округлять длину</label>
        <button
          v-if="tool === 'path'"
          class="primary-button compact"
          type="button"
          :disabled="draft.length < 2"
          @click="finishDrawing"
        >
          Завершить дорожку
        </button>
        <button
          v-if="isClosingTool"
          type="button"
          class="primary-button compact"
          :disabled="draft.length < 3"
          @click="finishDrawing"
        >
          Замкнуть контур
        </button>
        <button
          v-if="tool === 'triangle' && draft.length === 3"
          type="button"
          class="primary-button compact"
          @click="finishDrawing"
        >
          Построить треугольник
        </button>
        <button
          v-if="draft.length"
          type="button"
          class="toolbar-button compact"
          @click="trimPoint"
        >
          Убрать последнюю точку
        </button>
      </template>
      <template v-else-if="editingPlot">
        <span class="options-hint">Потяните вершину, щёлкните ребро для новой точки</span>
      </template>
      <template v-else-if="topologyMode === 'split'">
        <button
          type="button"
          class="toolbar-button compact"
          :aria-pressed="splitKind === 'line'"
          @click="topology.setSplitKind('line')"
        >
          Линией
        </button>
        <button
          type="button"
          class="toolbar-button compact"
          :aria-pressed="splitKind === 'arc'"
          @click="topology.setSplitKind('arc')"
        >
          Дугой
        </button>
        <span class="options-hint">
          {{ splitKind === 'arc'
            ? (cut.length < 2 ? 'Нож (дуга): укажите начало и конец дуги' : cut.length === 2 ? 'Укажите точку прогиба дуги' : 'Нажмите «Применить разрез»')
            : 'Нож: проведите линию через фигуру или задайте две точки' }}
        </span>
      </template>
      <template v-else-if="topologyMode === 'merge-canvas'">
        <span class="options-hint">Щёлкните по общему шву. Для нахлёста выйдите из режима и выделите фигуры с Shift.</span>
      </template>
      <template v-else-if="topologyMode === 'inspect'">
        <span class="options-hint">Правка контура фигуры: вершины, рёбра и скругление углов</span>
      </template>
      <template v-else-if="measureMode">
        <span class="options-hint">
          {{ measureSummary
            ? `Отрезков: ${measureSummary.count} · Последний: ${formatMetres(measureSummary.last)} · Сумма: ${formatMetres(measureSummary.total)}`
            : 'Щёлкните точки на чертеже для быстрого замера (не создаёт разметку)' }}
        </span>
        <button
          v-if="measurePoints.length"
          type="button"
          class="toolbar-button compact"
          @click="measurePoints = []"
        >
          Сбросить замер
        </button>
      </template>
      <template v-else>
        <button
          v-if="lastSample && !pendingSample"
          type="button"
          class="toolbar-button compact"
          @click="chooseSample(lastSample)"
        >
          Разместить ещё
        </button>
        <template v-if="selected.length">
          <span class="options-badge">Выбрано: {{ selected.length }}</span>
          <button
            type="button"
            class="toolbar-button icon-button compact-icon"
            aria-label="−90°"
            title="Повернуть на 90° против часовой"
            @click="scene.move(selectedIds, { x: 0, y: 0 }, -90)"
          >
            <svg
              viewBox="0 0 16 16"
              aria-hidden="true"
            >
              <path
                d="M4.5 5A5 5 0 1 1 3.5 9.5M4.5 2.5v3h3"
                fill="none"
                stroke="currentColor"
                stroke-width="1.35"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </svg>
          </button>
          <button
            type="button"
            class="toolbar-button icon-button compact-icon"
            aria-label="+90°"
            title="Повернуть на 90° по часовой"
            @click="scene.move(selectedIds, { x: 0, y: 0 }, 90)"
          >
            <svg
              viewBox="0 0 16 16"
              aria-hidden="true"
            >
              <path
                d="M11.5 5A5 5 0 1 0 12.5 9.5M11.5 2.5v3h-3"
                fill="none"
                stroke="currentColor"
                stroke-width="1.35"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </svg>
          </button>
          <button
            type="button"
            class="toolbar-button icon-button compact-icon"
            aria-label="Отразить ↔"
            title="Отразить по горизонтали"
            @click="scene.flip('horizontal')"
          >
            <svg
              viewBox="0 0 16 16"
              aria-hidden="true"
            >
              <path
                d="M8 2.5v11M5.5 5.5L2.5 8l3 2.5zM10.5 5.5L13.5 8l-3 2.5z"
                fill="none"
                stroke="currentColor"
                stroke-width="1.3"
                stroke-linejoin="round"
              />
            </svg>
          </button>
          <button
            type="button"
            class="toolbar-button icon-button compact-icon"
            aria-label="Отразить ↕"
            title="Отразить по вертикали"
            @click="scene.flip('vertical')"
          >
            <svg
              viewBox="0 0 16 16"
              aria-hidden="true"
            >
              <path
                d="M2.5 8h11M5.5 5.5L8 2.5l2.5 3zM5.5 10.5L8 13.5l2.5-3z"
                fill="none"
                stroke="currentColor"
                stroke-width="1.3"
                stroke-linejoin="round"
              />
            </svg>
          </button>
          <template v-if="selected.length >= 2">
            <span
              class="options-divider"
              aria-hidden="true"
            />
            <div
              class="options-align-group"
              role="group"
              aria-label="Выравнивание и распределение"
            >
              <button
                type="button"
                class="toolbar-button icon-button compact-icon"
                aria-label="По левому краю"
                title="По левому краю"
                @click="scene.align('left')"
              >
                <svg
                  viewBox="0 0 16 16"
                  aria-hidden="true"
                >
                  <path
                    d="M2.5 2v12"
                    stroke="currentColor"
                    stroke-width="1.4"
                    stroke-linecap="round"
                  />
                  <rect
                    x="4.5"
                    y="3.5"
                    width="9"
                    height="3.2"
                    rx="0.7"
                    fill="currentColor"
                  />
                  <rect
                    x="4.5"
                    y="9.3"
                    width="5.5"
                    height="3.2"
                    rx="0.7"
                    fill="currentColor"
                  />
                </svg>
              </button>
              <button
                type="button"
                class="toolbar-button icon-button compact-icon"
                aria-label="По центру по горизонтали"
                title="По центру по горизонтали"
                @click="scene.align('centerX')"
              >
                <svg
                  viewBox="0 0 16 16"
                  aria-hidden="true"
                >
                  <path
                    d="M8 2v12"
                    stroke="currentColor"
                    stroke-width="1.3"
                    stroke-linecap="round"
                  />
                  <rect
                    x="3"
                    y="3.5"
                    width="10"
                    height="3.2"
                    rx="0.7"
                    fill="currentColor"
                  />
                  <rect
                    x="4.8"
                    y="9.3"
                    width="6.4"
                    height="3.2"
                    rx="0.7"
                    fill="currentColor"
                  />
                </svg>
              </button>
              <button
                type="button"
                class="toolbar-button icon-button compact-icon"
                aria-label="По правому краю"
                title="По правому краю"
                @click="scene.align('right')"
              >
                <svg
                  viewBox="0 0 16 16"
                  aria-hidden="true"
                >
                  <path
                    d="M13.5 2v12"
                    stroke="currentColor"
                    stroke-width="1.4"
                    stroke-linecap="round"
                  />
                  <rect
                    x="2.5"
                    y="3.5"
                    width="9"
                    height="3.2"
                    rx="0.7"
                    fill="currentColor"
                  />
                  <rect
                    x="6"
                    y="9.3"
                    width="5.5"
                    height="3.2"
                    rx="0.7"
                    fill="currentColor"
                  />
                </svg>
              </button>
              <button
                type="button"
                class="toolbar-button icon-button compact-icon"
                aria-label="По верхнему краю"
                title="По верхнему краю"
                @click="scene.align('top')"
              >
                <svg
                  viewBox="0 0 16 16"
                  aria-hidden="true"
                >
                  <path
                    d="M2 2.5h12"
                    stroke="currentColor"
                    stroke-width="1.4"
                    stroke-linecap="round"
                  />
                  <rect
                    x="3.5"
                    y="4.5"
                    width="3.2"
                    height="9"
                    rx="0.7"
                    fill="currentColor"
                  />
                  <rect
                    x="9.3"
                    y="4.5"
                    width="3.2"
                    height="5.5"
                    rx="0.7"
                    fill="currentColor"
                  />
                </svg>
              </button>
              <button
                type="button"
                class="toolbar-button icon-button compact-icon"
                aria-label="По центру по вертикали"
                title="По центру по вертикали"
                @click="scene.align('centerY')"
              >
                <svg
                  viewBox="0 0 16 16"
                  aria-hidden="true"
                >
                  <path
                    d="M2 8h12"
                    stroke="currentColor"
                    stroke-width="1.3"
                    stroke-linecap="round"
                  />
                  <rect
                    x="3.5"
                    y="3"
                    width="3.2"
                    height="10"
                    rx="0.7"
                    fill="currentColor"
                  />
                  <rect
                    x="9.3"
                    y="4.8"
                    width="3.2"
                    height="6.4"
                    rx="0.7"
                    fill="currentColor"
                  />
                </svg>
              </button>
              <button
                type="button"
                class="toolbar-button icon-button compact-icon"
                aria-label="По нижнему краю"
                title="По нижнему краю"
                @click="scene.align('bottom')"
              >
                <svg
                  viewBox="0 0 16 16"
                  aria-hidden="true"
                >
                  <path
                    d="M2 13.5h12"
                    stroke="currentColor"
                    stroke-width="1.4"
                    stroke-linecap="round"
                  />
                  <rect
                    x="3.5"
                    y="2.5"
                    width="3.2"
                    height="9"
                    rx="0.7"
                    fill="currentColor"
                  />
                  <rect
                    x="9.3"
                    y="6"
                    width="3.2"
                    height="5.5"
                    rx="0.7"
                    fill="currentColor"
                  />
                </svg>
              </button>
              <template v-if="selected.length >= 3">
                <button
                  type="button"
                  class="toolbar-button icon-button compact-icon"
                  aria-label="Распределить по горизонтали"
                  title="Распределить по горизонтали"
                  @click="scene.distribute('horizontal')"
                >
                  <svg
                    viewBox="0 0 16 16"
                    aria-hidden="true"
                  >
                    <path
                      d="M2.5 2v12M13.5 2v12"
                      stroke="currentColor"
                      stroke-width="1.3"
                      stroke-linecap="round"
                    />
                    <rect
                      x="6.4"
                      y="4"
                      width="3.2"
                      height="8"
                      rx="0.7"
                      fill="currentColor"
                    />
                  </svg>
                </button>
                <button
                  type="button"
                  class="toolbar-button icon-button compact-icon"
                  aria-label="Распределить по вертикали"
                  title="Распределить по вертикали"
                  @click="scene.distribute('vertical')"
                >
                  <svg
                    viewBox="0 0 16 16"
                    aria-hidden="true"
                  >
                    <path
                      d="M2 2.5h12M2 13.5h12"
                      stroke="currentColor"
                      stroke-width="1.3"
                      stroke-linecap="round"
                    />
                    <rect
                      x="4"
                      y="6.4"
                      width="8"
                      height="3.2"
                      rx="0.7"
                      fill="currentColor"
                    />
                  </svg>
                </button>
              </template>
            </div>
          </template>
          <template v-if="selected.length === 1">
            <span
              class="options-divider"
              aria-hidden="true"
            />
            <button
              type="button"
              class="toolbar-button icon-button compact-icon"
              aria-label="На задний план"
              title="На задний план"
              @click="scene.reorder('back')"
            >
              <svg
                viewBox="0 0 16 16"
                aria-hidden="true"
              >
                <path
                  d="M3 13h10M8 3v7.5M4.5 7L8 10.5 11.5 7"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.35"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
              </svg>
            </button>
            <button
              type="button"
              class="toolbar-button icon-button compact-icon"
              aria-label="Ниже"
              title="Ниже ([)"
              @click="scene.reorder(-1)"
            >
              <svg
                viewBox="0 0 16 16"
                aria-hidden="true"
              >
                <path
                  d="M8 3v9.5M4.5 9L8 12.5 11.5 9"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.35"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
              </svg>
            </button>
            <button
              type="button"
              class="toolbar-button icon-button compact-icon"
              aria-label="Выше"
              title="Выше (])"
              @click="scene.reorder(1)"
            >
              <svg
                viewBox="0 0 16 16"
                aria-hidden="true"
              >
                <path
                  d="M8 13V3.5M4.5 7L8 3.5 11.5 7"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.35"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
              </svg>
            </button>
            <button
              type="button"
              class="toolbar-button icon-button compact-icon"
              aria-label="На передний план"
              title="На передний план"
              @click="scene.reorder('front')"
            >
              <svg
                viewBox="0 0 16 16"
                aria-hidden="true"
              >
                <path
                  d="M3 3h10M8 13V5.5M4.5 9L8 5.5 11.5 9"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.35"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
              </svg>
            </button>
          </template>
          <span
            class="options-divider"
            aria-hidden="true"
          />
          <button
            type="button"
            class="toolbar-button icon-button compact-icon"
            aria-label="Пипетка стиля (I)"
            :aria-pressed="eyedropperActive"
            title="Пипетка стиля (I) — взять стиль с другой фигуры"
            @click="eyedropperActive = !eyedropperActive"
          >
            <svg
              viewBox="0 0 16 16"
              aria-hidden="true"
            >
              <path
                d="M10.8 2.7l2.5 2.5-1.5 1.5-2.5-2.5zM9.8 5.2L4.2 10.8 3 13l2.2-1.2 5.6-5.6"
                fill="none"
                stroke="currentColor"
                stroke-width="1.3"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </svg>
          </button>
          <button
            type="button"
            class="toolbar-button icon-button compact-icon"
            aria-label="Выбрать похожие"
            title="Выбрать похожие объекты"
            @click="selectSimilarCommand"
          >
            <svg
              viewBox="0 0 16 16"
              aria-hidden="true"
            >
              <circle
                cx="5"
                cy="5"
                r="2"
                fill="none"
                stroke="currentColor"
                stroke-width="1.3"
              />
              <circle
                cx="11"
                cy="11"
                r="2"
                fill="none"
                stroke="currentColor"
                stroke-width="1.3"
              />
              <path
                d="M9.5 4.5h3v3M3.5 9.5v3h3"
                fill="none"
                stroke="currentColor"
                stroke-width="1.3"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </svg>
          </button>
          <button
            v-if="canUnionShapes(selected)"
            type="button"
            class="toolbar-button compact with-icon"
            title="Объединить перекрывающиеся фигуры и дорожки в один контур"
            @click="unionSelection"
          >
            <svg
              viewBox="0 0 16 16"
              aria-hidden="true"
            >
              <path
                d="M2.5 3.5h7v3h4v7h-7v-3h-4z"
                fill="none"
                stroke="currentColor"
                stroke-width="1.3"
                stroke-linejoin="round"
              />
            </svg>
            <span>Объединить выбранные</span>
          </button>
        </template>
        <template v-else>
          <span
            v-if="plotSelected"
            class="options-hint"
          >
            Выбран участок
          </span>
        </template>
      </template>
    </div>

    <div class="options-group options-right">
      <button
        v-if="userGuides.length"
        type="button"
        class="toolbar-button compact"
        @click="userGuides = []"
      >
        Очистить направляющие ({{ userGuides.length }})
      </button>
      <label
        v-if="project"
        class="view-option"
        title="Контроль нормативных отступов от границ участка (СП 53.13330)"
      ><input
        :checked="setbackSettings.enabled"
        type="checkbox"
        @change="toggleSetbacks(($event.target as HTMLInputElement).checked)"
      > Отступы<span
        v-if="setbackEvaluation.enabled && setbackEvaluation.violations.length"
        class="setback-badge"
      >{{ setbackEvaluation.violations.length }}</span></label>
      <label
        v-if="project"
        class="view-option"
      ><input
        v-model="showTransformControls"
        type="checkbox"
      > Рамка трансформации</label>
      <label
        v-if="project"
        class="view-option"
      ><input
        v-model="showEdgeLengths"
        type="checkbox"
      > Подсказки длин сторон</label>
      <label class="view-option"><input
        v-model="grid"
        type="checkbox"
      > Сетка</label>
      <label
        class="view-option"
        :title="`Привязка к сетке и объектам (удерживайте ${formatShortcut('Shift')} при перемещении для переключения, ${formatShortcut('Alt')} для отключения)`"
      ><input
        v-model="snapping"
        type="checkbox"
      > Привязка</label>
      <label class="option-inline">
        Шаг
        <select v-model.number="snapStep">
          <option :value="100">0,1 м</option>
          <option :value="250">0,25 м</option>
          <option :value="500">0,5 м</option>
          <option :value="1000">1 м</option>
        </select>
      </label>
    </div>
  </div>

  <main
    class="studio-workspace"
    :style="workspaceStyle"
  >
    <ToolsRail
      v-if="project"
      :active="activeRailTool"
      :draw-tool="lastDrawShape"
      :flyout="flyout"
      :samples="project.samples"
      :has-project="!!project"
      :drawing-available="drawingAvailable"
      :contour-available="contourAvailable"
      :topology-available="topologyAvailable"
      :notes-writable="notesWritable"
      @select="selectTool"
      @contour="editContourContextual"
      @draw="toggleDrawTool"
      @pick-draw="(shape) => startDrawing(shape, false)"
      @split="startCanvasSplit"
      @merge="startCanvasMerge"
      @catalog="toggleCatalogFlyout"
      @choose-sample="chooseSample"
      @remove-sample="removeSample"
      @rename-sample="renameSample"
      @drag-end="flyout = null"
      @dimension="startNote('dimension')"
      @text="startNote('text')"
      @measure="toggleMeasure"
      @pan="panMode = !panMode"
    />

    <PlotCanvas
      ref="canvasRef"
      :key="plot.id"
      :plot="plot"
      :preview="!project && !tool"
      :shapes="visibleShapes"
      :selected="selectedIds"
      :selectable="selectableIds"
      :show-plot="siteLayer?.visible !== false && (!!project || !tool)"
      :site-editable="siteEditable"
      :plot-selected="plotSelected"
      :tool="tool ?? (topologyMode === 'split' && cut.length < (splitKind === 'arc' ? 3 : 2) ? (splitKind === 'arc' ? 'arc' : 'line') : undefined)"
      :draft="topologyMode === 'split' ? cut : draftPoints"
      :topology-preview="contourPreviews"
      :seams="seams"
      :canvas-seams="displayedSeams"
      :active-seam="activeSeam"
      :active-seam-entry="activeSeamEntry"
      :active-pair-different-style="activePairDifferentStyle"
      :appearance="appearance"
      :pair-names="pairNames"
      :contour-mode="!!topologyMode && topologyMode !== 'merge-canvas'"
      :merge-mode="topologyMode === 'merge-canvas'"
      :split-ready="topologyMode === 'split' && topologyPreview.length > 0"
      :active-contour="activeContour"
      :edit-vertices="editVertices"
      :selected-vertex="selectedVertex"
      :placement="pendingSample"
      :invalid-edges="draftIssue?.edges ?? []"
      :annotations="visibleNotes"
      :notes-visible="project ? notesLayerVisible(project) : false"
      :picked-marks="notePoints"
      :annotating="annotationMode"
      :notes-editable="notesWritable"
      :grid="grid"
      :snapping="snapping"
      :free="false"
      :snap-step="snapStep"
      :angle-lock="angleLock"
      :length-snap="lengthSnap"
      :show-transform-controls="showTransformControls"
      :pan-mode="panMode"
      :plot-style="project ? effectivePlotStyle : undefined"
      :backdrop="project?.backdrop"
      :eyedropper="eyedropperActive"
      :north-angle="project?.printSettings.northAngle"
      :scale-denominator="canvasScaleDenominator"
      :active-group-id="activeGroupId"
      :quick-input="quickInput"
      :measure-mode="measureMode"
      :measure-points="measurePoints"
      :user-guides="userGuides"
      :show-edge-lengths="showEdgeLengths"
      :active-note-id="activeNote?.id"
      :insolation-mode="insolationMode"
      :setback-zones="setbackEvaluation.zones"
      :violating-ids="setbackEvaluation.violations.map((item) => item.objectId)"
      @set-insolation="insolationMode = $event"
      @measure-point="measurePoints = [...measurePoints, $event]"
      @add-guide="addGuide"
      @move-guide="moveGuide"
      @remove-guide="removeGuide"
      @update:pan-mode="panMode = $event"
      @pick-style="applyPickedStyle"
      @rotate-north="rotateNorth"
      @enter-group="enterGroupCommand"
      @context-menu="openContextMenu"
      @placement="addSample"
      @annotation-point="notes.point"
      @annotation-select="openNote"
      @annotation-cancel="notes.stop(); liveLabelPreview = undefined"
      @label-preview="liveLabelPreview = $event"
      @move-annotation="notes.moveAnnotation"
      @rotate-annotation="notes.rotateAnnotation"
      @update-object-label="updateObjectLabel"
      @bend="previewBend"
      @cancel-bend="geometryPreview = undefined"
      @round-corner="previewRoundCorner"
      @cancel-round="geometryPreview = undefined"
      @insert-vertex="insertEdgeVertex"
      @seam="activeSeam = $event"
      @pick-seam="topology.pickCanvasSeam"
      @split-line="topology.setCutLine"
      @apply-topology="topology.commit"
      @cancel-topology="setTopologyMode()"
      @set-appearance="appearance = $event"
      @select="selectObjectCommand"
      @select-frame="selectFrameCommand"
      @select-plot="selectPlotCommand"
      @edit-plot-contour="editPlot"
      @edit-shape-contour="editShapeContour"
      @translate="scene.move"
      @resize-shapes="applyResizedShapes"
      @resize-plot="applyResizedPlot"
      @rotate-selection="(ids, angle) => scene.move(ids, { x: 0, y: 0 }, angle)"
      @point="placePoint"
      @close-contour="finishDrawing"
      @vertex="selectedVertex = $event"
      @move-vertex="changeVertex"
      @cursor-move="cursorWorld = $event"
    >
      <template #status>
        <span
          class="status-metrics"
          title="Площадь и периметр участка"
        >
          S: {{ formatMeasurement(metrics.areaM2) }} м² · P: {{ formatMetres(metrics.perimeterMm) }}
        </span>
      </template>
    </PlotCanvas>

    <aside
      class="right-dock"
      :aria-label="project ? 'Свойства участка' : 'Новый участок'"
    >
      <div
        v-if="project"
        class="dock-resize-handle"
        role="separator"
        aria-orientation="vertical"
        aria-label="Ширина правой панели"
        title="Потяните для изменения ширины панели"
        @pointerdown="startDockResize"
      />
      <template v-if="!project">
        <div class="dock-upper start-panel">
          <div class="inspector-heading">
            <h1>Новый участок</h1>
            <p>Задайте размеры прямоугольной границы или начертите участок по точкам.</p>
          </div>
          <PlotSizeForm
            v-if="showSizeForm && plot.kind === 'rectangle'"
            key="new"
            :width-mm="initialSize.widthMm"
            :length-mm="initialSize.lengthMm"
            :creating="true"
            @preview="(widthMm, lengthMm) => draftSize = { widthMm, lengthMm }"
            @apply="applySize"
          />
          <div
            v-if="!tool"
            class="drawing-actions"
          >
            <button
              class="toolbar-button"
              type="button"
              @click="startDrawing('boundary')"
            >
              Начертить по точкам
            </button>
          </div>
          <section
            v-if="tool"
            class="drawing-actions"
            aria-label="Построение"
          >
            <p>{{ drawingHelp }}</p>
            <CoordinateForm
              :from="draft.at(-1)"
              :points="draft"
              @submit="placePoint"
            />
            <label
              v-if="draft.length > 0"
              class="field"
            >
              Исправить точку
              <select v-model="draftSelection">
                <option :value="undefined">Выберите вершину</option>
                <option
                  v-for="(_, index) in draft"
                  :key="index"
                  :value="index"
                >Вершина {{ index + 1 }}</option>
              </select>
            </label>
            <CoordinateForm
              v-if="draftSelection !== undefined && draft[draftSelection]"
              :position="draft[draftSelection]"
              editing
              @submit="correctDraft"
            />
            <button
              type="button"
              class="primary-button"
              :disabled="draft.length < 3"
              @click="finishDrawing"
            >
              Замкнуть контур
            </button>
            <button
              v-if="draft.length"
              type="button"
              class="toolbar-button"
              @click="trimPoint"
            >
              Убрать последнюю точку
            </button>
            <button
              type="button"
              class="toolbar-button"
              @click="stopDrawing"
            >
              Отменить построение
            </button>
          </section>
          <p
            v-if="drawingError || (tool && draftIssue && draftIssue.edges.length)"
            class="field-error open-error"
            role="alert"
          >
            {{ drawingError || draftIssue?.message }}
          </p>
          <template v-if="!tool && savedProjects.length">
            <hr class="start-divider">
            <section
              class="recent-projects"
              aria-label="Недавние проекты"
            >
              <h2 class="dock-section-title">
                Недавние проекты
              </h2>
              <ul class="recent-projects-list">
                <li
                  v-for="item in recentProjects"
                  :key="item.document.id"
                >
                  <button
                    class="recent-project-card"
                    type="button"
                    :aria-label="`Продолжить: ${item.document.title || 'Без названия'}`"
                    @click="openSavedProject(item.document.id)"
                  >
                    <img
                      class="project-thumb"
                      :src="projectThumbnail(item)"
                      alt=""
                      width="64"
                      height="46"
                    >
                    <span class="recent-project-body">
                      <span class="recent-project-title">{{ item.document.title || 'Без названия' }}</span>
                      <span class="recent-project-meta">
                        <span>{{ formatMeasurement(shapeMetrics(item.document.plot).areaM2) }} м² · {{ item.document.shapes.length }} об.</span>
                        <span v-if="item.updatedAt">{{ recentDateFormat.format(item.updatedAt) }}</span>
                      </span>
                    </span>
                  </button>
                </li>
              </ul>
              <button
                v-if="savedProjects.length > 1"
                class="toolbar-button recent-all-button"
                type="button"
                @click="showProjects = true"
              >
                Все локальные проекты ({{ savedProjects.length }})
              </button>
            </section>
          </template>
          <p
            v-if="openError"
            class="field-error open-error"
            role="alert"
          >
            {{ openError }}
          </p>
        </div>
      </template>

      <template v-else>
        <div class="dock-panel-header">
          <span>Свойства</span>
        </div>

        <div class="dock-upper">
          <AnnotationEditor
            v-if="annotationMode"
            :key="activeNote?.id ?? annotationMode"
            :mode="annotationMode"
            :existing="activeNote"
            :points="notePoints"
            :next-point="nextNotePoint"
            :leader="noteLeader"
            :live-preview="liveLabelPreview?.kind === 'note' && liveLabelPreview.id === activeNote?.id ? liveLabelPreview : undefined"
            @choose="nextNotePoint = $event"
            @leader="noteLeader = $event"
            @point="notes.point"
            @apply="notes.applyNote"
            @update-text="notes.updateTextNote"
            @cancel="notes.stop(); liveLabelPreview = undefined"
            @remove="notes.remove(); liveLabelPreview = undefined"
          />
          <section
            v-else-if="pendingSample"
            class="drawing-actions"
            aria-label="Размещение объекта"
          >
            <h2 class="panel-heading">
              {{ pendingSample.name }}
            </h2>
            <p>Задайте габариты до установки и щёлкните место на холсте.</p>
            <ObjectSizing
              :object="pendingSample"
              live
              @apply="pendingSample = $event"
            />
            <details>
              <summary>Точные координаты центра</summary>
              <CoordinateForm @submit="addSample" />
            </details>
            <button
              v-if="pendingSample.family === 'path'"
              type="button"
              class="toolbar-button"
              @click="startDrawing('path')"
            >
              Начертить ось дорожки
            </button>
            <p
              v-if="placementError"
              class="field-error"
              role="alert"
            >
              {{ placementError }}
            </p>
            <button
              type="button"
              class="toolbar-button"
              @click="stopDrawing"
            >
              Отменить размещение
            </button>
          </section>
          <section
            v-else-if="tool"
            class="drawing-actions"
            aria-label="Построение"
          >
            <h2 class="panel-heading">
              Построение
            </h2>
            <p>{{ drawingHelp }}</p>
            <CoordinateForm
              :from="draft.at(-1)"
              :points="draft"
              @submit="placePoint"
            />
            <label
              v-if="draft.length > 0"
              class="field"
            >
              Исправить точку
              <select v-model="draftSelection">
                <option :value="undefined">Выберите вершину</option>
                <option
                  v-for="(_, index) in draft"
                  :key="index"
                  :value="index"
                >Вершина {{ index + 1 }}</option>
              </select>
            </label>
            <CoordinateForm
              v-if="draftSelection !== undefined && draft[draftSelection]"
              :position="draft[draftSelection]"
              editing
              @submit="correctDraft"
            />
          </section>
          <template v-else-if="topologyMode">
            <ContourPanel
              :mode="topologyMode === 'merge-canvas' ? 'merge' : topologyMode"
              :split-kind="splitKind"
              :objects="pairObjects.length ? [...pairObjects] : selected"
              :cut="cut"
              :seams="seams"
              :active-seam="activeSeam"
              :appearance="appearance"
              :can-apply="topologyPreview.length > 0"
              :error="topologyError"
              @mode="setTopologyMode"
              @split-kind="topology.setSplitKind"
              @point="topology.point"
              @seam="activeSeam = $event"
              @appearance="appearance = $event"
              @apply="topology.commit"
            />
            <ContourDetails
              v-if="activeContour"
              :contour="activeContour"
              :selected="selectedVertex"
              @select="selectedVertex = $event"
              @move="changeVertex"
              @preview="geometryPreview = $event"
              @apply="applyContour"
            />
          </template>
          <template v-else-if="editingPlot">
            <section
              class="drawing-actions"
              aria-label="Контур участка"
            >
              <h2 class="panel-heading">
                Контур участка
              </h2>
              <p>Выберите вершину и перетащите её, щёлкните по ребру для новой точки или потяните ручку скругления.</p>
            </section>
            <dl
              class="metrics"
              aria-live="polite"
            >
              <div>
                <dt>Площадь</dt>
                <dd>{{ formatMeasurement(metrics.areaM2) }} м²</dd>
              </div>
              <div>
                <dt>Периметр</dt>
                <dd>{{ formatMetres(metrics.perimeterMm) }}</dd>
              </div>
            </dl>
            <ContourDetails
              v-if="activeContour"
              :contour="activeContour"
              :selected="selectedVertex"
              @select="selectedVertex = $event"
              @move="changeVertex"
              @preview="geometryPreview = $event"
              @apply="applyContour"
            />
          </template>
          <ObjectInspector
            v-else-if="selected.length"
            :objects="selected"
            :layers="project.layers"
            :notes-writable="notesWritable"
            :live-label-preview="liveLabelPreview?.kind === 'object' ? liveLabelPreview : undefined"
            @update="scene.edit"
            @transform="(delta, angle) => scene.move(selectedIds, delta, angle)"
            @replace="replaceObject"
            @sample="storeSample"
            @contour="setTopologyMode('inspect')"
            @rectify="rectifySelection"
            @union="unionSelection"
            @split-by-shape="splitByShapeSelection"
            @boolean="booleanSelection"
            @array="addArray"
            @offset="offsetSelection"
          />
          <div
            v-else
            class="drawing-actions site-inspector"
          >
            <div class="inspector-heading">
              <h1>Участок</h1>
            </div>
            <PlotSizeForm
              v-if="showSizeForm && plot.kind === 'rectangle'"
              :key="project.id"
              :width-mm="plot.widthMm"
              :length-mm="plot.lengthMm"
              :creating="false"
              @apply="applySize"
            />
            <dl
              class="metrics"
              aria-live="polite"
            >
              <div>
                <dt>Площадь</dt>
                <dd>{{ formatMeasurement(metrics.areaM2) }} м²</dd>
              </div>
              <div>
                <dt>Периметр</dt>
                <dd>{{ formatMetres(metrics.perimeterMm) }}</dd>
              </div>
            </dl>
            <PlotStylePanel
              v-if="siteEditable"
              :style="effectivePlotStyle"
              :customized="!!project.plotStyle"
              @update="updatePlotStyle"
              @reset="resetPlotStyle"
            />
            <BackdropPanel
              v-if="project && siteEditable"
              :image="project.backdrop"
              :plot="project.plot"
              @update="updateBackdrop"
            />
            <details
              class="inspector-section"
              :open="setbackSettings.enabled"
            >
              <summary>Контроль отступов (СП 53.13330)</summary>
              <div class="inspector-section-body">
                <label class="view-option">
                  <input
                    :checked="setbackSettings.enabled"
                    type="checkbox"
                    @change="toggleSetbacks(($event.target as HTMLInputElement).checked)"
                  >
                  Показывать охранные зоны и нарушения
                </label>
                <div class="setback-fields">
                  <label class="field">
                    Дом, м
                    <input
                      :value="formatMetreInput(setbackSettings.houseMm)"
                      inputmode="decimal"
                      @change="updateSetbackDistance('houseMm', ($event.target as HTMLInputElement).value)"
                    >
                  </label>
                  <label class="field">
                    Хозпостройки, м
                    <input
                      :value="formatMetreInput(setbackSettings.outbuildingMm)"
                      inputmode="decimal"
                      @change="updateSetbackDistance('outbuildingMm', ($event.target as HTMLInputElement).value)"
                    >
                  </label>
                  <label class="field">
                    Деревья, м
                    <input
                      :value="formatMetreInput(setbackSettings.treeMm)"
                      inputmode="decimal"
                      @change="updateSetbackDistance('treeMm', ($event.target as HTMLInputElement).value)"
                    >
                  </label>
                  <label class="field">
                    Кустарники, м
                    <input
                      :value="formatMetreInput(setbackSettings.shrubMm)"
                      inputmode="decimal"
                      @change="updateSetbackDistance('shrubMm', ($event.target as HTMLInputElement).value)"
                    >
                  </label>
                </div>
                <template v-if="setbackEvaluation.enabled">
                  <p
                    v-if="!setbackEvaluation.violations.length"
                    class="setback-ok"
                  >
                    Нарушений отступов не обнаружено.
                  </p>
                  <div
                    v-else
                    class="setback-violations-list"
                  >
                    <div class="setback-violations-title">
                      Нарушения отступов ({{ setbackEvaluation.violations.length }})
                    </div>
                    <button
                      v-for="item in setbackEvaluation.violations"
                      :key="item.objectId"
                      type="button"
                      class="setback-violation-item"
                      @click="focusSetbackViolation(item.objectId)"
                    >
                      <span>{{ item.name }}</span>
                      <span class="setback-violation-meta">
                        {{ formatMetres(item.actualMm) }} &lt; {{ formatMetres(item.requiredMm) }}
                      </span>
                    </button>
                  </div>
                </template>
              </div>
            </details>
            <details
              v-if="siteEditable"
              class="inspector-section"
            >
              <summary>Отступ от границы участка</summary>
              <div class="inspector-section-body">
                <label class="field">
                  Расстояние, м
                  <input
                    v-model="plotOffsetDistance"
                    inputmode="decimal"
                  >
                </label>
                <div class="inline-actions">
                  <button
                    type="button"
                    class="toolbar-button"
                    @click="offsetPlotCommand(-1)"
                  >
                    Внутрь
                  </button>
                  <button
                    type="button"
                    class="toolbar-button"
                    @click="offsetPlotCommand(1)"
                  >
                    Наружу
                  </button>
                </div>
              </div>
            </details>
          </div>

          <p
            v-if="drawingError || (tool && draftIssue && draftIssue.edges.length)"
            class="field-error open-error"
            role="alert"
          >
            {{ drawingError || draftIssue?.message }}
          </p>
          <p
            v-if="openError"
            class="field-error open-error"
            role="alert"
          >
            {{ openError }}
          </p>
        </div>

        <div
          class="dock-split-handle"
          role="separator"
          aria-orientation="horizontal"
          aria-label="Разделитель свойств и слоёв"
          title="Потяните для изменения высоты панели слоёв"
          @pointerdown="startLayersResize"
        />

        <div class="dock-panel-header">
          <span>Слои</span>
        </div>

        <div
          class="dock-lower"
          :style="{ height: `${layersHeight}px` }"
        >
          <ViewPresets
            :project="project"
            @change="applyDocument"
          />
          <LayerPanel
            ref="layerPanelRef"
            :layers="project.layers"
            :groups="project.groups"
            :objects="project.shapes"
            :annotations="project.annotations"
            :selection="selectedIds"
            :active-group-id="activeGroupId"
            :active-note-id="activeNote?.id"
            :plot-selected="plotSelected"
            :site-editable="siteEditable"
            :notes-writable="notesWritable"
            @toggle="scene.toggleLayer"
            @toggle-group="scene.toggleGroup"
            @toggle-object="scene.toggleObject"
            @toggle-annotation="notes.toggleAnnotation"
            @select="selectObjectCommand"
            @select-group="selectGroupCommand"
            @enter-group="enterGroupCommand"
            @select-plot="selectPlotFromLayers"
            @edit-plot="editPlot"
            @select-note="openNote"
            @group-selection="groupSelectionCommand()"
            @ungroup-selection="ungroupSelectionCommand"
            @rename-group="scene.renameGroup"
            @rename-object="scene.renameObject"
            @move-object="scene.moveObjectTo"
            @move-annotation-group="notes.setAnnotationGroup"
            @context-menu="openContextMenu"
          />
        </div>
      </template>
    </aside>
  </main>

  <ContextMenu
    v-if="contextMenu && contextMenuItems.length"
    :x="contextMenu.x"
    :y="contextMenu.y"
    :items="contextMenuItems"
    @select="runContextAction"
    @close="contextMenu = undefined"
  />

  <div
    v-if="fileDropActive"
    class="file-drop-overlay"
    role="status"
    aria-live="polite"
  >
    <div class="file-drop-card">
      Отпустите файл проекта (.landplan / .json), чтобы открыть
    </div>
  </div>

  <div
    v-if="toast"
    class="studio-toast"
    role="status"
    aria-live="polite"
  >
    {{ toast }}
  </div>

  <BalanceDialog
    v-if="showBalance && project"
    :project="project"
    @close="showBalance = false"
  />

  <ProjectsDialog
    v-if="showProjects"
    :projects="savedProjects"
    :current-id="project?.id"
    @close="showProjects = false"
    @open="openSavedProject"
    @create="closeToStart"
    @remove="removeSavedProject"
  />

  <ShortcutsDialog
    v-if="showShortcuts"
    @close="showShortcuts = false"
  />

  <ExportDialog
    v-if="showExport && project"
    :project="project"
    :viewport="canvasRef?.viewBounds()"
    @close="showExport = false"
  />
  <PrintPanel
    v-if="printing && project && printDraft"
    :project="project"
    :settings="printDraft"
    @settings="printDraft = $event"
    @close="closePrint"
  />
</template>
