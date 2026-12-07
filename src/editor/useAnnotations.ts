import { computed, ref, shallowRef } from 'vue'
import type { Annotation, DimensionAnchor } from '../domain/annotations'
import { dimensionGeometry, isAnnotationEditable, visibleAnnotations } from '../domain/annotations'
import type { ProjectDocument } from '../domain/project'
import type { Point } from '../domain/shapes'
import { distance } from '../geometry/primitives'
import { pruneEmptyGroups } from './selection'

export function useAnnotations(getProject: () => ProjectDocument | undefined, apply: (next: ProjectDocument) => void) {
  const mode = ref<Annotation['kind']>()
  const existing = shallowRef<Annotation>()
  const points = shallowRef<DimensionAnchor[]>([])
  const nextPoint = ref(0)
  const leader = ref(false)
  const visible = computed(() => {
    const project = getProject()
    return project ? visibleAnnotations(project) : []
  })
  const writable = computed(() => {
    const layer = getProject()?.layers.find(({ id }) => id === 'notes')
    return !!layer?.visible && !layer.locked
  })

  function stop() {
    mode.value = undefined
    existing.value = undefined
    points.value = []
    nextPoint.value = 0
    leader.value = false
  }

  function start(kind: Annotation['kind'], current?: Annotation) {
    const project = getProject()
    if (!writable.value) return
    if (current && project && !isAnnotationEditable(project, current)) return
    stop()
    mode.value = kind
    existing.value = current
    if (current?.kind === 'text') {
      leader.value = !!current.leader
      points.value = [{ point: current.position }, ...(current.leader ? [{ point: current.leader }] : [])]
    } else if (current?.kind === 'dimension') {
      points.value = [current.first, current.second]
    }
  }

  function select(id: string) {
    const project = getProject()
    const note = visible.value.find((annotation) => annotation.id === id)
    if (note && (!project || isAnnotationEditable(project, note))) start(note.kind, note)
  }

  function point(value: DimensionAnchor) {
    if (!mode.value || !writable.value) return
    const entries = [...points.value]
    const paired = mode.value === 'dimension' || leader.value
    const index = paired && nextPoint.value === 1 && entries[0] ? 1 : 0
    entries[index] = value
    points.value = entries
    nextPoint.value = paired && index === 0 ? 1 : 0
  }

  function applyNote(note: Annotation) {
    const project = getProject()
    if (!project || !writable.value) return
    const current = project.annotations.find(({ id }) => id === note.id)
    if (current && !isAnnotationEditable(project, current)) return
    const merged: Annotation = current
      ? {
          ...note,
          ...(current.visible === false ? { visible: false } : {}),
          ...(current.locked ? { locked: true } : {}),
          ...(current.groupId ? { groupId: current.groupId } : {}),
        }
      : note
    const annotations = current
      ? project.annotations.map((entry) => entry.id === note.id ? merged : entry)
      : [...project.annotations, merged]
    apply({ ...project, annotations })
    stop()
  }

  function moveAnnotation(id: string, delta: Point, part: 'body' | 'leader' | 'offset' = 'body') {
    const project = getProject()
    if (!project || !writable.value) return
    const current = project.annotations.find((item) => item.id === id)
    if (!current || !isAnnotationEditable(project, current)) return
    let updated: Annotation = current
    if (current.kind === 'text') {
      if (part === 'leader' && current.leader) {
        updated = { ...current, leader: { x: current.leader.x + delta.x, y: current.leader.y + delta.y } }
      } else {
        updated = {
          ...current,
          position: { x: current.position.x + delta.x, y: current.position.y + delta.y },
          ...(current.leader ? { leader: { x: current.leader.x + delta.x, y: current.leader.y + delta.y } } : {}),
        }
      }
    } else {
      const geometry = dimensionGeometry(current)
      const len = distance(geometry.start, geometry.end)
      if (len > 0) {
        const nx = -(geometry.end.y - geometry.start.y) / len
        const ny = (geometry.end.x - geometry.start.x) / len
        const offsetDelta = delta.x * nx + delta.y * ny
        updated = { ...current, offsetMm: current.offsetMm + offsetDelta }
      }
    }
    apply({
      ...project,
      annotations: project.annotations.map((entry) => entry.id === id ? updated : entry),
    })
    if (existing.value?.id === id) start(updated.kind, updated)
  }

  function toggleAnnotation(id: string, property: 'visible' | 'locked') {
    const project = getProject()
    if (!project) return
    const annotations = project.annotations.map((note) => {
      if (note.id !== id) return note
      if (property === 'visible') {
        if (note.visible === false) {
          const { visible: _v, ...rest } = note
          void _v
          return rest
        }
        return { ...note, visible: false }
      }
      if (note.locked) {
        const { locked: _l, ...rest } = note
        void _l
        return rest
      }
      return { ...note, locked: true }
    })
    apply({ ...project, annotations })
    if (existing.value?.id === id) stop()
  }

  function setAnnotationGroup(id: string, groupId?: string | null) {
    const project = getProject()
    if (!project) return
    const annotations = project.annotations.map((note) => {
      if (note.id !== id) return note
      if (!groupId) {
        const { groupId: _g, ...rest } = note
        void _g
        return rest
      }
      return { ...note, groupId }
    })
    apply(pruneEmptyGroups({ ...project, annotations }))
  }

  function remove() {
    const project = getProject()
    if (!project || !writable.value || !existing.value) return
    if (!isAnnotationEditable(project, existing.value)) return
    apply(pruneEmptyGroups({
      ...project,
      annotations: project.annotations.filter(({ id }) => id !== existing.value?.id),
    }))
    stop()
  }

  return {
    mode, existing, points, nextPoint, leader, visible, writable,
    stop, start, select, point, applyNote, moveAnnotation, toggleAnnotation, setAnnotationGroup, remove,
  }
}
