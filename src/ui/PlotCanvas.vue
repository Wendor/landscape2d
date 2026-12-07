<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, shallowReactive, useId, watch } from 'vue'
import { classifyWheelAction, fitCamera, fitSelectionCamera, screenToWorld, worldToScreen, zoomAt } from '../editor/camera'
import type { Camera, Viewport, WheelGestureState } from '../editor/camera'
import type { Annotation, DimensionAnchor, TextFontFamily } from '../domain/annotations'
import { dimensionGeometry, shiftAnnotation } from '../domain/annotations'
import type { RasterBackdrop } from '../domain/backdrop'
import {
  computeShadowPolygon, computeSunArc, computeSunRays, insolationPresets,
  objectShadowHeightMm, sunGeometry,
} from '../domain/insolation'
import type { InsolationMode } from '../domain/insolation'
import type { PlotStyle } from '../domain/project'
import type { SetbackZone } from '../geometry/setbacks'
import AnnotationLayer from './AnnotationLayer.vue'
import { objectBounds } from '../domain/scene'
import type { SceneObject, ShapeStyle } from '../domain/scene'
import { formatShortcut } from '../editor/shortcuts'
import type { DrawingTool, Line, Plot, Point, Polygon, Rectangle, Vertex } from '../domain/shapes'
import { formatMetres } from '../domain/units'
import { arcFromBend } from '../geometry/arcs'
import type { SharedBoundary, SharedSeamEntry } from '../geometry/topology'
import type { Bounds } from '../geometry/primitives'
import {
  boundsOf, cross, crossesOrTouches, distance, projectToEdge,
  rotatePoint, shapeBounds, shapeEdges, shapeVertices,
} from '../geometry/primitives'
import {
  annotationLabelBounds, annotationLabelSize, automaticLabelSize, createLabelPlacement,
  edgeLabels, labelFontStack, objectLabelPoint, placeEdgeLabel, placeObjectLabels,
} from '../render/annotationLayout'
import { cornerLimit } from '../geometry/contourEditing'
import { previewSample } from '../catalog/catalog'
import { chooseSnap, constrainAngle, quantize, snapObjectDelta } from '../editor/snapping'
import type { SnapGuide, UserGuide } from '../editor/snapping'
import { computeRotationDelta, resizeRectangle, scaleObjectsByHandle } from '../editor/transform'
import type { TransformHandle } from '../editor/transform'
import { plotClearances } from '../editor/smartSpacing'
import { findTopShapeAtPoint, selectionBounds, transformObject } from '../editor/selection'
import CanvasRulers from './CanvasRulers.vue'
import DrawingGrid from './DrawingGrid.vue'
import ShapeMark from './ShapeMark.vue'
import ShapePattern from './ShapePattern.vue'
import TransformBox from './TransformBox.vue'

const props = defineProps<{
  plot: Plot
  shapes: readonly SceneObject[]
  selected: readonly string[]
  selectable: ReadonlySet<string>
  showPlot: boolean
  siteEditable: boolean
  plotSelected: boolean
  topologyPreview: readonly SceneObject[]
  seams: readonly SharedBoundary[]
  canvasSeams?: readonly SharedSeamEntry[]
  activeSeam?: number
  activeSeamEntry?: SharedSeamEntry
  activePairDifferentStyle?: boolean
  appearance?: 'first' | 'second'
  pairNames?: readonly [string, string]
  contourMode: boolean
  mergeMode?: boolean
  splitReady?: boolean
  placement?: SceneObject
  annotations: readonly Annotation[]
  pickedMarks: readonly DimensionAnchor[]
  annotating?: Annotation['kind']
  notesEditable: boolean
  notesVisible: boolean
  preview: boolean
  tool?: DrawingTool | 'boundary'
  draft: readonly Point[]
  activeContour?: Polygon | Line
  editVertices: readonly Vertex[]
  selectedVertex?: string
  invalidEdges: readonly number[]
  grid: boolean
  snapping: boolean
  free?: boolean
  snapStep: number
  angleLock: boolean
  lengthSnap: boolean
  showTransformControls: boolean
  panMode: boolean
  plotStyle?: PlotStyle
  backdrop?: RasterBackdrop
  eyedropper?: boolean
  northAngle?: number
  scaleDenominator?: number
  activeGroupId?: string
  quickInput?: string
  measureMode?: boolean
  measurePoints?: readonly Point[]
  userGuides?: readonly UserGuide[]
  showEdgeLengths?: boolean
  activeNoteId?: string
  insolationMode?: InsolationMode
  setbackZones?: readonly SetbackZone[]
  violatingIds?: readonly string[]
}>()

const emit = defineEmits<{
  point: [position: Point]
  closeContour: []
  vertex: [id: string]
  moveVertex: [id: string, point: Point]
  insertVertex: [edgeId: string, point: Point]
  roundCorner: [vertexId: string, radiusMm: number, done: boolean]
  cancelRound: []
  select: [id: string | undefined, add: boolean]
  selectFrame: [bounds: Bounds, add: boolean]
  selectPlot: [selected: boolean]
  editPlotContour: []
  editShapeContour: [id: string]
  translate: [ids: readonly string[], delta: Point]
  resizeShapes: [shapes: SceneObject[]]
  resizePlot: [plot: Rectangle]
  rotateSelection: [ids: readonly string[], angle: number]
  moveAnnotation: [id: string, delta: Point, part: 'body' | 'leader' | 'offset']
  rotateAnnotation: [id: string, angle: number]
  updateObjectLabel: [id: string, layout: NonNullable<SceneObject['labelLayout']>]
  seam: [index: number]
  pickSeam: [entry: SharedSeamEntry, autoMerge: boolean]
  splitLine: [from: Point, to: Point]
  applyTopology: []
  cancelTopology: []
  setAppearance: [value: 'first' | 'second']
  bend: [id: string, bend: number, done: boolean]
  cancelBend: []
  placement: [point: Point]
  annotationPoint: [point: DimensionAnchor]
  annotationSelect: [id: string]
  annotationCancel: []
  labelPreview: [preview: { kind: 'note'; id: string; position: Point; angle: number } | { kind: 'object'; id: string; offset: Point; angle: number } | undefined]
  cursorMove: [world?: Point]
  pickStyle: [id: string]
  rotateNorth: [angle: number]
  setInsolation: [mode: InsolationMode]
  enterGroup: [groupId: string]
  contextMenu: [payload: { x: number; y: number; target: 'shape' | 'canvas'; id?: string; worldPoint?: Point }]
  measurePoint: [point: Point]
  addGuide: [guide: UserGuide]
  moveGuide: [id: string, value: number]
  removeGuide: [id: string]
  'update:panMode': [value: boolean]
}>()

const field = ref<HTMLElement>()
const canvasSurface = ref<HTMLElement>()
const compassRef = ref<HTMLElement>()
const compassButtonRef = ref<HTMLButtonElement>()
const zoomPickerRef = ref<HTMLElement>()
const zoomInputRef = ref<HTMLInputElement>()
const viewport = ref<Viewport>({ width: 0, height: 0 })
const zoom = ref(1)
const zoomMenuOpen = ref(false)
const zoomDraft = ref('100')
const zoomPresets = [25, 50, 75, 100, 150, 200, 300, 400, 800] as const
const compassMenuOpen = ref(false)
const northDraft = ref('0')
const compassPresets = [
  { label: 'С', angle: 0 },
  { label: 'СВ', angle: 45 },
  { label: 'В', angle: 90 },
  { label: 'ЮВ', angle: 135 },
  { label: 'Ю', angle: 180 },
  { label: 'ЮЗ', angle: 225 },
  { label: 'З', angle: 270 },
  { label: 'СЗ', angle: 315 },
] as const
const northDirections = ['С', 'СВ', 'В', 'ЮВ', 'Ю', 'ЮЗ', 'З', 'СЗ'] as const
const northDeg = computed(() => (((props.northAngle ?? 0) % 360) + 360) % 360)
const northDirectionLabel = computed(() => northDirections[Math.round(northDeg.value / 45) % 8])
const setbackZoneStyle: ShapeStyle = {
  fill: '#f59e0b',
  fillEnabled: false,
  opacity: 0,
  pattern: 'solid',
  stroke: '#d97706',
  strokeMm: 0.4,
  strokeType: 'dashed',
}

const setbackViolationStyle: ShapeStyle = {
  fill: '#ef4444',
  fillEnabled: true,
  opacity: 0.14,
  pattern: 'solid',
  stroke: '#ef4444',
  strokeMm: 0.65,
  strokeType: 'dashed',
}

const violatingShapes = computed(() => {
  if (!props.violatingIds?.length) return []
  const ids = new Set(props.violatingIds)
  return renderedShapes.value.filter((shape) => ids.has(shape.id))
})

