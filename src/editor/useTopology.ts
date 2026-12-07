import { computed, ref, shallowRef } from 'vue'
import type { ProjectDocument } from '../domain/project'
import { isObjectEditable } from '../domain/scene'
import type { SceneObject } from '../domain/scene'
import type { Point } from '../domain/shapes'
import { cross, distance } from '../geometry/primitives'
import { allSharedBoundaries, mergeShapes, sharedBoundaries, splitShape, splitShapeByArc } from '../geometry/topology'
import type { SharedSeamEntry } from '../geometry/topology'

export function sameStyle(a: SceneObject, b: SceneObject) {
  return a.family === b.family
    && a.style.fill === b.style.fill
    && a.style.stroke === b.style.stroke
    && (a.style.fillEnabled !== false) === (b.style.fillEnabled !== false)
    && a.style.opacity === b.style.opacity
    && (a.style.strokeOpacity ?? 1) === (b.style.strokeOpacity ?? 1)
    && a.style.strokeMm === b.style.strokeMm
    && a.style.pattern === b.style.pattern
    && a.style.strokeType === b.style.strokeType
}

export function useTopology(
  getProject: () => ProjectDocument | undefined,
  getSelected: () => SceneObject[],
  apply: (next: ProjectDocument) => void,
) {
  const mode = ref<'inspect' | 'split' | 'merge' | 'merge-canvas'>()
  const splitKind = ref<'line' | 'arc'>('line')
  const cut = shallowRef<Point[]>([])
  const activeSeam = ref<number>()
  const appearance = ref<'first' | 'second'>('first')
  const pairOverride = shallowRef<{ firstId: string; secondId: string }>()
  const cutTargetId = ref<string>()

  const pairObjects = computed<[SceneObject, SceneObject] | []>(() => {
    const project = getProject()
    if (pairOverride.value && project) {
      const first = project.shapes.find(({ id }) => id === pairOverride.value?.firstId)
      const second = project.shapes.find(({ id }) => id === pairOverride.value?.secondId)
      if (first && second) return [first, second]
    }
    const [first, second] = getSelected()
    return first && second ? [first, second] : []
  })

  const canvasSeams = computed<SharedSeamEntry[]>(() => {
    const project = getProject()
    if (!project || mode.value !== 'merge-canvas') return []
    const editableLayers = new Set(
      project.layers.filter((layer) => layer.visible && !layer.locked).map((layer) => layer.id),
    )
    const editableShapes = project.shapes.filter((shape) => isObjectEditable(project, shape))
    return allSharedBoundaries(editableShapes, editableLayers)
  })

  const selectionSeams = computed<SharedSeamEntry[]>(() => {
    const project = getProject()
    if (mode.value || !project) return []
    const [first, second] = getSelected()
    if (!first || !second || first.plant || second.plant || first.kind === 'line' || second.kind === 'line') return []
    if (!isObjectEditable(project, first) || !isObjectEditable(project, second) || first.layerId !== second.layerId) return []
    return sharedBoundaries(first, second).map((boundary) => ({
      firstId: first.id,
      secondId: second.id,
      boundary,
    }))
  })

  const seams = computed(() => {
    const [first, second] = pairObjects.value
    if ((mode.value === 'merge' || (mode.value === 'merge-canvas' && pairOverride.value)) && first && second) {
      return sharedBoundaries(first, second)
    }
    return []
  })

  function runSplit(candidate: SceneObject) {
    if (splitKind.value === 'arc') {
      const [from, to, mid] = cut.value
      const chord = distance(from, to)
      const bendMm = chord > 0 ? cross(from, to, mid) / chord : 0
      return splitShapeByArc(candidate, from, to, bendMm)
    }
    return splitShape(candidate, cut.value[0], cut.value[1])
  }

  const splitCandidate = computed(() => {
    const project = getProject()
    const [selectedFirst] = getSelected()
    const needed = splitKind.value === 'arc' ? 3 : 2
    if (mode.value !== 'split' || cut.value.length !== needed) return undefined
    if (selectedFirst && !selectedFirst.plant && selectedFirst.kind !== 'line') {
      return { target: selectedFirst, result: runSplit(selectedFirst) }
    }
    if (!project) return undefined
    const candidates = project.shapes.filter((shape) =>
      shape.kind !== 'line' && !shape.plant && isObjectEditable(project, shape),
    )
    let firstFailure: { target: SceneObject; result: ReturnType<typeof splitShape> } | undefined
    for (const candidate of candidates) {
      const result = runSplit(candidate)
      if (result.ok) return { target: candidate, result }
      if (!firstFailure && !result.error.includes('должен дважды') && !result.error.includes('должна дважды')) {
        firstFailure = { target: candidate, result }
      }
    }
    if (firstFailure) return firstFailure
    return candidates[0] ? { target: candidates[0], result: runSplit(candidates[0]) } : undefined
  })

  const proposal = computed(() => {
    if (mode.value === 'split') {
      return splitCandidate.value?.result
    }
    const [first, second] = pairObjects.value
    const selected = activeSeam.value === undefined ? undefined : seams.value[activeSeam.value]
    if ((mode.value === 'merge' || mode.value === 'merge-canvas') && first && second && selected) {
      const result = mergeShapes(first, second, selected, appearance.value)
      return result.ok ? { ok: true as const, value: [result.value] } : result
    }
    return undefined
  })

  const preview = computed(() => proposal.value?.ok ? proposal.value.value : [])
  const error = computed(() => proposal.value?.ok === false ? proposal.value.error : '')
  const activePairDifferentStyle = computed(() => {
    const [first, second] = pairObjects.value
    return first && second ? !sameStyle(first, second) : false
  })

  function setMode(next?: 'inspect' | 'split' | 'merge' | 'merge-canvas') {
    mode.value = next
    if (!next) splitKind.value = 'line'
    cut.value = []
    activeSeam.value = undefined
    appearance.value = 'first'
    pairOverride.value = undefined
    cutTargetId.value = undefined
  }

  function setSplitKind(kind: 'line' | 'arc') {
    splitKind.value = kind
    cut.value = []
  }

  function point(position: Point) {
    const limit = splitKind.value === 'arc' ? 3 : 2
    if (mode.value !== 'split' || cut.value.length >= limit) return
    cut.value = [...cut.value, position]
  }

  function setCutLine(from: Point, to: Point) {
    if (mode.value !== 'split') return
    cut.value = [from, to]
  }

  function pickCanvasSeam(entry: SharedSeamEntry, autoMergeIfSameStyle = false) {
    const project = getProject()
    if (!project) return
    const first = project.shapes.find(({ id }) => id === entry.firstId)
    const second = project.shapes.find(({ id }) => id === entry.secondId)
    if (!first || !second) return
    const list = sharedBoundaries(first, second)
    const seamIndex = list.findIndex((item) =>
      item.first === entry.boundary.first && item.second === entry.boundary.second,
    )
    if (seamIndex < 0) return
    if (autoMergeIfSameStyle && sameStyle(first, second)) {
      const result = mergeShapes(first, second, list[seamIndex], 'first')
      if (result.ok) {
        const shapes = project.shapes.flatMap((object) => {
          if (object.id === first.id) return [result.value]
          return object.id === second.id ? [] : [object]
        })
        apply({ ...project, shapes })
        pairOverride.value = undefined
        activeSeam.value = undefined
      }
      return
    }
    mode.value = 'merge-canvas'
    pairOverride.value = { firstId: first.id, secondId: second.id }
    appearance.value = 'first'
    activeSeam.value = seamIndex
  }

  function commit() {
    const project = getProject()
    const previewed = proposal.value
    if (!project || !previewed?.ok) return
    if (mode.value === 'split') {
      const target = splitCandidate.value?.target
      if (!target) return
      const shapes = project.shapes.flatMap((object) => object.id === target.id ? previewed.value : [object])
      apply({ ...project, shapes })
      setMode()
      return
    }
    const [first, second] = pairObjects.value
    if (!first || !second) return
    const shapes = project.shapes.flatMap((object) => {
      if (object.id === first.id) return previewed.value
      return object.id === second.id ? [] : [object]
    })
    apply({ ...project, shapes })
    setMode()
  }

  return {
    mode,
    splitKind,
    cut,
    activeSeam,
    appearance,
    seams,
    canvasSeams,
    selectionSeams,
    pairObjects,
    activePairDifferentStyle,
    preview,
    error,
    setMode,
    setSplitKind,
    point,
    setCutLine,
    pickCanvasSeam,
    commit,
  }
}