const northTextPos = computed(() => {
  const rad = northDeg.value * Math.PI / 180
  return {
    x: 22 + 16.5 * Math.sin(rad),
    y: 22 - 16.5 * Math.cos(rad),
  }
})
const activeInsolation = computed<InsolationMode>(() => props.insolationMode ?? 'off')
const activeInsolationPreset = computed(() =>
  insolationPresets.find((item) => item.id === activeInsolation.value),
)
const insolationOverlay = computed(() => {
  const mode = activeInsolation.value
  if (props.preview || mode === 'off') return undefined
  const plotBox = shapeBounds(activePlot.value)
  const screen = (point: Point) => worldToScreen(stageCamera.value, point)
  if (mode === 'arc') {
    const arc = computeSunArc(plotBox, northDeg.value)
    const arcPts = arc.arcPoints.map(screen)
    const arcPath = arcPts.map((p, index) => `${index === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ')
    const markers = arc.markers.map((marker) => ({
      mode: marker.mode,
      label: marker.label,
      pos: screen(marker.position),
      rayEnd: screen(marker.rayEnd),
    }))
    return { kind: 'arc' as const, arcPath, markers }
  }
  const sun = sunGeometry(northDeg.value, mode)
  const shadows = renderedShapes.value.flatMap((shape) => {
    const heightMm = objectShadowHeightMm(shape)
    if (heightMm <= 0) return []
    const vec = {
      x: sun.shadowDir.x * heightMm * sun.shadowFactor,
      y: sun.shadowDir.y * heightMm * sun.shadowFactor,
    }
    const poly = computeShadowPolygon(shape, vec)
    if (!poly) return []
    return [{
      id: shape.id,
      points: poly.map((p) => {
        const s = screen(p)
        return `${s.x},${s.y}`
      }).join(' '),
    }]
  })
  const rays = computeSunRays(plotBox, sun.sunDir).map((ray) => {
    const from = screen(ray.from)
    const to = screen(ray.to)
    const dx = to.x - from.x
    const dy = to.y - from.y
    const len = Math.hypot(dx, dy) || 1
    const ux = dx / len
    const uy = dy / len
    const px = -uy
    const py = ux
    const arrow = `${to.x},${to.y} ${to.x - ux * 10 + px * 4.5},${to.y - uy * 10 + py * 4.5} ${to.x - ux * 10 - px * 4.5},${to.y - uy * 10 - py * 4.5}`
    return { from, to, arrow }
  })
  return {
    kind: 'time' as const,
    label: sun.label,
    shadows,
    rays,
    sunPos: rays[1]?.from,
  }
})
const camera = ref<Camera>({ scale: 1, offset: { x: 0, y: 0 } })
const committedCamera = ref<Camera>({ scale: 1, offset: { x: 0, y: 0 } })
const patternScope = useId()
let cameraCommitTimer: ReturnType<typeof setTimeout> | undefined
const spaceHeld = ref(false)
const drag = ref<{ id: number; pointer: Point; offset: Point }>()
const pannable = computed(() => props.panMode || spaceHeld.value)

const pointer = ref<{
  point: Point
  kind?: 'anchor' | 'guide' | 'edge' | 'grid' | 'length'
  guides?: SnapGuide[]
  hud?: string
}>()
const cursorWorld = ref<Point>()
const bendDrag = ref<{ id: string; pointer: number; start: Point; amount?: number }>()
const filletDrag = ref<{
  id: string; pointer: number; start: Point; vertex: Point; dir: Point; limit: number; radius?: number
}>()
const pointDrag = ref<{ id: string; pointer: number; start: Point; originWorld: Point; position: Point; moved: boolean }>()
const drawDrag = ref<{
  pointer: number; startScreen: Point; startWorld: Point; currentWorld: Point; shiftKey: boolean; altKey: boolean; moved: boolean
}>()
const drawModifiers = ref({ shiftKey: false, altKey: false })
const mergeDrag = ref<{ pointer: number; from: Point; to: Point; moved: boolean }>()
const selectDrag = ref<{
  pointer: number; from: Point; to: Point; hit?: string; plotHit: boolean; add: boolean
  moving: readonly string[]; delta?: Point; moved: boolean
}>()
const transformDrag = ref<{
  pointer: number
  handle: TransformHandle
  startWorld: Point
  center: Point
  baseShapes: SceneObject[]
  basePlot?: Rectangle
  angle?: number
  previewShapes?: SceneObject[]
  previewPlot?: Rectangle
  hud?: string
}>()
const noteDrag = ref<{
  id: string
  part: 'body' | 'leader' | 'offset'
  pointer: number
  startScreen: Point
  startWorld: Point
  delta: Point
  moved: boolean
}>()
const noteRotateDrag = ref<{
  id: string
  pointer: number
  centerScreen: Point
  startRad: number
  baseAngle: number
  angle: number
  screen: Point
}>()
const objectLabelDrag = ref<
  | { kind: 'move'; id: string; pointer: number; startScreen: Point; startWorld: Point; baseOffset: Point; delta: Point; moved: boolean }
  | { kind: 'rotate'; id: string; pointer: number; centerScreen: Point; startRad: number; baseAngle: number; angle: number; screen: Point }
>()
const edgeHover = ref<{ edgeId: string; point: Point }>()
const guideDrag = ref<{ id?: string; axis: 'x' | 'y'; value: number; screen: Point; inside: boolean }>()
let suppressNextClick = false

function suppressClick() {
  suppressNextClick = true
  window.setTimeout(() => {
    suppressNextClick = false
  }, 0)
}

const marquee = computed(() => selectDrag.value?.moved && !selectDrag.value.moving.length
  ? boundsOf([selectDrag.value.from, selectDrag.value.to]) : undefined)

const targets: Record<string, string> = {
  anchor: 'Вершина/центр',
  guide: 'Направляющая',
  edge: 'Ребро',
  grid: 'Шаг сетки',
  length: 'Длина',
}

const activePlot = computed<Plot>(() => transformDrag.value?.previewPlot ?? props.plot)
const renderedShapes = computed<readonly SceneObject[]>(() => {
  const preview = transformDrag.value?.previewShapes
  if (!preview?.length) return props.shapes
  const map = new Map(preview.map((item) => [item.id, item]))
  return props.shapes.map((shape) => map.get(shape.id) ?? shape)
})

const selectedObjects = computed(() =>
  renderedShapes.value.filter((shape) => props.selected.includes(shape.id)),
)

const visible = computed(() => props.showPlot ? [activePlot.value, ...renderedShapes.value] : [...renderedShapes.value])
const anchors = computed(() => visible.value
  .flatMap(shapeVertices).map((vertex) => ({ id: vertex.id, point: vertex })))
const edges = computed(() => visible.value.flatMap(shapeEdges))
const circles = computed(() => renderedShapes.value.filter((shape) => shape.kind === 'circle'))
const rectangle = computed(() => activePlot.value.kind === 'rectangle' && activePlot.value.angle === 0 ? activePlot.value : null)

const topLeft = computed(() => worldToScreen(camera.value, rectangle.value
  ? { x: rectangle.value.origin.x, y: rectangle.value.origin.y + rectangle.value.lengthMm }
  : { x: 0, y: 0 }))
const rectWidth = computed(() => (rectangle.value?.widthMm ?? 0) * camera.value.scale)
const rectHeight = computed(() => (rectangle.value?.lengthMm ?? 0) * camera.value.scale)
const bottom = computed(() => topLeft.value.y + rectHeight.value)
const right = computed(() => topLeft.value.x + rectWidth.value)
const origin = computed(() => worldToScreen(camera.value, { x: 0, y: 0 }))
const currentScreen = computed(() => pointer.value && worldToScreen(camera.value, pointer.value.point))
const rulerCursor = computed(() =>
  !pannable.value && (props.tool || props.measureMode) && pointer.value
    ? pointer.value.point
    : cursorWorld.value,
)

const plotAppearance = computed<ShapeStyle | undefined>(() => {
  const style = props.plotStyle
  if (!style) return undefined
  return {
    fill: style.fill,
    fillEnabled: style.fillEnabled,
    opacity: style.opacity,
    pattern: style.pattern,
    stroke: style.stroke,
    strokeMm: style.strokeMm,
    strokeType: style.strokeType,
  }
})

const sceneMargin = computed(() => props.preview ? 0 : 256)

const stageCamera = computed<Camera>(() => ({
  scale: committedCamera.value.scale,
  offset: { x: 0, y: 0 },
}))

const stageTransform = computed(() =>
  `translate(${committedCamera.value.offset.x} ${committedCamera.value.offset.y})`,
)

const sceneLayerDelta = computed(() => {
  const ratio = committedCamera.value.scale > 0 ? camera.value.scale / committedCamera.value.scale : 1
  return {
    tx: camera.value.offset.x - committedCamera.value.offset.x * ratio,
    ty: camera.value.offset.y - committedCamera.value.offset.y * ratio,
    ratio,
  }
})

const sceneViewBox = computed(() => {
  const m = sceneMargin.value
  return `${-m} ${-m} ${viewport.value.width + m * 2} ${viewport.value.height + m * 2}`
})

const sceneLayerStyle = computed(() => {
  const m = sceneMargin.value
  const { tx, ty, ratio } = sceneLayerDelta.value
  const transform = Math.abs(ratio - 1) < 1e-6
    ? `translate3d(${tx}px, ${ty}px, 0)`
    : `translate3d(${tx}px, ${ty}px, 0) scale(${ratio})`
  return {
    left: `${-m}px`,
    top: `${-m}px`,
    width: `${viewport.value.width + m * 2}px`,
    height: `${viewport.value.height + m * 2}px`,
    transformOrigin: `${m}px ${m}px`,
    transform,
  }
})

const stagePatternStep = computed(() => Math.max(4, Math.round(600 * committedCamera.value.scale)))

function patternStyleKey(style: ShapeStyle) {
  return `${style.pattern}|${style.fill}|${style.stroke}`
}

const sharedPatterns = computed(() => {
  const entries = new Map<string, { id: string; style: ShapeStyle }>()
  const register = (style?: ShapeStyle) => {
    if (!style || style.fillEnabled === false || style.pattern === 'solid') return
    const key = patternStyleKey(style)
    if (!entries.has(key)) {
      entries.set(key, { id: `${patternScope}-${entries.size}`, style })
    }
  }
  if (props.showPlot) register(plotAppearance.value)
  for (const shape of renderedShapes.value) register(shape.style)
  return entries
})

function stagePatternId(style?: ShapeStyle) {
  if (!style || style.fillEnabled === false || style.pattern === 'solid') return undefined
  return sharedPatterns.value.get(patternStyleKey(style))?.id
}

function boxCorners(start: Point, current: Point, shift: boolean, alt: boolean): [Point, Point] {
  let dx = current.x - start.x
  let dy = current.y - start.y
  if (shift) {
    const side = Math.max(Math.abs(dx), Math.abs(dy))
    dx = (dx >= 0 ? 1 : -1) * side
    dy = (dy >= 0 ? 1 : -1) * side
  }
  const end = { x: start.x + dx, y: start.y + dy }
  if (alt) return [{ x: start.x - dx, y: start.y - dy }, end]
  return [start, end]
}

const activeDraft = computed<readonly Point[]>(() => {
  if (drawDrag.value?.moved && !props.draft.length) return [drawDrag.value.startWorld]
  return props.draft
})

const draftScreen = computed(() => activeDraft.value.map((point) => worldToScreen(camera.value, point)))
const draftPoints = computed(() => [
  ...draftScreen.value, ...(currentScreen.value ? [currentScreen.value] : []),
].map(({ x, y }) => `${x},${y}`).join(' '))

const draftBox = computed(() => {
  const from = activeDraft.value.at(-1)
  const to = pointer.value?.point
  if (!from || !to || (props.tool !== 'rectangle' && props.tool !== 'ellipse')) return undefined
  const shift = drawDrag.value?.moved ? drawDrag.value.shiftKey : drawModifiers.value.shiftKey
  const alt = drawDrag.value?.moved ? drawDrag.value.altKey : false
  return boxCorners(from, to, shift, alt)
})

const draftBoxScreen = computed(() => {
  if (!draftBox.value) return undefined
  const a = worldToScreen(camera.value, draftBox.value[0])
  const b = worldToScreen(camera.value, draftBox.value[1])
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    width: Math.abs(b.x - a.x),
    height: Math.abs(b.y - a.y),
  }
})

const ghost = computed(() => props.placement && pointer.value
  ? previewSample(props.placement, pointer.value.point) : undefined)
const fromScreen = computed(() => draftScreen.value.at(-1))

const draftArc = computed(() => {
  if (props.tool !== 'arc' || activeDraft.value.length !== 2 || !pointer.value?.point) return undefined
  const [a, b] = activeDraft.value
  const chord = distance(a, b)
  if (chord <= 0.1) return undefined
  const bendMm = cross(a, b, pointer.value.point) / chord
  const sa = worldToScreen(camera.value, a)
  const sb = worldToScreen(camera.value, b)
  const arc = Math.abs(bendMm) > 0.1 ? arcFromBend(a, b, bendMm) : undefined
  if (!arc) {
    return { path: `M${sa.x} ${sa.y} L${sb.x} ${sb.y}`, bendMm: 0, radius: undefined }
  }
  const r = arc.radius * camera.value.scale
  return {
    path: `M${sa.x} ${sa.y} A${r} ${r} 0 ${Number(Math.abs(arc.sweep) > Math.PI)} ${Number(arc.sweep < 0)} ${sb.x} ${sb.y}`,
    bendMm,
    radius: arc.radius,
  }
})

const draftLeg = computed(() => {
  const from = activeDraft.value.at(-1)
  const to = pointer.value?.point
  if (!from || !to) return
  if (props.tool === 'arc' && activeDraft.value.length === 2 && draftArc.value) {
    return draftArc.value.radius
      ? `Прогиб ${formatMetres(draftArc.value.bendMm)} · R ${formatMetres(draftArc.value.radius)}`
      : `Хорда ${formatMetres(distance(activeDraft.value[0], activeDraft.value[1]))}`
  }
  if ((props.tool === 'rectangle' || props.tool === 'ellipse') && draftBox.value) {
    const width = Math.abs(draftBox.value[1].x - draftBox.value[0].x)
    const length = Math.abs(draftBox.value[1].y - draftBox.value[0].y)
    return `${formatMetres(width)} × ${formatMetres(length)}`
  }
  if (props.tool === 'circle') {
    return `Ø ${formatMetres(distance(from, to) * 2)}`
  }
  const degrees = (Math.atan2(to.y - from.y, to.x - from.x) * 180 / Math.PI + 360) % 360
  return `${formatMetres(distance(from, to))} · ${degrees.toFixed(0)}°`
})

const hudBadge = computed(() => {
  if (noteRotateDrag.value) {
    return {
      x: Math.max(8, Math.min(viewport.value.width - 140, noteRotateDrag.value.screen.x + 14)),
      y: Math.max(8, Math.min(viewport.value.height - 32, noteRotateDrag.value.screen.y - 16)),
      text: `Поворот: ${Math.round(noteRotateDrag.value.angle)}°`,
    }
  }
  if (objectLabelDrag.value?.kind === 'rotate') {
    return {
      x: Math.max(8, Math.min(viewport.value.width - 140, objectLabelDrag.value.screen.x + 14)),
      y: Math.max(8, Math.min(viewport.value.height - 32, objectLabelDrag.value.screen.y - 16)),
      text: `Поворот: ${Math.round(objectLabelDrag.value.angle)}°`,
    }
  }
  if (objectLabelDrag.value?.kind === 'move' && objectLabelDrag.value.moved) {
    const pos = worldToScreen(camera.value, {
      x: objectLabelDrag.value.startWorld.x + objectLabelDrag.value.delta.x,
      y: objectLabelDrag.value.startWorld.y + objectLabelDrag.value.delta.y,
    })
    return {
      x: Math.max(8, Math.min(viewport.value.width - 140, pos.x + 14)),
      y: Math.max(8, Math.min(viewport.value.height - 32, pos.y - 16)),
      text: `${formatMetres(objectLabelDrag.value.delta.x)}, ${formatMetres(objectLabelDrag.value.delta.y)}`,
    }
  }
  if (guideDrag.value) {
    const g = guideDrag.value
    const label = g.inside
      ? `${g.axis === 'x' ? 'X' : 'Y'} = ${formatMetres(g.value)}`
      : 'Отпустите, чтобы удалить'
    return {
      x: Math.max(8, Math.min(viewport.value.width - 140, g.screen.x + 12)),
      y: Math.max(8, Math.min(viewport.value.height - 32, g.screen.y - 16)),
      text: label,
    }
  }
  if (props.quickInput && props.tool) {
    const anchor = currentScreen.value ?? draftScreen.value.at(-1) ?? { x: 16, y: 40 }
    return { x: anchor.x + 14, y: anchor.y - 16, text: `Ввод: ${props.quickInput} ↵` }
  }
  if (props.measureMode && currentScreen.value && pointer.value) {
    const pts = props.measurePoints ?? []
    if (pts.length) {
      const from = pts[pts.length - 1]
      const to = pointer.value.point
      const segLen = distance(from, to)
      const dx = to.x - from.x
      const dy = to.y - from.y
      const deg = (Math.atan2(dy, dx) * 180 / Math.PI + 360) % 360
      let prevTotal = 0
      for (let i = 1; i < pts.length; i += 1) prevTotal += distance(pts[i - 1], pts[i])
      const total = prevTotal + segLen
      const summary = pts.length > 1 ? ` · Σ ${formatMetres(total)}` : ''
      return {
        x: currentScreen.value.x + 14,
        y: currentScreen.value.y - 16,
        text: `L ${formatMetres(segLen)} · ΔX ${formatMetres(dx)} · ΔY ${formatMetres(dy)} · ${deg.toFixed(0)}°${summary}`,
      }
    }
    return {
      x: currentScreen.value.x + 14,
      y: currentScreen.value.y - 16,
      text: `${formatMetres(pointer.value.point.x)}, ${formatMetres(pointer.value.point.y)}`,
    }
  }
  if (transformDrag.value?.hud && cursorWorld.value) {
    const screen = worldToScreen(camera.value, cursorWorld.value)
    return { x: screen.x + 14, y: screen.y - 16, text: transformDrag.value.hud }
  }
  if (filletDrag.value?.radius !== undefined && cursorWorld.value) {
    const screen = worldToScreen(camera.value, cursorWorld.value)
    return { x: screen.x + 14, y: screen.y - 16, text: `R ${formatMetres(filletDrag.value.radius)}` }
  }
  if (bendDrag.value?.amount !== undefined && cursorWorld.value) {
    const screen = worldToScreen(camera.value, cursorWorld.value)
    return { x: screen.x + 14, y: screen.y - 16, text: `Прогиб ${formatMetres(bendDrag.value.amount)}` }
  }
  if (pointer.value?.hud && currentScreen.value) {
    return { x: currentScreen.value.x + 14, y: currentScreen.value.y - 16, text: pointer.value.hud }
  }
  if (props.tool && currentScreen.value) {
    const coord = `${formatMetres(pointer.value!.point.x)}, ${formatMetres(pointer.value!.point.y)}`
    const parts = [draftLeg.value || coord, pointer.value?.kind ? targets[pointer.value.kind] : '']
    return { x: currentScreen.value.x + 14, y: currentScreen.value.y - 16, text: parts.filter(Boolean).join(' · ') }
  }
  return undefined
})

const transformBoxProps = computed(() => {
  if (
    props.preview || props.tool || props.placement || props.annotating
    || props.editVertices.length || props.contourMode || props.mergeMode
    || !props.showTransformControls
  ) return undefined
  if (selectedObjects.value.length === 1) {
    const item = selectedObjects.value[0]
    if (item.kind === 'rectangle') return { orientedRect: item, rotatable: true }
    return { bounds: shapeBounds(item), rotatable: !item.plant }
  }
  if (selectedObjects.value.length > 1) {
    return { bounds: selectionBounds(selectedObjects.value), rotatable: true }
  }
  if (props.plotSelected && props.siteEditable && activePlot.value.kind === 'rectangle') {
    return { orientedRect: activePlot.value, rotatable: false }
  }
  return undefined
})

const vertexMarks = computed(() => props.editVertices.map((vertex) => ({
  id: vertex.id,
  point: worldToScreen(camera.value, pointDrag.value?.id === vertex.id ? pointDrag.value.position : vertex),
})))

const straightEditEdges = computed(() => {
  const contour = props.activeContour
  if (!contour || props.editVertices.length < 2) return []
  const count = contour.kind === 'line' ? props.editVertices.length - 1 : props.editVertices.length
  return props.editVertices.slice(0, count).flatMap((start, index) => {
    const end = props.editVertices[(index + 1) % props.editVertices.length]
    if (start.bendMm || start.roundMm || end.roundMm) return []
    return [{
      edgeId: start.id,
      start,
      end,
      s1: worldToScreen(camera.value, start),
      s2: worldToScreen(camera.value, end),
    }]
  })
})

const filletWidget = computed(() => {
  const contour = props.activeContour
  if (!contour || contour.kind !== 'polygon' || !props.selectedVertex) return undefined
  const polygon = contour
  const index = polygon.vertices.findIndex(({ id }) => id === props.selectedVertex)
  if (index < 0) return undefined
  const vertex = polygon.vertices[index]
  const prev = polygon.vertices[(index + polygon.vertices.length - 1) % polygon.vertices.length]
  const next = polygon.vertices[(index + 1) % polygon.vertices.length]
  if (vertex.bendMm || prev.bendMm) return undefined
  const limit = cornerLimit(polygon, vertex.id)
  if (limit <= 0) return undefined
  const v1 = { x: prev.x - vertex.x, y: prev.y - vertex.y }
  const v2 = { x: next.x - vertex.x, y: next.y - vertex.y }
  const l1 = Math.hypot(v1.x, v1.y)
  const l2 = Math.hypot(v2.x, v2.y)
  if (!l1 || !l2) return undefined
  const bx = v1.x / l1 + v2.x / l2
  const by = v1.y / l1 + v2.y / l2
  const bLen = Math.hypot(bx, by)
  if (bLen < 1e-5) return undefined
  const dir = { x: bx / bLen, y: by / bLen }
  const currentRadius = filletDrag.value?.id === vertex.id && filletDrag.value.radius !== undefined
    ? filletDrag.value.radius
    : (vertex.roundMm ?? 0)
  const worldOffset = Math.max(18 / camera.value.scale, currentRadius * 0.65)
  const handleWorld = { x: vertex.x + dir.x * worldOffset, y: vertex.y + dir.y * worldOffset }
  return {
    id: vertex.id,
    vertex,
    dir,
    limit,
    screen: worldToScreen(camera.value, handleWorld),
    cornerScreen: worldToScreen(camera.value, vertex),
  }
})

const bendMarks = computed(() => {
  const contour = props.activeContour
  if (!contour || props.editVertices.length < 2) return []
  const count = contour.kind === 'line' ? props.editVertices.length - 1 : props.editVertices.length
  return props.editVertices.slice(0, count).flatMap((start, index) => {
    const end = props.editVertices[(index + 1) % props.editVertices.length]
    if (start.roundMm || end.roundMm) return []
    const chord = distance(start, end)
    if (chord === 0) return []
    const bend = bendDrag.value?.id === start.id ? bendDrag.value.amount ?? start.bendMm ?? 0 : start.bendMm ?? 0
    return [{
      start,
      end,
      center: worldToScreen(camera.value, {
        x: start.x + (end.x - start.x) / 2 - (end.y - start.y) / chord * bend,
        y: start.y + (end.y - start.y) / 2 + (end.x - start.x) / chord * bend,
      }),
    }]
  })
})

const invalidMarks = computed(() => props.invalidEdges.flatMap((index) => {
  const from = draftScreen.value[index]
  const to = draftScreen.value[(index + 1) % draftScreen.value.length]
  return from && to ? [{ from, to, index }] : []
}))

const displayedSeams = computed<Array<{
  key: string
  entry?: SharedSeamEntry
  index?: number
  boundary: SharedBoundary
  points: string
  active: boolean
}>>(() => {
  function seamPolygon(boundary: SharedBoundary) {
    const a = worldToScreen(camera.value, boundary.start)
    const b = worldToScreen(camera.value, boundary.end)
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1
    const nx = -(b.y - a.y) / len * 3.5
    const ny = (b.x - a.x) / len * 3.5
    return `${a.x + nx},${a.y + ny} ${b.x + nx},${b.y + ny} ${b.x - nx},${b.y - ny} ${a.x - nx},${a.y - ny}`
  }

  if (props.mergeMode && props.canvasSeams?.length) {
    return props.canvasSeams.map((entry, index) => ({
      key: `${entry.firstId}-${entry.secondId}-${index}`,
      entry,
      boundary: entry.boundary,
      points: seamPolygon(entry.boundary),
      active: props.activeSeamEntry?.firstId === entry.firstId
        && props.activeSeamEntry.secondId === entry.secondId
        && props.activeSeamEntry.boundary.first === entry.boundary.first,
    }))
  }
  if (props.seams.length) {
    return props.seams.map((boundary, index) => ({
      key: `${boundary.first}-${boundary.second}`,
      index,
      boundary,
      points: seamPolygon(boundary),
      active: props.activeSeam === index,
    }))
  }
  if (props.canvasSeams?.length && !props.contourMode && !props.tool) {
    return props.canvasSeams.map((entry, index) => ({
      key: `sel-${entry.firstId}-${entry.secondId}-${index}`,
      entry,
      boundary: entry.boundary,
      points: seamPolygon(entry.boundary),
      active: false,
    }))
  }
  return []
})

const canvasPopover = computed(() => {
  if (props.contourMode && props.splitReady && (props.draft.length === 2 || props.draft.length === 3)) {
    const mid = props.draft.length === 3
      ? props.draft[2]
      : { x: (props.draft[0].x + props.draft[1].x) / 2, y: (props.draft[0].y + props.draft[1].y) / 2 }
    const screen = worldToScreen(camera.value, mid)
    return {
      kind: 'split' as const,
      x: Math.max(12, Math.min(viewport.value.width - 210, screen.x + 12)),
      y: Math.max(12, Math.min(viewport.value.height - 90, screen.y - 24)),
    }
  }
  if (props.activeSeamEntry && props.topologyPreview.length > 0) {
    const { start, end } = props.activeSeamEntry.boundary
    const mid = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 }
    const screen = worldToScreen(camera.value, mid)
    return {
      kind: 'merge' as const,
      x: Math.max(12, Math.min(viewport.value.width - 240, screen.x + 12)),
      y: Math.max(12, Math.min(viewport.value.height - 130, screen.y - 24)),
    }
  }
  return undefined
})

const measureOverlay = computed(() => {
  if (!props.measureMode) return undefined
  const pts = props.measurePoints ?? []
  if (!pts.length && !pointer.value) return undefined
  const chain = pointer.value && pts.length ? [...pts, pointer.value.point] : [...pts]
  const screenNodes = pts.map((p) => worldToScreen(camera.value, p))
  const segments = chain.slice(0, -1).map((from, index) => {
    const to = chain[index + 1]
    const s1 = worldToScreen(camera.value, from)
    const s2 = worldToScreen(camera.value, to)
    return {
      x1: s1.x,
      y1: s1.y,
      x2: s2.x,
      y2: s2.y,
      midX: (s1.x + s2.x) / 2,
      midY: (s1.y + s2.y) / 2,
      label: formatMetres(distance(from, to)),
    }
  })
  return {
    pointsAttr: chain.map((p) => {
      const s = worldToScreen(camera.value, p)
      return `${s.x},${s.y}`
    }).join(' '),
    screenNodes,
    segments,
  }
})

const smartSpacingMarks = computed(() => {
  const dragging = selectDrag.value
  if (!dragging?.moved || !dragging.delta || !props.showPlot || !selectedObjects.value.length) return []
  const box = selectionBounds(selectedObjects.value)
  const shifted: Bounds = {
    min: { x: box.min.x + dragging.delta.x, y: box.min.y + dragging.delta.y },
    max: { x: box.max.x + dragging.delta.x, y: box.max.y + dragging.delta.y },
  }
  return plotClearances(shifted, activePlot.value).map((item, index) => {
    const s1 = worldToScreen(camera.value, item.from)
    const s2 = worldToScreen(camera.value, item.to)
    return {
      key: `sp-${index}`,
      x1: s1.x,
      y1: s1.y,
      x2: s2.x,
      y2: s2.y,
      midX: (s1.x + s2.x) / 2,
      midY: (s1.y + s2.y) / 2,
      label: formatMetres(item.distanceMm),
    }
  })
})

const guideLines = computed(() => {
  const guides = pointer.value?.guides ?? []
  return guides.map((guide, index) => {
    const p = worldToScreen(camera.value, guide.from)
    if (guide.axis === 'x') {
      return { key: `gx-${index}`, x1: p.x, y1: 0, x2: p.x, y2: viewport.value.height }
    }
    return { key: `gy-${index}`, x1: 0, y1: p.y, x2: viewport.value.width, y2: p.y }
  })
})

const renderedUserGuides = computed(() => {
  const dragging = guideDrag.value
  const list = (props.userGuides ?? []).flatMap((guide) => {
    if (dragging?.id === guide.id) return []
    return [guide]
  })
  if (dragging?.inside) {
    list.push({ id: dragging.id ?? '__draft__', axis: dragging.axis, value: dragging.value })
  }
  return list.map((guide) => {
    const p = worldToScreen(
      camera.value,
      guide.axis === 'x' ? { x: guide.value, y: 0 } : { x: 0, y: guide.value },
    )
    return guide.axis === 'x'
      ? { ...guide, x1: p.x, y1: 0, x2: p.x, y2: viewport.value.height, preview: guide.id === '__draft__' }
      : { ...guide, x1: 0, y1: p.y, x2: viewport.value.width, y2: p.y, preview: guide.id === '__draft__' }
  })
})

const renderedAnnotations = computed(() => {
  const drag = noteDrag.value
  const rot = noteRotateDrag.value
  if (!drag?.moved && !rot) return props.annotations
  return props.annotations.map((note) => {
    let next = note
    if (drag?.moved && next.id === drag.id) next = shiftAnnotation(next, drag.delta, drag.part)
    if (rot && next.id === rot.id && next.kind === 'text') next = { ...next, angle: rot.angle }
    return next
  })
})

let labelContext: CanvasRenderingContext2D | null | undefined
const labelWidths = new Map<string, number>()

function measureLabel(text: string, size: number) {
  const cached = labelWidths.get(text)
  if (cached !== undefined) return cached * size
  if (labelContext === undefined) {
    labelContext = document.createElement('canvas').getContext('2d')
    if (labelContext) labelContext.font = `600 100px ${getComputedStyle(document.documentElement).fontFamily}`
  }
  const units = labelContext ? labelContext.measureText(text).width / 100 : text.length * .8
  if (labelWidths.size >= 1024) labelWidths.clear()
  labelWidths.set(text, units)
  return units * size
}

const automaticLabels = computed(() => {
  const objects: Array<{
    id: string
    x: number
    y: number
    centerY: number
    fontSize: number
    lines: string[]
    angle: number
    width: number
    height: number
    color?: string
    fontFamily?: TextFontFamily
    bold?: boolean
    italic?: boolean
  }> = []
  const edges: Array<{ key: string; x: number; y: number; fontSize: number; text: string }> = []
  if (!props.notesVisible) return { objects, edges }
  const screen = (point: Point) => worldToScreen(stageCamera.value, point)
  const labelDragState = objectLabelDrag.value
  const effectiveShapes = labelDragState
    ? renderedShapes.value.map((shape) => {
        if (shape.id !== labelDragState.id) return shape
        const baseLayout = shape.labelLayout
        const sizeMm = baseLayout?.sizeMm ?? automaticLabelSize
        if (labelDragState.kind === 'move' && labelDragState.moved) {
          return {
            ...shape,
            labelLayout: {
              ...baseLayout,
              sizeMm,
              offset: {
                x: labelDragState.baseOffset.x + labelDragState.delta.x,
                y: labelDragState.baseOffset.y + labelDragState.delta.y,
              },
            },
          }
        }
        if (labelDragState.kind === 'rotate') {
          return {
            ...shape,
            labelLayout: {
              ...baseLayout,
              sizeMm,
              angle: labelDragState.angle,
            },
          }
        }
        return shape
      })
    : renderedShapes.value
  const shapeScreen = (point: Point, id: string) => {
    const gesture = selectDrag.value
    const delta = gesture?.moving.includes(id) ? gesture.delta : undefined
    return screen(delta ? { x: point.x + delta.x, y: point.y + delta.y } : point)
  }
  const textScale = (props.scaleDenominator ?? 200) * stageCamera.value.scale
  const reserve = createLabelPlacement(
    renderedAnnotations.value.map((note) => annotationLabelBounds(note, screen, textScale, measureLabel, true)), measureLabel,
  )

  const fontSize = (shape: SceneObject) => Math.max(8, (shape.labelLayout?.sizeMm ?? automaticLabelSize) * textScale)
  for (const { id, position, size, lines, angle, color, fontFamily, bold, italic } of placeObjectLabels(effectiveShapes, shapeScreen, fontSize, reserve)) {
    const width = Math.max(24, ...lines.map((line) => measureLabel(line, size)))
    const height = Math.max(size, lines.length * size * 1.2)
    objects.push({
      id,
      x: position.x,
      y: position.y - (lines.length - 1) * size * .6,
      centerY: position.y,
      fontSize: size,
      lines,
      angle,
      width,
      height,
      color,
      fontFamily,
      bold,
      italic,
    })
  }

  if (props.tool) return { objects, edges }
  const sources = new Map<string, { shape: Plot | SceneObject | Line; size: number; persistent: boolean }>()
  const add = (shape: Plot | SceneObject | Line, size = 11, persistent = false) =>
    sources.set(shape.id, { shape, size, persistent })
  for (const shape of effectiveShapes) {
    if (shape.showDimensions) add(shape, fontSize(shape), true)
  }
  if (props.showEdgeLengths) {
    if (props.showPlot && !props.preview) add(activePlot.value)
    const focused = props.activeContour ?? (selectedObjects.value.length === 1 ? selectedObjects.value[0] : undefined)
    if (focused && !sources.has(focused.id)) add(focused)
  }
  for (const { shape, size, persistent } of sources.values()) {
    for (const label of edgeLabels(shape)) {
      if (!persistent && label.length * stageCamera.value.scale < Math.max(24, measureLabel(label.text, size))) continue
      const position = placeEdgeLabel(label, (point) => shapeScreen(point, shape.id), size, reserve, persistent)
      if (position) edges.push({ key: label.key, ...position, fontSize: size, text: label.text })
    }
  }
  return { objects, edges }
})

const activeTextNoteBox = computed(() => {
  if (props.preview || props.tool || props.placement || !props.notesEditable || !props.activeNoteId) {
    return undefined
  }
  const note = renderedAnnotations.value.find((item) => item.id === props.activeNoteId && item.kind === 'text')
  if (!note || note.kind !== 'text') return undefined
  const pos = worldToScreen(camera.value, note.position)
  const textScale = (props.scaleDenominator ?? 200) * camera.value.scale
  const size = annotationLabelSize(note, textScale, true)
  const lines = note.text.split('\n')
  const width = Math.max(24, ...lines.map((line) => measureLabel(line, size)))
  const top = pos.y - size
  const bottom = pos.y + ((lines.length - 1) * 1.25 + 0.24) * size
  const x = pos.x - 4
  const y = top - 3
  const w = width + 8
  const h = bottom - top + 6
  const centerScreen = rotatePoint({ x: x + w / 2, y: y + h / 2 }, pos, -note.angle)
  return { id: note.id, angle: note.angle, pos, x, y, w, h, centerScreen }
})

const activeObjectLabelBox = computed(() => {
  if (
    props.preview || props.tool || props.annotating || props.placement
    || !props.notesEditable || !props.notesVisible || props.activeNoteId
    || selectedObjects.value.length !== 1 || !props.selectable.has(selectedObjects.value[0].id)
  ) {
    return undefined
  }
  const shape = selectedObjects.value[0]
  if (!shape.showLabel && !shape.showArea) return undefined
  const item = automaticLabels.value.objects.find((entry) => entry.id === shape.id)
  if (!item) return undefined
  const worldPos = { x: item.x / stageCamera.value.scale, y: -item.centerY / stageCamera.value.scale }
  const screenCenter = worldToScreen(camera.value, worldPos)
  const ratio = camera.value.scale / stageCamera.value.scale
  const w = item.width * ratio + 10
  const h = item.height * ratio + 6
  return {
    id: shape.id,
    shape,
    cx: screenCenter.x,
    cy: screenCenter.y,
    w,
    h,
    angle: item.angle,
  }
})

function commitCamera() {
  committedCamera.value = {
    scale: camera.value.scale,
    offset: { ...camera.value.offset },
  }
}

function scheduleCameraCommit(immediate = false) {
  clearTimeout(cameraCommitTimer)
  const { tx, ty, ratio } = sceneLayerDelta.value
  const limit = Math.max(0, sceneMargin.value - 24)
  if (
    immediate || props.preview || ratio < 0.5 || ratio > 2
    || Math.abs(tx) > limit || Math.abs(ty) > limit
  ) {
    commitCamera()
    return
  }
  cameraCommitTimer = setTimeout(() => {
    commitCamera()
  }, 120)
}

function fit() {
  if (viewport.value.width <= 0 || viewport.value.height <= 0) return
  camera.value = fitCamera(props.plot, viewport.value)
  zoom.value = 1
  scheduleCameraCommit(true)
}

watch(() => props.plot.id, () => fit())
watch(() => [props.tool, props.placement, props.measureMode], () => {
  pointer.value = undefined
  drawDrag.value = undefined
})

let observer: ResizeObserver | undefined
onMounted(() => {
  const element = field.value
  if (!element) return
  observer = new ResizeObserver(([entry]) => {
    const hadSize = viewport.value.width > 0 && viewport.value.height > 0
    viewport.value = { width: entry.contentRect.width, height: entry.contentRect.height }
    if (!hadSize) fit()
    else scheduleCameraCommit(true)
  })
  observer.observe(element)
  window.addEventListener('keydown', onKeyDown)
  window.addEventListener('keyup', onKeyUp)
  window.addEventListener('blur', resetSpace)
  window.addEventListener('pointerdown', onWindowPointerDown, true)
})

onUnmounted(() => {
  observer?.disconnect()
  window.removeEventListener('keydown', onKeyDown)
  window.removeEventListener('keyup', onKeyUp)
  window.removeEventListener('blur', resetSpace)
  window.removeEventListener('pointerdown', onWindowPointerDown, true)
  stopWindowGuideListeners()
  clearTimeout(cameraCommitTimer)
  if (wheelFrame) cancelAnimationFrame(wheelFrame)
  if (panDragFrame) cancelAnimationFrame(panDragFrame)
})

function moveSnapEnabled(event: { altKey: boolean; shiftKey: boolean }): boolean {
  return !props.free && !event.altKey && (props.snapping !== event.shiftKey)
}

function updateGuideFromClient(clientX: number, clientY: number, altKey: boolean, shiftKey: boolean) {
  const current = guideDrag.value
  if (!current || !canvasSurface.value) return
  const bounds = canvasSurface.value.getBoundingClientRect()
  const lx = clientX - bounds.left
  const ly = clientY - bounds.top
  const inside = current.axis === 'x' ? lx >= 0 : ly >= 0
  const world = screenToWorld(camera.value, { x: lx, y: ly })
  const rawValue = current.axis === 'x' ? world.x : world.y
  const step = moveSnapEnabled({ altKey, shiftKey }) ? props.snapStep : 0
  const value = step ? quantize(rawValue, step) : rawValue
  guideDrag.value = { ...current, value, screen: { x: lx, y: ly }, inside }
}

function onWindowGuideMove(event: PointerEvent) {
  updateGuideFromClient(event.clientX, event.clientY, event.altKey, event.shiftKey)
}

function onWindowGuideEnd(event: PointerEvent) {
  const current = guideDrag.value
  stopWindowGuideListeners()
  guideDrag.value = undefined
  if (!current) return
  const bounds = canvasSurface.value?.getBoundingClientRect()
  const lx = bounds ? event.clientX - bounds.left : current.screen.x
  const ly = bounds ? event.clientY - bounds.top : current.screen.y
  const inside = current.axis === 'x' ? lx >= 0 : ly >= 0
  if (inside) {
    if (current.id) emit('moveGuide', current.id, current.value)
    else emit('addGuide', { id: crypto.randomUUID(), axis: current.axis, value: current.value })
  } else if (current.id) {
    emit('removeGuide', current.id)
  }
}

function stopWindowGuideListeners() {
  window.removeEventListener('pointermove', onWindowGuideMove)
  window.removeEventListener('pointerup', onWindowGuideEnd)
  window.removeEventListener('pointercancel', onWindowGuideEnd)
}

function startNewGuide(axis: 'x' | 'y', event: PointerEvent) {
  if (props.preview || !canvasSurface.value || event.button !== 0) return
  guideDrag.value = { axis, value: 0, screen: { x: 0, y: 0 }, inside: false }
  updateGuideFromClient(event.clientX, event.clientY, event.altKey, event.shiftKey)
  window.addEventListener('pointermove', onWindowGuideMove)
  window.addEventListener('pointerup', onWindowGuideEnd)
  window.addEventListener('pointercancel', onWindowGuideEnd)
}

function startExistingGuide(guide: UserGuide, event: PointerEvent) {
  if (pannable.value || props.tool || props.annotating || props.placement || props.measureMode || event.button !== 0) return
  event.stopPropagation()
  guideDrag.value = { id: guide.id, axis: guide.axis, value: guide.value, screen: localPoint(event), inside: true }
  updateGuideFromClient(event.clientX, event.clientY, event.altKey, event.shiftKey)
  window.addEventListener('pointermove', onWindowGuideMove)
  window.addEventListener('pointerup', onWindowGuideEnd)
  window.addEventListener('pointercancel', onWindowGuideEnd)
}

function onWindowPointerDown(event: PointerEvent) {
  const target = event.target
  if (compassMenuOpen.value && !(target instanceof Node && compassRef.value?.contains(target))) {
    compassMenuOpen.value = false
  }
  if (zoomMenuOpen.value && !(target instanceof Node && zoomPickerRef.value?.contains(target))) {
    zoomMenuOpen.value = false
  }
}

function onKeyDown(event: KeyboardEvent) {
  if (event.code === 'Escape' && (compassMenuOpen.value || zoomMenuOpen.value)) {
    compassMenuOpen.value = false
    zoomMenuOpen.value = false
    event.stopPropagation()
    return
  }
  if (props.preview || event.code !== 'Space' || event.defaultPrevented) return
  const target = event.target
  if (target instanceof Element && target.closest(
    'input, textarea, select, button, summary, a[href], [contenteditable]',
  )) return
  event.preventDefault()
  spaceHeld.value = true
}

function onKeyUp(event: KeyboardEvent) {
  if (event.code === 'Space') resetSpace()
}

function resetSpace() {
  spaceHeld.value = false
}

function localPoint(event: MouseEvent): Point {
  const bounds = canvasSurface.value!.getBoundingClientRect()
  return { x: event.clientX - bounds.left, y: event.clientY - bounds.top }
}

function changeZoom(factor: number, anchor = {
  x: viewport.value.width / 2, y: viewport.value.height / 2,
}) {
  const next = Math.min(20, Math.max(0.1, zoom.value * factor))
  camera.value = zoomAt(camera.value, anchor, next / zoom.value)
  zoom.value = next
  scheduleCameraCommit()
}

function setZoom(targetZoom: number) {
  const clamped = Math.min(20, Math.max(0.1, targetZoom))
  changeZoom(clamped / zoom.value)
}

async function toggleZoomMenu() {
  compassMenuOpen.value = false
  zoomMenuOpen.value = !zoomMenuOpen.value
  if (zoomMenuOpen.value) {
    zoomDraft.value = String(Math.round(zoom.value * 100))
    await nextTick()
    zoomInputRef.value?.focus()
    zoomInputRef.value?.select()
  }
}

function applyZoomPreset(percent: number) {
  setZoom(percent / 100)
  zoomMenuOpen.value = false
}

function applyZoomInput() {
  const raw = String(zoomDraft.value).trim().replace(',', '.')
  if (!raw) return
  const parsed = Number(raw)
  if (!Number.isFinite(parsed) || parsed <= 0) return
  setZoom(parsed / 100)
  zoomMenuOpen.value = false
}

let compassDrag: { pointer: number; start: Point; moved: boolean } | undefined
let suppressCompassClick = false

function compassAngleFromPointer(clientX: number, clientY: number, step: number) {
  const button = compassButtonRef.value
  if (!button) return 0
  const rect = button.getBoundingClientRect()
  const cx = rect.left + rect.width / 2
  const cy = rect.top + rect.height / 2
  const raw = (Math.atan2(clientX - cx, -(clientY - cy)) * 180 / Math.PI + 360) % 360
  return (Math.round(raw / step) * step) % 360
}

function onCompassPointerDown(event: PointerEvent) {
  if (event.button !== 0 || !compassButtonRef.value) return
  compassDrag = { pointer: event.pointerId, start: { x: event.clientX, y: event.clientY }, moved: false }
  compassButtonRef.value.setPointerCapture(event.pointerId)
}

function onCompassPointerMove(event: PointerEvent) {
  if (!compassDrag || compassDrag.pointer !== event.pointerId) return
  if (!compassDrag.moved && Math.hypot(event.clientX - compassDrag.start.x, event.clientY - compassDrag.start.y) < 4) return
  compassDrag.moved = true
  emit('rotateNorth', compassAngleFromPointer(event.clientX, event.clientY, event.shiftKey ? 15 : 5))
}

function onCompassPointerUp(event: PointerEvent) {
  if (!compassDrag || compassDrag.pointer !== event.pointerId) return
  if (compassDrag.moved) suppressCompassClick = true
  compassDrag = undefined
}

function onCompassClick(event: MouseEvent) {
  if (suppressCompassClick) {
    suppressCompassClick = false
    return
  }
  emit('rotateNorth', (northDeg.value + (event.shiftKey ? -15 : 15) + 360) % 360)
}

function toggleCompassMenu() {
  zoomMenuOpen.value = false
  compassMenuOpen.value = !compassMenuOpen.value
  if (compassMenuOpen.value) {
    northDraft.value = String(Math.round(northDeg.value))
  }
}

function applyNorthPreset(angle: number) {
  emit('rotateNorth', angle)
  compassMenuOpen.value = false
}

function applyNorthInput() {
  const raw = String(northDraft.value).trim().replace(',', '.')
  if (!raw) return
  const parsed = Number(raw)
  if (!Number.isFinite(parsed)) return
  emit('rotateNorth', ((parsed % 360) + 360) % 360)
  compassMenuOpen.value = false
}

let wheelGesture: WheelGestureState = { lastTime: -Infinity }
let wheelFrame = 0
let pendingPanDx = 0
let pendingPanDy = 0
let pendingZoomFactor = 1
let pendingZoomAnchor: Point | undefined

function flushWheel() {
  wheelFrame = 0
  if (pendingPanDx || pendingPanDy) {
    camera.value = {
      ...camera.value,
      offset: {
        x: camera.value.offset.x - pendingPanDx,
        y: camera.value.offset.y - pendingPanDy,
      },
    }
    pendingPanDx = 0
    pendingPanDy = 0
    scheduleCameraCommit()
  }
  if (pendingZoomFactor !== 1 && pendingZoomAnchor) {
    const factor = pendingZoomFactor
    const anchor = pendingZoomAnchor
    pendingZoomFactor = 1
    pendingZoomAnchor = undefined
    changeZoom(factor, anchor)
  }
}

function onWheel(event: WheelEvent) {
  if (props.preview) return
  event.preventDefault()
  if (drag.value) return
  const result = classifyWheelAction(event, wheelGesture)
  wheelGesture = result.next
  const modeFactor = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 200 : 1
  if (result.action === 'pan') {
    const dx = (event.shiftKey && !event.deltaX ? event.deltaY : event.deltaX) * modeFactor
    const dy = (event.shiftKey && !event.deltaX ? 0 : event.deltaY) * modeFactor
    pendingPanDx += dx
    pendingPanDy += dy
  } else {
    const sensitivity = event.ctrlKey || event.metaKey ? 0.008 : 0.0015
    pendingZoomFactor *= Math.exp(-event.deltaY * modeFactor * sensitivity)
    pendingZoomAnchor = localPoint(event)
  }
  if (!wheelFrame) {
    wheelFrame = requestAnimationFrame(flushWheel)
  }
}

function isPlotHit(worldPoint: Point) {
  if (!props.showPlot || !props.siteEditable) return false
  const limit = 8 / camera.value.scale
  for (const edge of shapeEdges(props.plot)) {
    if (distance(worldPoint, projectToEdge(worldPoint, edge)) <= limit) return true
  }
  const bounds = shapeBounds(props.plot)
  if (
    worldPoint.x >= bounds.min.x && worldPoint.x <= bounds.max.x
    && worldPoint.y >= bounds.min.y && worldPoint.y <= bounds.max.y
  ) return true
  return false
}

function resolvePointer(event: MouseEvent, excludedVertex?: string, invertSnapOnShift = false) {
  const raw = screenToWorld(camera.value, localPoint(event))
  const arcBendStep = props.tool === 'arc' && activeDraft.value.length === 2
  const last = excludedVertex || arcBendStep
    ? undefined
    : (props.measureMode ? props.measurePoints?.at(-1) : activeDraft.value.at(-1))
  const constrain = (props.angleLock || (!invertSnapOnShift && event.shiftKey)) && !!last
  const point = constrain ? constrainAngle(last, raw) : raw
  const snapOn = invertSnapOnShift ? moveSnapEnabled(event) : (!props.free && !event.altKey && props.snapping)
  if (!snapOn) return { point }
  const snap = chooseSnap(
    point,
    camera.value.scale,
    props.snapStep,
    excludedVertex ? anchors.value.filter((anchor) => anchor.id !== excludedVertex) : anchors.value,
    excludedVertex ? edges.value.filter((edge) => !edge.id.includes(excludedVertex)) : edges.value,
    circles.value,
    props.lengthSnap ? last : undefined,
    props.userGuides,
  )
  if (!snap || (constrain && distance(constrainAngle(last, snap.point), snap.point) > 0.1)) {
    return { point }
  }
  return snap
}

function leavePointerFocus() {
  const active = document.activeElement
  if (active instanceof HTMLElement || active instanceof SVGElement) active.blur()
}

function onPointerDown(event: PointerEvent) {
  if (event.button === 1 && !props.preview && !drag.value && canvasSurface.value) {
    event.preventDefault()
    canvasSurface.value.setPointerCapture(event.pointerId)
    drag.value = { id: event.pointerId, pointer: localPoint(event), offset: camera.value.offset }
    return
  }
  if (props.preview || drag.value || event.button !== 0 || !canvasSurface.value) return
  if (pannable.value) {
    canvasSurface.value.setPointerCapture(event.pointerId)
    drag.value = { id: event.pointerId, pointer: localPoint(event), offset: camera.value.offset }
    return
  }
  if (props.eyedropper) {
    const target = event.target instanceof Element ? event.target.closest('[data-shape-id]') : null
    const id = target?.getAttribute('data-shape-id')
    if (id) emit('pickStyle', id)
    return
  }
  if (props.mergeMode) {
    const start = screenToWorld(camera.value, localPoint(event))
    mergeDrag.value = { pointer: event.pointerId, from: start, to: start, moved: false }
    canvasSurface.value.setPointerCapture(event.pointerId)
    return
  }
  if (props.tool === 'rectangle' || props.tool === 'circle' || props.tool === 'ellipse' || props.tool === 'line') {
    const startScreen = localPoint(event)
    const resolved = resolvePointer(event)
    drawDrag.value = shallowReactive({
      pointer: event.pointerId,
      startScreen,
      startWorld: resolved.point,
      currentWorld: resolved.point,
      shiftKey: event.shiftKey,
      altKey: event.altKey,
      moved: false,
    })
    canvasSurface.value.setPointerCapture(event.pointerId)
    return
  }
  if (props.tool || props.placement || props.annotating || props.measureMode || props.editVertices.length || props.contourMode) return

  const target = event.target instanceof Element ? event.target.closest('[data-shape-id]') : null
  const candidate = target?.getAttribute('data-shape-id') ?? undefined
  const hit = candidate && props.selectable.has(candidate) ? candidate : undefined
  const hitObject = hit ? props.shapes.find((shape) => shape.id === hit) : undefined
  let moving: readonly string[] = []
  if (hit) {
    if (props.selected.includes(hit)) {
      moving = props.selected
    } else if (hitObject?.groupId && hitObject.groupId !== props.activeGroupId) {
      moving = props.shapes
        .filter((shape) => shape.groupId === hitObject.groupId && props.selectable.has(shape.id))
        .map(({ id }) => id)
    } else {
      moving = [hit]
    }
  }
  const from = localPoint(event)
  const worldFrom = screenToWorld(camera.value, from)
  selectDrag.value = {
    pointer: event.pointerId,
    from,
    to: from,
    hit,
    plotHit: !hit && isPlotHit(worldFrom),
    add: event.shiftKey,
    moving,
    moved: false,
  }
  canvasSurface.value.setPointerCapture(event.pointerId)
}

function startTransformHandle(handle: TransformHandle, event: PointerEvent) {
  if (pannable.value || event.button !== 0 || !canvasSurface.value) return
  const startWorld = screenToWorld(camera.value, localPoint(event))
  const baseShapes = props.shapes.filter((shape) => props.selected.includes(shape.id))
  const basePlot = props.plot.kind === 'rectangle' ? props.plot : undefined
  const box = transformBoxProps.value?.orientedRect
    ? shapeBounds(transformBoxProps.value.orientedRect)
    : transformBoxProps.value?.bounds
  if (!box) return
  const center = {
    x: (box.min.x + box.max.x) / 2,
    y: (box.min.y + box.max.y) / 2,
  }
  transformDrag.value = shallowReactive({
    pointer: event.pointerId,
    handle,
    startWorld,
    center,
    baseShapes,
    basePlot,
  })
  canvasSurface.value.setPointerCapture(event.pointerId)
}

function startNoteDrag(id: string, part: 'body' | 'leader' | 'offset', event: PointerEvent) {
  if (pannable.value || (props.annotating && !props.activeNoteId) || props.tool || props.placement || !props.notesEditable || event.button !== 0 || !canvasSurface.value) return
  const startScreen = localPoint(event)
  noteDrag.value = {
    id,
    part,
    pointer: event.pointerId,
    startScreen,
    startWorld: screenToWorld(camera.value, startScreen),
    delta: { x: 0, y: 0 },
    moved: false,
  }
}

function startNoteRotate(id: string, centerScreen: Point, baseAngle: number, event: PointerEvent) {
  if (pannable.value || props.tool || props.placement || !props.notesEditable || event.button !== 0 || !canvasSurface.value) return
  const screen = localPoint(event)
  const startRad = Math.atan2(-(screen.y - centerScreen.y), screen.x - centerScreen.x)
  noteRotateDrag.value = {
    id,
    pointer: event.pointerId,
    centerScreen,
    startRad,
    baseAngle,
    angle: baseAngle,
    screen,
  }
  canvasSurface.value.setPointerCapture(event.pointerId)
}

function worldPosFromLabel(cx: number, cy: number): Point {
  return screenToWorld(camera.value, { x: cx, y: cy })
}

function startObjectLabelMove(event: PointerEvent) {
  const box = activeObjectLabelBox.value
  if (!box || pannable.value || event.button !== 0 || !canvasSurface.value) return
  const startScreen = localPoint(event)
  const startWorld = screenToWorld(camera.value, startScreen)
  const baseOffset = box.shape.labelLayout?.offset ?? {
    x: worldPosFromLabel(box.cx, box.cy).x - objectLabelPoint(box.shape).x,
    y: worldPosFromLabel(box.cx, box.cy).y - objectLabelPoint(box.shape).y,
  }
  objectLabelDrag.value = {
    kind: 'move',
    id: box.id,
    pointer: event.pointerId,
    startScreen,
    startWorld,
    baseOffset,
    delta: { x: 0, y: 0 },
    moved: false,
  }
  canvasSurface.value.setPointerCapture(event.pointerId)
}

function startObjectLabelRotate(event: PointerEvent) {
  const box = activeObjectLabelBox.value
  if (!box || pannable.value || event.button !== 0 || !canvasSurface.value) return
  const screen = localPoint(event)
  const centerScreen = { x: box.cx, y: box.cy }
  const startRad = Math.atan2(-(screen.y - centerScreen.y), screen.x - centerScreen.x)
  objectLabelDrag.value = {
    kind: 'rotate',
    id: box.id,
    pointer: event.pointerId,
    centerScreen,
    startRad,
    baseAngle: box.angle,
    angle: box.angle,
    screen,
  }
  canvasSurface.value.setPointerCapture(event.pointerId)
}

function startVertex(event: PointerEvent, id: string) {
  if (pannable.value || event.button !== 0 || !canvasSurface.value) return
  event.stopPropagation()
  const position = props.editVertices.find((vertex) => vertex.id === id)
  if (!position) return
  emit('vertex', id)
  const start = localPoint(event)
  pointDrag.value = { id, pointer: event.pointerId, start, originWorld: { ...position }, position, moved: false }
  canvasSurface.value.setPointerCapture(event.pointerId)
}

function startBend(event: PointerEvent, id: string) {
  if (pannable.value || event.button !== 0 || !canvasSurface.value) return
  event.stopPropagation()
  bendDrag.value = { id, pointer: event.pointerId, start: localPoint(event) }
  canvasSurface.value.setPointerCapture(event.pointerId)
}

function startFillet(event: PointerEvent) {
  if (pannable.value || event.button !== 0 || !canvasSurface.value || !filletWidget.value) return
  event.stopPropagation()
  filletDrag.value = {
    id: filletWidget.value.id,
    pointer: event.pointerId,
    start: localPoint(event),
    vertex: filletWidget.value.vertex,
    dir: filletWidget.value.dir,
    limit: filletWidget.value.limit,
  }
  canvasSurface.value.setPointerCapture(event.pointerId)
}

function onEdgeHover(edgeId: string, start: Point, end: Point, event: PointerEvent) {
  if (pointDrag.value || bendDrag.value || filletDrag.value) return
  const raw = screenToWorld(camera.value, localPoint(event))
  const projected = projectToEdge(raw, { start, end })
  if (distance(start, projected) > 10 / camera.value.scale && distance(end, projected) > 10 / camera.value.scale) {
    edgeHover.value = { edgeId, point: projected }
  } else {
    edgeHover.value = undefined
  }
}

function insertAtEdge(edgeId: string, start: Point, end: Point, event: MouseEvent) {
  if (pannable.value) return
  event.stopPropagation()
  const raw = screenToWorld(camera.value, localPoint(event))
  const projected = projectToEdge(raw, { start, end })
  edgeHover.value = undefined
  emit('insertVertex', edgeId, projected)
}

function onPointerMove(event: PointerEvent) {
  if (!props.preview && canvasSurface.value) {
    const rawWorld = screenToWorld(camera.value, localPoint(event))
    cursorWorld.value = rawWorld
    emit('cursorMove', rawWorld)
  }

  const resizing = transformDrag.value
  if (resizing?.pointer === event.pointerId) {
    const rawWorld = screenToWorld(camera.value, localPoint(event))
    const step = !props.free && !event.altKey && props.snapping ? props.snapStep : undefined
    if (resizing.handle === 'rotate') {
      const deltaAngle = computeRotationDelta(resizing.center, resizing.startWorld, rawWorld, event.shiftKey)
      resizing.angle = deltaAngle
      resizing.hud = `${deltaAngle >= 0 ? '+' : ''}${Math.round(deltaAngle)}°`
      if (resizing.baseShapes.length) {
        resizing.previewShapes = resizing.baseShapes.map((shape) =>
          transformObject(shape, (p) => rotatePoint(p, resizing.center, deltaAngle), deltaAngle),
        )
      }
      return
    }
    const targetPoint = step ? { x: quantize(rawWorld.x, step), y: quantize(rawWorld.y, step) } : rawWorld
    if (resizing.baseShapes.length) {
      const updated = scaleObjectsByHandle(resizing.baseShapes, resizing.handle, targetPoint, {
        keepRatio: event.shiftKey,
        step,
      })
      if (updated) {
        resizing.previewShapes = updated
        if (updated.length === 1) {
          const item = updated[0]
          if (item.kind === 'rectangle') {
            resizing.hud = `${formatMetres(item.widthMm)} × ${formatMetres(item.lengthMm)}`
          } else if (item.kind === 'circle') {
            resizing.hud = `Ø ${formatMetres(item.radiusMm * 2)}`
          } else if (item.kind === 'ellipse') {
            resizing.hud = `${formatMetres(item.radiusXMm * 2)} × ${formatMetres(item.radiusYMm * 2)}`
          } else {
            const box = shapeBounds(item)
            resizing.hud = `${formatMetres(box.max.x - box.min.x)} × ${formatMetres(box.max.y - box.min.y)}`
          }
        } else {
          const box = selectionBounds(updated)
          resizing.hud = `${formatMetres(box.max.x - box.min.x)} × ${formatMetres(box.max.y - box.min.y)}`
        }
      }
    } else if (props.plotSelected && resizing.basePlot) {
      const updatedPlot = resizeRectangle(resizing.basePlot, resizing.handle, targetPoint, {
        keepRatio: event.shiftKey,
        step,
      })
      if (updatedPlot) {
        resizing.previewPlot = updatedPlot
        resizing.hud = `${formatMetres(updatedPlot.widthMm)} × ${formatMetres(updatedPlot.lengthMm)}`
      }
    }
    return
  }

  const noteRot = noteRotateDrag.value
  if (noteRot?.pointer === event.pointerId) {
    const screen = localPoint(event)
    const curRad = Math.atan2(-(screen.y - noteRot.centerScreen.y), screen.x - noteRot.centerScreen.x)
    const deltaDeg = (curRad - noteRot.startRad) * 180 / Math.PI
    const raw = noteRot.baseAngle + deltaDeg
    const stepped = event.shiftKey ? Math.round(raw / 15) * 15 : Math.round(raw)
    noteRot.angle = ((stepped % 360) + 360) % 360
    noteRot.screen = screen
    const currentNote = props.annotations.find((item) => item.id === noteRot.id)
    if (currentNote?.kind === 'text') {
      emit('labelPreview', { kind: 'note', id: noteRot.id, position: currentNote.position, angle: noteRot.angle })
    }
    return
  }

  const labelGesture = objectLabelDrag.value
  if (labelGesture?.pointer === event.pointerId) {
    const screen = localPoint(event)
    const shape = props.shapes.find((item) => item.id === labelGesture.id)
    if (labelGesture.kind === 'rotate') {
      const curRad = Math.atan2(-(screen.y - labelGesture.centerScreen.y), screen.x - labelGesture.centerScreen.x)
      const deltaDeg = (curRad - labelGesture.startRad) * 180 / Math.PI
      const raw = labelGesture.baseAngle + deltaDeg
      const stepped = event.shiftKey ? Math.round(raw / 15) * 15 : Math.round(raw)
      labelGesture.angle = ((stepped % 360) + 360) % 360
      labelGesture.screen = screen
      emit('labelPreview', {
        kind: 'object',
        id: labelGesture.id,
        offset: shape?.labelLayout?.offset ?? { x: 0, y: 0 },
        angle: labelGesture.angle,
      })
    } else if (labelGesture.moved || distance(labelGesture.startScreen, screen) >= 3) {
      const current = screenToWorld(camera.value, screen)
      const rawDelta = { x: current.x - labelGesture.startWorld.x, y: current.y - labelGesture.startWorld.y }
      const step = moveSnapEnabled(event) ? Math.min(100, props.snapStep) : 0
      labelGesture.delta = step ? { x: quantize(rawDelta.x, step), y: quantize(rawDelta.y, step) } : rawDelta
      labelGesture.moved = true
      emit('labelPreview', {
        kind: 'object',
        id: labelGesture.id,
        offset: {
          x: Math.round(labelGesture.baseOffset.x + labelGesture.delta.x),
          y: Math.round(labelGesture.baseOffset.y + labelGesture.delta.y),
        },
        angle: shape?.labelLayout?.angle ?? 0,
      })
    }
    return
  }

  const note = noteDrag.value
  if (note?.pointer === event.pointerId) {
    const screen = localPoint(event)
    if (note.moved || distance(note.startScreen, screen) >= 4) {
      if (!note.moved && canvasSurface.value) canvasSurface.value.setPointerCapture(event.pointerId)
      const current = screenToWorld(camera.value, screen)
      const rawDelta = { x: current.x - note.startWorld.x, y: current.y - note.startWorld.y }
      const currentNote = props.annotations.find((item) => item.id === note.id)
      if (note.part === 'leader') {
        if (currentNote?.kind === 'text' && currentNote.leader && event.shiftKey) {
          const rawTarget = { x: currentNote.leader.x + rawDelta.x, y: currentNote.leader.y + rawDelta.y }
          const aligned = constrainAngle(currentNote.position, rawTarget)
          note.delta = { x: aligned.x - currentNote.leader.x, y: aligned.y - currentNote.leader.y }
        } else {
          const step = !props.free && !event.altKey && props.snapping ? props.snapStep : 0
          note.delta = step
            ? { x: quantize(rawDelta.x, step), y: quantize(rawDelta.y, step) }
            : rawDelta
        }
      } else {
        const step = moveSnapEnabled(event) ? props.snapStep : 0
        note.delta = step
          ? { x: quantize(rawDelta.x, step), y: quantize(rawDelta.y, step) }
          : rawDelta
      }
      note.moved = true
      if (note.part === 'body' && currentNote?.kind === 'text') {
        emit('labelPreview', {
          kind: 'note',
          id: note.id,
          position: {
            x: currentNote.position.x + note.delta.x,
            y: currentNote.position.y + note.delta.y,
          },
          angle: currentNote.angle,
        })
      }
    }
    return
  }

  const bending = bendDrag.value
  if (bending?.pointer === event.pointerId) {
    const raw = localPoint(event)
    const edge = bendMarks.value.find(({ start }) => start.id === bending.id)
    if (edge && (bending.amount !== undefined || distance(raw, bending.start) >= 3)) {
      const point = screenToWorld(camera.value, raw)
      const amount = cross(edge.start, edge.end, point) / distance(edge.start, edge.end)
      bending.amount = Math.abs(amount) * camera.value.scale < 6 ? 0 : amount
      emit('bend', bending.id, bending.amount, false)
    }
    return
  }

  const filleting = filletDrag.value
  if (filleting?.pointer === event.pointerId) {
    const raw = localPoint(event)
    if (filleting.radius !== undefined || distance(raw, filleting.start) >= 3) {
      const world = screenToWorld(camera.value, raw)
      const along = (world.x - filleting.vertex.x) * filleting.dir.x + (world.y - filleting.vertex.y) * filleting.dir.y
      const step = !props.free && !event.altKey && props.snapping ? Math.min(100, props.snapStep) : 0
      const rawRadius = Math.max(0, Math.min(filleting.limit, along))
      const radius = step ? quantize(rawRadius, step) : rawRadius
      filleting.radius = Math.max(0, Math.min(filleting.limit, radius))
      emit('roundCorner', filleting.id, filleting.radius, false)
    }
    return
  }

  if (pointDrag.value?.pointer === event.pointerId) {
    const gesture = pointDrag.value
    if (distance(gesture.start, localPoint(event)) >= 3 || gesture.moved) {
      const snap = resolvePointer(event, gesture.id, true)
      const point = snap.point
      pointDrag.value = { ...gesture, position: point, moved: true }
      pointer.value = {
        ...snap,
        point,
        hud: `${formatMetres(point.x)}, ${formatMetres(point.y)}`,
      }
    }
    return
  }

  const drawing = drawDrag.value
  if (drawing?.pointer === event.pointerId) {
    const screen = localPoint(event)
    const moved = drawing.moved || distance(drawing.startScreen, screen) >= 5
    const resolved = resolvePointer(event)
    drawing.currentWorld = resolved.point
    drawing.shiftKey = event.shiftKey
    drawing.altKey = event.altKey
    drawing.moved = moved
    pointer.value = resolved
    return
  }

  const merging = mergeDrag.value
  if (merging?.pointer === event.pointerId) {
    const world = screenToWorld(camera.value, localPoint(event))
    merging.moved = merging.moved || distance(worldToScreen(camera.value, merging.from), localPoint(event)) >= 6
    merging.to = world
    return
  }

  const selection = selectDrag.value
  if (selection?.pointer === event.pointerId) {
    const to = localPoint(event)
    const moved = selection.moved || distance(selection.from, to) >= 4
    if (moved && selection.moving.length) {
      const start = screenToWorld(camera.value, selection.from)
      const currentRaw = screenToWorld(camera.value, to)
      const rawDelta = { x: currentRaw.x - start.x, y: currentRaw.y - start.y }
      if (!moveSnapEnabled(event)) {
        selection.delta = rawDelta
        pointer.value = { point: currentRaw, hud: `${formatMetres(rawDelta.x)}, ${formatMetres(rawDelta.y)}` }
      } else {
        const movingObjects = props.shapes.filter((shape) => selection.moving.includes(shape.id))
        const staticObjects = visible.value.filter((shape) => !selection.moving.includes(shape.id))
        const snap = snapObjectDelta(
          movingObjects,
          rawDelta,
          camera.value.scale,
          props.snapStep,
          staticObjects.flatMap(shapeVertices).map((vertex) => ({ id: vertex.id, point: vertex })),
          staticObjects.flatMap(shapeEdges),
          circles.value.filter(({ id }) => !selection.moving.includes(id)),
          props.userGuides,
        )
        selection.delta = snap.delta
        pointer.value = {
          point: snap.target ?? { x: start.x + snap.delta.x, y: start.y + snap.delta.y },
          kind: snap.kind,
          guides: snap.guides,
          hud: `${formatMetres(snap.delta.x)}, ${formatMetres(snap.delta.y)}`,
        }
      }
    }
    selection.to = to
    selection.moved = moved
    return
  }

  const start = drag.value
  if (!start || event.pointerId !== start.id) {
    if ((props.tool || props.placement || props.annotating || props.measureMode) && !pannable.value) {
      drawModifiers.value = { shiftKey: event.shiftKey, altKey: event.altKey }
      pointer.value = resolvePointer(event)
    }
    return
  }
  const point = localPoint(event)
  pendingDragOffset = {
    x: start.offset.x + point.x - start.pointer.x,
    y: start.offset.y + point.y - start.pointer.y,
  }
  if (!panDragFrame) {
    panDragFrame = requestAnimationFrame(flushPanDrag)
  }
}

let panDragFrame = 0
let pendingDragOffset: Point | undefined

function flushPanDrag() {
  panDragFrame = 0
  if (!pendingDragOffset) return
  camera.value = { ...camera.value, offset: pendingDragOffset }
  pendingDragOffset = undefined
  scheduleCameraCommit()
}

function stopDrag(event: PointerEvent) {
  const resizing = transformDrag.value
  if (resizing?.pointer === event.pointerId) {
    transformDrag.value = undefined
    if (event.type === 'pointerup') {
      if (resizing.handle === 'rotate' && resizing.angle) {
        emit('rotateSelection', props.selected, resizing.angle)
      } else if (resizing.previewShapes?.length) {
        emit('resizeShapes', resizing.previewShapes)
      } else if (resizing.previewPlot) {
        emit('resizePlot', resizing.previewPlot)
      }
    }
    return
  }

  const noteRot = noteRotateDrag.value
  if (noteRot?.pointer === event.pointerId) {
    noteRotateDrag.value = undefined
    emit('labelPreview', undefined)
    if (event.type === 'pointerup' || event.type === 'lostpointercapture') {
      suppressClick()
      if (noteRot.angle !== noteRot.baseAngle) {
        emit('rotateAnnotation', noteRot.id, noteRot.angle)
      }
    }
    return
  }

  const labelGesture = objectLabelDrag.value
  if (labelGesture?.pointer === event.pointerId) {
    objectLabelDrag.value = undefined
    emit('labelPreview', undefined)
    if (event.type === 'pointerup' || event.type === 'lostpointercapture') {
      suppressClick()
      const shape = props.shapes.find((item) => item.id === labelGesture.id)
      if (shape) {
        const sizeMm = shape.labelLayout?.sizeMm ?? automaticLabelSize
        if (labelGesture.kind === 'move' && labelGesture.moved && (labelGesture.delta.x || labelGesture.delta.y)) {
          const offset = {
            x: Math.round(labelGesture.baseOffset.x + labelGesture.delta.x),
            y: Math.round(labelGesture.baseOffset.y + labelGesture.delta.y),
          }
          emit('updateObjectLabel', shape.id, {
            ...shape.labelLayout,
            sizeMm,
            ...(offset.x || offset.y ? { offset } : { offset: undefined }),
          })
        } else if (labelGesture.kind === 'rotate' && labelGesture.angle !== labelGesture.baseAngle) {
          emit('updateObjectLabel', shape.id, {
            ...shape.labelLayout,
            sizeMm,
            angle: labelGesture.angle || undefined,
          })
        }
      }
    }
    return
  }

  const note = noteDrag.value
  if (note?.pointer === event.pointerId) {
    noteDrag.value = undefined
    emit('labelPreview', undefined)
    if (event.type === 'pointerup' && note.moved && (note.delta.x || note.delta.y)) {
      suppressClick()
      emit('moveAnnotation', note.id, note.delta, note.part)
      emit('annotationSelect', note.id)
    }
    return
  }

  const bending = bendDrag.value
  if (bending?.pointer === event.pointerId) {
    bendDrag.value = undefined
    if (event.type === 'pointerup' && bending.amount !== undefined) emit('bend', bending.id, bending.amount, true)
    else emit('cancelBend')
    return
  }

  const filleting = filletDrag.value
  if (filleting?.pointer === event.pointerId) {
    filletDrag.value = undefined
    if (event.type === 'pointerup' && filleting.radius !== undefined) {
      emit('roundCorner', filleting.id, filleting.radius, true)
    } else {
      emit('cancelRound')
    }
    return
  }

  const drawing = drawDrag.value
  if (drawing?.pointer === event.pointerId) {
    drawDrag.value = undefined
    if (event.type === 'pointerup' && drawing.moved) {
      suppressNextClick = true
      if (props.contourMode) {
        emit('splitLine', drawing.startWorld, drawing.currentWorld)
      } else if ((props.tool === 'rectangle' || props.tool === 'ellipse') && props.draft.length === 0) {
        const [p1, p2] = boxCorners(drawing.startWorld, drawing.currentWorld, drawing.shiftKey, drawing.altKey)
        emit('point', p1)
        emit('point', p2)
      } else if (props.draft.length === 0) {
        emit('point', drawing.startWorld)
        emit('point', drawing.currentWorld)
      } else {
        emit('point', drawing.currentWorld)
      }
      pointer.value = undefined
    }
    return
  }

  const merging = mergeDrag.value
  if (merging?.pointer === event.pointerId) {
    mergeDrag.value = undefined
    if (event.type === 'pointerup' && merging.moved && props.canvasSeams?.length) {
      const hit = props.canvasSeams.find((entry) =>
        crossesOrTouches(merging.from, merging.to, entry.boundary.start, entry.boundary.end),
      )
      if (hit) emit('pickSeam', hit, true)
    }
    return
  }

  if (event.pointerId === drag.value?.id) {
    if (panDragFrame) {
      cancelAnimationFrame(panDragFrame)
      panDragFrame = 0
    }
    flushPanDrag()
    scheduleCameraCommit(true)
    drag.value = undefined
  }

  const selection = selectDrag.value
  if (selection?.pointer === event.pointerId) {
    selectDrag.value = undefined
    pointer.value = undefined
    if (event.type !== 'pointerup') return
    if (!selection.moved) {
      if (selection.hit) {
        emit('selectPlot', false)
        emit('select', selection.hit, selection.add)
      } else if (selection.plotHit) {
        emit('select', undefined, false)
        emit('selectPlot', true)
      } else {
        emit('select', undefined, false)
        emit('selectPlot', false)
      }
    } else if (selection.delta) {
      emit('translate', selection.moving, selection.delta)
    } else {
      emit('selectPlot', false)
      emit('selectFrame', boundsOf([
        screenToWorld(camera.value, selection.from), screenToWorld(camera.value, selection.to),
      ]), selection.add)
    }
    return
  }

  const vertex = pointDrag.value
  if (vertex && event.pointerId === vertex.pointer) {
    pointDrag.value = undefined
    pointer.value = undefined
    if (event.type === 'pointerup' && vertex.moved) emit('moveVertex', vertex.id, vertex.position)
  }
}

function stageDragTransform(id: string) {
  const current = selectDrag.value
  return current?.delta && current.moving.includes(id)
    ? `translate(${current.delta.x * committedCamera.value.scale} ${-current.delta.y * committedCamera.value.scale})`
    : undefined
}

const selectionDragTransform = computed(() => {
  const current = selectDrag.value
  if (!current?.delta || !current.moving.length) return undefined
  return `translate(${current.delta.x * camera.value.scale} ${-current.delta.y * camera.value.scale})`
})

function onAnnotationClick(id: string, event: MouseEvent) {
  const note = props.annotations.find((item) => item.id === id)
  if (note?.kind === 'text' && !props.annotating && !props.tool && !props.placement && !pannable.value) {
    const clickWorld = screenToWorld(camera.value, localPoint(event))
    const hit = findTopShapeAtPoint(renderedShapes.value, props.selectable, clickWorld, note.text)
      ?? findTopShapeAtPoint(renderedShapes.value, props.selectable, note.leader ?? note.position, note.text)
    if (hit && !props.selected.includes(hit.id)) {
      emit('selectPlot', false)
      emit('select', hit.id, event.shiftKey)
      return
    }
  }
  emit('annotationSelect', id)
}

function onClick(event: MouseEvent) {
  if (suppressNextClick) {
    suppressNextClick = false
    return
  }
  if (pannable.value) return
  if (props.measureMode) {
    emit('measurePoint', resolvePointer(event).point)
    return
  }
  if (props.annotating) {
    if (props.annotating === 'text' && props.activeNoteId) {
      emit('annotationCancel')
      return
    }
    const target = resolvePointer(event)
    const vertex = props.annotating === 'dimension' && 'kind' in target && target.kind === 'anchor'
      ? anchors.value.filter(({ point }) => distance(point, target.point) <= 1e-8)
        .sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0)[0] : undefined
    emit('annotationPoint', { point: target.point, ...(vertex ? { vertexId: vertex.id } : {}) })
    return
  }
  if (props.placement) {
    emit('placement', resolvePointer(event).point)
    return
  }
  if (!props.tool) return
  const first = draftScreen.value[0]
  if ((props.tool === 'boundary' || props.tool === 'polygon') && props.draft.length >= 3
    && first && distance(localPoint(event), first) <= 8) {
    emit('closeContour')
    return
  }
  emit('point', resolvePointer(event).point)
}

function onDoubleClick(event: MouseEvent) {
  if (props.preview || pannable.value || props.tool || props.placement || props.annotating || props.contourMode || props.mergeMode) return
  const target = event.target instanceof Element ? event.target.closest('[data-shape-id]') : null
  const candidate = target?.getAttribute('data-shape-id') ?? undefined
  if (candidate && props.selectable.has(candidate)) {
    const object = props.shapes.find(({ id }) => id === candidate)
    if (object?.groupId && object.groupId !== props.activeGroupId) {
      emit('enterGroup', object.groupId)
      return
    }
    if (object && !object.plant) {
      emit('editShapeContour', candidate)
    }
    return
  }
  if (isPlotHit(screenToWorld(camera.value, localPoint(event)))) {
    emit('editPlotContour')
  }
}

function onContextMenu(event: MouseEvent) {
  if (props.preview) return
  const target = event.target instanceof Element ? event.target.closest('[data-shape-id]') : null
  const candidate = target?.getAttribute('data-shape-id') ?? undefined
  const hit = candidate && props.selectable.has(candidate) ? candidate : undefined
  const worldPoint = canvasSurface.value ? screenToWorld(camera.value, localPoint(event)) : undefined
  emit('contextMenu', {
    x: event.clientX,
    y: event.clientY,
    target: hit ? 'shape' : 'canvas',
    id: hit,
    worldPoint,
  })
}

function dragSample(event: DragEvent) {
  if (!props.placement) return
  event.preventDefault()
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy'
  pointer.value = resolvePointer(event)
}

function dropSample(event: DragEvent) {
  if (!props.placement) return
  event.preventDefault()
  emit('placement', resolvePointer(event).point)
  pointer.value = undefined
}

function onPointerLeave() {
  pointer.value = undefined
  cursorWorld.value = undefined
  edgeHover.value = undefined
  emit('cursorMove', undefined)
}

function formatCoord(mm: number) {
  return `${(mm / 1000).toFixed(2).replace('.', ',')} м`
}

const selectionBoundsForFit = computed<Bounds | undefined>(() => {
  if (selectedObjects.value.length) {
    return boundsOf(selectedObjects.value.flatMap((shape) => {
      const { min, max } = objectBounds(shape)
      return [min, max]
    }))
  }
  if (props.activeNoteId) {
    const note = props.annotations.find((entry) => entry.id === props.activeNoteId)
    if (note?.kind === 'dimension') {
      const geom = dimensionGeometry(note)
      return boundsOf([note.first.point, note.second.point, geom.start, geom.end])
    }
    if (note?.kind === 'text') {
      return boundsOf(note.leader ? [note.position, note.leader] : [note.position])
    }
  }
  if (props.plotSelected) return shapeBounds(props.plot)
  return undefined
})

function fitSelection() {
  if (viewport.value.width <= 0 || viewport.value.height <= 0 || !selectionBoundsForFit.value) return
  const base = fitCamera(props.plot, viewport.value)
  const next = fitSelectionCamera(selectionBoundsForFit.value, viewport.value, shapeBounds(props.plot))
  camera.value = next
  zoom.value = Math.min(20, Math.max(0.1, next.scale / base.scale))
  scheduleCameraCommit(true)
}

function fitView() {
  fit()
}

defineExpose({
  viewBounds: () => boundsOf([screenToWorld(camera.value, { x: 0, y: 0 }), screenToWorld(camera.value, { x: viewport.value.width, y: viewport.value.height })]),
  fitView,
  fitSelection,
  zoomIn: () => changeZoom(1.25),
  zoomOut: () => changeZoom(0.8),
})
</script>

<template>
  <section
    class="drawing"
    :aria-label="preview ? 'Эскиз участка' : 'Рабочее поле'"
  >
    <div
      class="canvas-shell"
      :class="{ 'has-rulers': !preview }"
    >
      <CanvasRulers
        v-if="!preview"
        :camera="camera"
        :viewport="viewport"
        :cursor-world="rulerCursor"
        @start-guide="startNewGuide"
      />
      <div
        ref="field"
        class="view"
      >
        <div
          v-if="viewport.width && viewport.height"
          ref="canvasSurface"
          class="plot-canvas"
          role="group"
          :class="{
            pannable,
            dragging: drag || pointDrag || bendDrag || filletDrag || transformDrag || noteDrag || noteRotateDrag || objectLabelDrag,
            'drawing-active': tool || annotating || placement || mergeMode || eyedropper || measureMode,
          }"
          :tabindex="preview ? undefined : 0"
          :aria-label="preview ? 'Прямоугольник в заданных пропорциях' : 'Чертёж участка'"
          @wheel="onWheel"
          @auxclick.prevent
          @contextmenu.prevent="onContextMenu"
          @dragover="dragSample"
          @drop="dropSample"
          @click="onClick"
          @dblclick="onDoubleClick"
          @pointerleave="onPointerLeave"
          @pointerdown="onPointerDown"
          @mousedown.left.prevent="leavePointerFocus"
          @pointermove="onPointerMove"
          @pointerup="stopDrag"
          @pointercancel="stopDrag"
          @lostpointercapture="stopDrag"
        >
          <svg
            v-if="grid"
            class="canvas-layer canvas-grid-layer"
            :viewBox="`0 0 ${viewport.width} ${viewport.height}`"
            aria-hidden="true"
          >
            <DrawingGrid
              :camera="camera"
              :viewport="viewport"
              :snap-step="snapStep"
              :show-snap-dots="snapping && !free"
              :show-labels="preview"
            />
          </svg>
          <svg
            class="canvas-layer canvas-scene-layer"
            :viewBox="sceneViewBox"
            :style="sceneLayerStyle"
          >
            <g
              class="world-stage"
              :transform="stageTransform"
            >
              <defs v-if="sharedPatterns.size">
                <ShapePattern
                  v-for="[key, entry] in sharedPatterns"
                  :id="entry.id"
                  :key="key"
                  :style-definition="entry.style"
                  :step="stagePatternStep"
                  :offset-x="0"
                  :offset-y="0"
                />
              </defs>
              <image
                v-if="backdrop?.visible"
                class="raster-backdrop"
                :href="backdrop.dataUrl"
                :x="backdrop.origin.x * stageCamera.scale"
                :y="-backdrop.origin.y * stageCamera.scale"
                :width="backdrop.widthPx * backdrop.mmPerPixel * stageCamera.scale"
                :height="backdrop.heightPx * backdrop.mmPerPixel * stageCamera.scale"
                :opacity="backdrop.opacity"
                :transform="`rotate(${-backdrop.angle} ${backdrop.origin.x * stageCamera.scale} ${-backdrop.origin.y * stageCamera.scale})`"
                pointer-events="none"
              />
              <ShapeMark
                v-if="showPlot"
                :shape="activePlot"
                :camera="stageCamera"
                :appearance="plotAppearance"
                :pattern-id="stagePatternId(plotAppearance)"
                world-pattern
                class="plot-shape"
                :class="{ 'plot-selected': plotSelected }"
              />
              <g
                v-if="!preview && setbackZones?.length"
                class="setbacks-layer"
                pointer-events="none"
              >
                <ShapeMark
                  v-for="zone in setbackZones"
                  :key="`sbz-${zone.distanceMm}`"
                  :shape="zone.shape"
                  :camera="stageCamera"
                  :appearance="setbackZoneStyle"
                  class="setback-zone-shape"
                />
              </g>
              <g
                v-if="insolationOverlay?.kind === 'time' && insolationOverlay.shadows.length"
                class="insolation-layer insolation-shadows"
                pointer-events="none"
              >
                <polygon
                  v-for="shadow in insolationOverlay.shadows"
                  :key="`sh-${shadow.id}`"
                  class="insolation-shadow"
                  :points="shadow.points"
                />
              </g>
              <ShapeMark
                v-for="shape in renderedShapes"
                :key="shape.id"
                :shape="shape"
                :camera="stageCamera"
                :appearance="shape.style"
                :pattern-id="stagePatternId(shape.style)"
                :plant="shape.plant"
                :symbol="shape.symbol"
                :path-width-mm="shape.pathWidthMm"
                world-pattern
                :selected="selected.includes(shape.id)"
                :data-shape-id="shape.id"
                :transform="stageDragTransform(shape.id)"
              />
              <g
                v-if="!preview && violatingShapes.length"
                class="setback-violations-layer"
                pointer-events="none"
              >
                <ShapeMark
                  v-for="shape in violatingShapes"
                  :key="`sbv-${shape.id}`"
                  :shape="shape"
                  :camera="stageCamera"
                  :appearance="setbackViolationStyle"
                  :plant="shape.plant"
                  :symbol="shape.symbol"
                  :path-width-mm="shape.pathWidthMm"
                  class="setback-violation-ring"
                  :data-violation-id="shape.id"
                  :transform="stageDragTransform(shape.id)"
                />
              </g>
              <g
                v-if="insolationOverlay"
                class="insolation-layer insolation-guides"
                pointer-events="none"
              >
                <template v-if="insolationOverlay.kind === 'time'">
                  <g
                    v-for="(ray, index) in insolationOverlay.rays"
                    :key="`ray-${index}`"
                  >
                    <line
                      class="insolation-ray"
                      :x1="ray.from.x"
                      :y1="ray.from.y"
                      :x2="ray.to.x"
                      :y2="ray.to.y"
                    />
                    <polygon
                      class="insolation-ray-arrow"
                      :points="ray.arrow"
                    />
                  </g>
                  <g v-if="insolationOverlay.sunPos">
                    <circle
                      class="insolation-sun"
                      :cx="insolationOverlay.sunPos.x"
                      :cy="insolationOverlay.sunPos.y"
                      r="9"
                    />
                    <text
                      class="insolation-label"
                      :x="insolationOverlay.sunPos.x"
                      :y="insolationOverlay.sunPos.y - 14"
                      text-anchor="middle"
                    >{{ insolationOverlay.label }}</text>
                  </g>
                </template>
                <template v-else>
                  <path
                    class="insolation-arc"
                    :d="insolationOverlay.arcPath"
                  />
                  <g
                    v-for="marker in insolationOverlay.markers"
                    :key="marker.mode"
                  >
                    <line
                      class="insolation-ray"
                      :x1="marker.pos.x"
                      :y1="marker.pos.y"
                      :x2="marker.rayEnd.x"
                      :y2="marker.rayEnd.y"
                    />
                    <circle
                      class="insolation-sun"
                      :cx="marker.pos.x"
                      :cy="marker.pos.y"
                      r="7"
                    />
                    <text
                      class="insolation-label"
                      :x="marker.pos.x"
                      :y="marker.pos.y - 12"
                      text-anchor="middle"
                    >{{ marker.label }}</text>
                  </g>
                </template>
              </g>
            </g>
            <g
              v-if="automaticLabels.objects.length"
              class="shape-labels-layer"
              :transform="stageTransform"
              pointer-events="none"
            >
              <text
                v-for="item in automaticLabels.objects"
                :key="`lbl-${item.id}`"
                class="shape-auto-label"
                text-anchor="middle"
                :x="item.x"
                :y="item.y"
                :font-size="item.fontSize"
                :style="{
                  fill: item.color || undefined,
                  fontFamily: item.fontFamily ? labelFontStack(item.fontFamily) : undefined,
                  fontWeight: item.bold ? 700 : undefined,
                  fontStyle: item.italic ? 'italic' : undefined,
                }"
                :transform="item.angle ? `rotate(${-item.angle} ${item.x} ${item.centerY})` : undefined"
              >
                <tspan
                  v-for="(line, index) in item.lines"
                  :key="index"
                  :x="item.x"
                  :dy="index === 0 ? '0.35em' : '1.2em'"
                >
                  {{ line }}
                </tspan>
              </text>
            </g>
            <g
              v-if="automaticLabels.edges.length"
              class="side-lengths-layer"
              :transform="stageTransform"
              pointer-events="none"
            >
              <text
                v-for="item in automaticLabels.edges"
                :key="item.key"
                class="side-length-text"
                :style="{ fontSize: `${item.fontSize}px` }"
                :x="item.x"
                :y="item.y"
                text-anchor="middle"
                dominant-baseline="middle"
              >
                {{ item.text }}
              </text>
            </g>
            <g :transform="stageTransform">
              <AnnotationLayer
                :annotations="renderedAnnotations"
                :picked="[]"
                :camera="stageCamera"
                :scale-denominator="scaleDenominator"
                :placing="(!!annotating && !activeNoteId) || !!tool || !!placement || pannable"
                :editable="notesEditable"
                :active-note-id="activeNoteId"
                @select="onAnnotationClick"
                @edit="emit('annotationSelect', $event)"
                @drag-start="startNoteDrag"
              />
            </g>
          </svg>
          <svg
            class="canvas-layer canvas-overlay-layer"
            :viewBox="`0 0 ${viewport.width} ${viewport.height}`"
          >
            <g
              v-if="preview && rectangle && !tool && showPlot"
              pointer-events="none"
            >
              <path
                class="measure-line"
                :d="`M ${topLeft.x} ${bottom + 12} v 8 m 0 -4 h ${rectWidth} m 0 -4 v 8
                      M ${right + 12} ${topLeft.y} h 8 m -4 0 v ${rectHeight} m -4 0 h 8`"
              />
              <text
                class="measure-text"
                :x="topLeft.x + rectWidth / 2"
                :y="bottom + 37"
                text-anchor="middle"
              >{{ formatMetres(rectangle.widthMm) }}</text>
              <text
                class="measure-text"
                :x="right + 24"
                :y="topLeft.y + rectHeight / 2"
                dominant-baseline="middle"
              >{{ formatMetres(rectangle.lengthMm) }}</text>
            </g>

            <g
              v-if="renderedUserGuides.length"
              class="user-guides-layer"
            >
              <g
                v-for="guide in renderedUserGuides"
                :key="guide.id"
              >
                <line
                  class="user-guide-line"
                  :class="{ preview: guide.preview }"
                  :x1="guide.x1"
                  :y1="guide.y1"
                  :x2="guide.x2"
                  :y2="guide.y2"
                  pointer-events="none"
                />
                <line
                  v-if="!guide.preview"
                  class="user-guide-hit"
                  :x1="guide.x1"
                  :y1="guide.y1"
                  :x2="guide.x2"
                  :y2="guide.y2"
                  @pointerdown="startExistingGuide(guide, $event)"
                  @dblclick.stop="emit('removeGuide', guide.id)"
                />
              </g>
            </g>

            <circle
              :cx="origin.x"
              :cy="origin.y"
              r="3.5"
              class="origin-point"
            />

            <line
              v-for="guide in guideLines"
              :key="guide.key"
              class="smart-guide"
              :x1="guide.x1"
              :y1="guide.y1"
              :x2="guide.x2"
              :y2="guide.y2"
              pointer-events="none"
            />

            <g
              v-if="smartSpacingMarks.length"
              class="smart-spacing-layer"
              pointer-events="none"
            >
              <g
                v-for="item in smartSpacingMarks"
                :key="item.key"
              >
                <line
                  class="smart-spacing-line"
                  :x1="item.x1"
                  :y1="item.y1"
                  :x2="item.x2"
                  :y2="item.y2"
                />
                <text
                  class="smart-spacing-label"
                  :x="item.midX"
                  :y="item.midY - 4"
                  text-anchor="middle"
                >
                  {{ item.label }}
                </text>
              </g>
            </g>

            <g
              v-if="measureOverlay"
              class="measure-overlay"
              pointer-events="none"
            >
              <polyline
                v-if="measureOverlay.segments.length"
                class="measure-ruler-line"
                :points="measureOverlay.pointsAttr"
              />
              <circle
                v-for="(node, index) in measureOverlay.screenNodes"
                :key="`mn-${index}`"
                class="measure-ruler-node"
                :cx="node.x"
                :cy="node.y"
                r="4"
              />
              <text
                v-for="(seg, index) in measureOverlay.segments"
                :key="`ms-${index}`"
                class="measure-ruler-text"
                :x="seg.midX"
                :y="seg.midY - 6"
                text-anchor="middle"
              >
                {{ seg.label }}
              </text>
              <circle
                v-if="currentScreen && pointer?.kind"
                class="snap-marker"
                :cx="currentScreen.x"
                :cy="currentScreen.y"
                r="6"
              />
            </g>

            <g
              v-if="tool || (drawDrag?.moved && contourMode)"
              class="drawing-draft"
              pointer-events="none"
            >
              <rect
                v-if="tool === 'rectangle' && draftBoxScreen"
                :x="draftBoxScreen.x"
                :y="draftBoxScreen.y"
                :width="draftBoxScreen.width"
                :height="draftBoxScreen.height"
              />
              <ellipse
                v-else-if="tool === 'ellipse' && draftBoxScreen"
                :cx="draftBoxScreen.x + draftBoxScreen.width / 2"
                :cy="draftBoxScreen.y + draftBoxScreen.height / 2"
                :rx="draftBoxScreen.width / 2"
                :ry="draftBoxScreen.height / 2"
              />
              <circle
                v-else-if="tool === 'circle' && fromScreen && currentScreen"
                :cx="fromScreen.x"
                :cy="fromScreen.y"
                :r="distance(fromScreen, currentScreen)"
              />
              <path
                v-else-if="tool === 'arc' && draftArc"
                :d="draftArc.path"
              />
              <polyline
                v-else
                :points="draftPoints"
              />
              <circle
                v-for="(mark, index) in draftScreen"
                :key="index"
                :cx="mark.x"
                :cy="mark.y"
                :r="index === 0 ? 5 : 3.5"
              />
              <circle
                v-if="currentScreen && pointer?.kind"
                class="snap-marker"
                :cx="currentScreen.x"
                :cy="currentScreen.y"
                r="6"
              />
            </g>

            <template v-if="annotating === 'dimension'">
              <circle
                v-for="(point, index) in pickedMarks"
                :key="`picked-${index}`"
                class="snap-marker"
                :cx="worldToScreen(camera, point.point).x"
                :cy="worldToScreen(camera, point.point).y"
                r="5"
                pointer-events="none"
              />
            </template>

            <ShapeMark
              v-if="ghost"
              class="placement-preview"
              :shape="ghost"
              :camera="camera"
              :appearance="ghost.style"
              :plant="ghost.plant"
              :symbol="ghost.symbol"
              :path-width-mm="ghost.pathWidthMm"
              world-pattern
            />
            <g
              v-if="(ghost || (annotating && !activeNoteId)) && currentScreen && pointer?.kind"
              pointer-events="none"
            >
              <circle
                class="snap-marker"
                :cx="currentScreen.x"
                :cy="currentScreen.y"
                r="6"
              />
            </g>

            <ShapeMark
              v-for="(object, index) in topologyPreview"
              :key="`topology${object.id}`"
              :shape="object"
              :camera="camera"
              class="topology-preview"
              :class="{ 'second-preview': index === 1 }"
              pointer-events="none"
            />

            <polygon
              v-for="item in displayedSeams"
              :key="item.key"
              class="shared-seam"
              :class="{ 'active-seam': item.active }"
              :points="item.points"
              @pointerdown.stop
              @click.stop="item.entry ? emit('pickSeam', item.entry, !!mergeMode) : emit('seam', item.index!)"
            />

            <line
              v-if="mergeDrag?.moved"
              class="merge-drag-line"
              :x1="worldToScreen(camera, mergeDrag.from).x"
              :y1="worldToScreen(camera, mergeDrag.from).y"
              :x2="worldToScreen(camera, mergeDrag.to).x"
              :y2="worldToScreen(camera, mergeDrag.to).y"
              pointer-events="none"
            />

            <TransformBox
              v-if="transformBoxProps"
              :camera="camera"
              :bounds="transformBoxProps.bounds"
              :oriented-rect="transformBoxProps.orientedRect"
              :rotatable="transformBoxProps.rotatable"
              :transform="selectionDragTransform"
              @handle-down="startTransformHandle"
            />

            <g
              v-if="activeTextNoteBox"
              class="label-transform-box"
              :transform="activeTextNoteBox.angle ? `rotate(${-activeTextNoteBox.angle} ${activeTextNoteBox.pos.x} ${activeTextNoteBox.pos.y})` : undefined"
            >
              <rect
                class="label-transform-rect"
                :x="activeTextNoteBox.x"
                :y="activeTextNoteBox.y"
                :width="activeTextNoteBox.w"
                :height="activeTextNoteBox.h"
                pointer-events="none"
              />
              <line
                class="label-rotate-stem"
                :x1="activeTextNoteBox.x + activeTextNoteBox.w / 2"
                :y1="activeTextNoteBox.y"
                :x2="activeTextNoteBox.x + activeTextNoteBox.w / 2"
                :y2="activeTextNoteBox.y - 20"
                pointer-events="none"
              />
              <circle
                class="label-rotate-handle"
                :cx="activeTextNoteBox.x + activeTextNoteBox.w / 2"
                :cy="activeTextNoteBox.y - 20"
                r="6"
                data-note-rotate="true"
                @pointerdown.stop="startNoteRotate(activeTextNoteBox.id, activeTextNoteBox.centerScreen, activeTextNoteBox.angle, $event)"
                @click.stop
              >
                <title>Повернуть подпись (Shift — шаг 15°)</title>
              </circle>
            </g>

            <g
              v-if="activeObjectLabelBox"
              class="label-transform-box"
              :transform="activeObjectLabelBox.angle ? `rotate(${-activeObjectLabelBox.angle} ${activeObjectLabelBox.cx} ${activeObjectLabelBox.cy})` : undefined"
            >
              <rect
                class="label-transform-rect label-move-hit"
                :x="activeObjectLabelBox.cx - activeObjectLabelBox.w / 2"
                :y="activeObjectLabelBox.cy - activeObjectLabelBox.h / 2"
                :width="activeObjectLabelBox.w"
                :height="activeObjectLabelBox.h"
                data-object-label-box="true"
                @pointerdown.stop="startObjectLabelMove($event)"
                @click.stop
              >
                <title>Перетащите, чтобы переместить подпись объекта</title>
              </rect>
              <line
                class="label-rotate-stem"
                :x1="activeObjectLabelBox.cx"
                :y1="activeObjectLabelBox.cy - activeObjectLabelBox.h / 2"
                :x2="activeObjectLabelBox.cx"
                :y2="activeObjectLabelBox.cy - activeObjectLabelBox.h / 2 - 20"
                pointer-events="none"
              />
              <circle
                class="label-rotate-handle"
                :cx="activeObjectLabelBox.cx"
                :cy="activeObjectLabelBox.cy - activeObjectLabelBox.h / 2 - 20"
                r="6"
                data-label-rotate="true"
                @pointerdown.stop="startObjectLabelRotate($event)"
                @click.stop
              >
                <title>Повернуть подпись объекта (Shift — шаг 15°)</title>
              </circle>
            </g>

            <rect
              v-if="marquee"
              class="selection-frame"
              :x="marquee.min.x"
              :y="marquee.min.y"
              :width="marquee.max.x - marquee.min.x"
              :height="marquee.max.y - marquee.min.y"
            />

            <g
              v-if="(selectDrag?.moved && selectDrag.delta || pointDrag?.moved) && pointer?.kind && currentScreen"
              pointer-events="none"
            >
              <circle
                class="snap-marker"
                :cx="currentScreen.x"
                :cy="currentScreen.y"
                r="6"
              />
            </g>

            <line
              v-for="mark in invalidMarks"
              :key="mark.index"
              class="invalid-edge"
              :x1="mark.from.x"
              :y1="mark.from.y"
              :x2="mark.to.x"
              :y2="mark.to.y"
            />

            <line
              v-for="edge in straightEditEdges"
              :key="`ins-${edge.edgeId}`"
              class="edge-insert-hit"
              :x1="edge.s1.x"
              :y1="edge.s1.y"
              :x2="edge.s2.x"
              :y2="edge.s2.y"
              @pointermove="onEdgeHover(edge.edgeId, edge.start, edge.end, $event)"
              @pointerleave="edgeHover = undefined"
              @click="insertAtEdge(edge.edgeId, edge.start, edge.end, $event)"
            />

            <g
              v-if="edgeHover"
              class="edge-insert-preview"
              pointer-events="none"
            >
              <circle
                :cx="worldToScreen(camera, edgeHover.point).x"
                :cy="worldToScreen(camera, edgeHover.point).y"
                r="7"
              />
              <path
                :d="`M ${worldToScreen(camera, edgeHover.point).x - 3.5} ${worldToScreen(camera, edgeHover.point).y} h 7
                     M ${worldToScreen(camera, edgeHover.point).x} ${worldToScreen(camera, edgeHover.point).y - 3.5} v 7`"
              />
            </g>

            <circle
              v-for="mark in bendMarks"
              :key="`bend${mark.start.id}`"
              class="bend-handle"
              :cx="mark.center.x"
              :cy="mark.center.y"
              r="4.5"
              @pointerdown="startBend($event, mark.start.id)"
            >
              <title>Перетащите середину ребра</title>
            </circle>

            <g v-if="filletWidget">
              <line
                class="fillet-guide"
                :x1="filletWidget.cornerScreen.x"
                :y1="filletWidget.cornerScreen.y"
                :x2="filletWidget.screen.x"
                :y2="filletWidget.screen.y"
                pointer-events="none"
              />
              <circle
                class="fillet-handle"
                :cx="filletWidget.screen.x"
                :cy="filletWidget.screen.y"
                r="5"
                @pointerdown="startFillet"
              >
                <title>Потяните для скругления угла</title>
              </circle>
            </g>

            <circle
              v-for="mark in vertexMarks"
              :key="mark.id"
              class="edit-vertex"
              :class="{ 'active-vertex': selectedVertex === mark.id }"
              :cx="mark.point.x"
              :cy="mark.point.y"
              r="5"
              @pointerdown="startVertex($event, mark.id)"
            />
          </svg>
        </div>

        <div
          v-if="!preview"
          ref="compassRef"
          class="canvas-compass-widget"
        >
          <button
            ref="compassButtonRef"
            type="button"
            class="canvas-compass"
            aria-label="Компас севера"
            :title="`Север: ${Math.round(northDeg)}° · Потяните по кругу или щёлкните (+15°, Shift: −15°, двойной клик: 0°)`"
            @pointerdown="onCompassPointerDown"
            @pointermove="onCompassPointerMove"
            @pointerup="onCompassPointerUp"
            @pointercancel="onCompassPointerUp"
            @click="onCompassClick"
            @dblclick.stop="emit('rotateNorth', 0)"
          >
            <svg
              viewBox="0 0 44 44"
              aria-hidden="true"
            >
              <circle
                cx="22"
                cy="22"
                r="19"
                fill="none"
                stroke="currentColor"
                stroke-width="1"
                opacity="0.22"
              />
              <circle
                cx="22"
                cy="22"
                r="12"
                fill="none"
                stroke="currentColor"
                stroke-width="1"
                opacity="0.35"
              />
              <path
                d="M22 8v2.5M22 33.5V36M8 22h2.5M33.5 22H36"
                stroke="currentColor"
                stroke-width="1"
                opacity="0.35"
              />
              <g :transform="`rotate(${northDeg} 22 22)`">
                <path
                  d="M22 10L25.2 22L22 19.6L18.8 22Z"
                  fill="var(--accent)"
                />
                <path
                  d="M22 34L24.8 22L22 23.8L19.2 22Z"
                  fill="currentColor"
                  opacity="0.45"
                />
              </g>
              <text
                class="compass-north-text"
                :x="northTextPos.x"
                :y="northTextPos.y"
                text-anchor="middle"
                dominant-baseline="central"
              >С</text>
            </svg>
          </button>
          <button
            type="button"
            class="compass-angle-pill"
            aria-label="Настройка направления севера"
            aria-haspopup="dialog"
            :aria-expanded="compassMenuOpen"
            title="Выбрать направление севера и подсветку инсоляции"
            @click="toggleCompassMenu"
          >
            {{ northDirectionLabel }} {{ Math.round(northDeg) }}°
            <span
              v-if="activeInsolation !== 'off'"
              class="compass-sun-badge"
            >☀ {{ activeInsolationPreset?.shortLabel }}</span>
          </button>
          <div
            v-if="compassMenuOpen"
            class="compass-popover"
            role="dialog"
            aria-label="Направление севера"
          >
            <div class="compass-presets">
              <button
                v-for="item in compassPresets"
                :key="item.angle"
                type="button"
                class="toolbar-button compact"
                :aria-pressed="Math.round(northDeg) === item.angle"
                @click="applyNorthPreset(item.angle)"
              >
                {{ item.label }} {{ item.angle }}°
              </button>
            </div>
            <form
              class="compass-form"
              @submit.prevent="applyNorthInput"
            >
              <input
                v-model="northDraft"
                type="number"
                min="0"
                max="359"
                step="1"
                aria-label="Угол севера в градусах"
              >
              <span>°</span>
              <button
                type="submit"
                class="primary-button compact"
              >
                OK
              </button>
              <button
                type="button"
                class="toolbar-button compact"
                @click="applyNorthPreset(0)"
              >
                0°
              </button>
            </form>
            <div class="compass-insolation">
              <span class="compass-section-title">Инсоляция и тени</span>
              <div class="compass-insolation-grid">
                <button
                  v-for="item in insolationPresets"
                  :key="item.id"
                  type="button"
                  class="toolbar-button compact"
                  :aria-pressed="activeInsolation === item.id"
                  @click="emit('setInsolation', item.id)"
                >
                  {{ item.label }}
                </button>
              </div>
            </div>
          </div>
        </div>

        <div
          v-if="hudBadge"
          class="canvas-hud"
          :style="{ left: `${hudBadge.x}px`, top: `${hudBadge.y}px` }"
        >
          {{ hudBadge.text }}
        </div>

        <div
          v-if="canvasPopover"
          class="canvas-popover"
          :style="{ left: `${canvasPopover.x}px`, top: `${canvasPopover.y}px` }"
        >
          <template v-if="canvasPopover.kind === 'merge' && activePairDifferentStyle && pairNames">
            <div class="popover-row">
              <button
                type="button"
                class="toolbar-button"
                :aria-pressed="appearance === 'first'"
                @click="emit('setAppearance', 'first')"
              >
                {{ pairNames[0] }}
              </button>
              <button
                type="button"
                class="toolbar-button"
                :aria-pressed="appearance === 'second'"
                @click="emit('setAppearance', 'second')"
              >
                {{ pairNames[1] }}
              </button>
            </div>
          </template>
          <div class="popover-row">
            <button
              type="button"
              class="primary-button"
              @click="emit('applyTopology')"
            >
              {{ canvasPopover.kind === 'split' ? 'Подтвердить разрез' : 'Склеить' }}
            </button>
            <button
              type="button"
              class="toolbar-button"
              @click="emit('cancelTopology')"
            >
              Отмена
            </button>
          </div>
        </div>
      </div>
    </div>

    <div
      v-if="!preview"
      class="status-bar"
      role="group"
      aria-label="Строка состояния"
    >
      <div class="zoom-controls">
        <button
          type="button"
          class="zoom-step"
          aria-label="Уменьшить масштаб"
          :disabled="zoom <= 0.1"
          @click="changeZoom(0.8)"
        >
          −
        </button>
        <div
          ref="zoomPickerRef"
          class="zoom-picker"
        >
          <button
            type="button"
            class="zoom-value-button"
            aria-label="Масштаб просмотра"
            role="status"
            aria-haspopup="dialog"
            :aria-expanded="zoomMenuOpen"
            title="Выбрать масштаб или ввести точный процент"
            @click="toggleZoomMenu"
          >
            {{ Math.round(zoom * 100) }} %
          </button>
          <div
            v-if="zoomMenuOpen"
            class="zoom-popover"
            role="dialog"
            aria-label="Выбор масштаба"
          >
            <form
              class="zoom-custom-form"
              @submit.prevent="applyZoomInput"
            >
              <input
                ref="zoomInputRef"
                v-model="zoomDraft"
                type="number"
                min="10"
                max="2000"
                step="1"
                aria-label="Масштаб в процентах"
              >
              <span>%</span>
              <button
                type="submit"
                class="primary-button compact"
              >
                OK
              </button>
            </form>
            <div class="zoom-presets">
              <button
                v-for="preset in zoomPresets"
                :key="preset"
                type="button"
                class="toolbar-button compact zoom-preset-btn"
                :aria-pressed="Math.round(zoom * 100) === preset"
                @click="applyZoomPreset(preset)"
              >
                {{ preset }} %
              </button>
            </div>
            <div class="zoom-actions">
              <button
                type="button"
                class="toolbar-button compact zoom-action-btn"
                @click="fit(); zoomMenuOpen = false"
              >
                <span>Весь участок</span>
                <span class="zoom-shortcut">{{ formatShortcut('Ctrl+0') }}</span>
              </button>
              <button
                type="button"
                class="toolbar-button compact zoom-action-btn"
                :disabled="!selectionBoundsForFit"
                @click="fitSelection(); zoomMenuOpen = false"
              >
                <span>По выделению</span>
                <span class="zoom-shortcut">{{ formatShortcut('Shift+2') }}</span>
              </button>
            </div>
          </div>
        </div>
        <button
          type="button"
          class="zoom-step"
          aria-label="Увеличить масштаб"
          :disabled="zoom >= 20"
          @click="changeZoom(1.25)"
        >
          +
        </button>
        <button
          type="button"
          class="status-button"
          aria-label="Показать весь участок"
          title="Показать весь участок"
          @click="fit"
        >
          Весь участок
        </button>
      </div>
      <span class="status-coords">
        {{ rulerCursor ? `X: ${formatCoord(rulerCursor.x)} · Y: ${formatCoord(rulerCursor.y)}` : 'X: — · Y: —' }}
      </span>
      <slot name="status" />
    </div>
  </section>
</template>
