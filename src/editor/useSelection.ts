import { computed, ref, shallowRef } from 'vue'
import type { ProjectDocument } from '../domain/project'
import type { Layer, LayerId, ObjectGroup, SceneObject, ShapeStyle } from '../domain/scene'
import type { Point } from '../domain/shapes'
import type { Bounds } from '../geometry/primitives'
import { alignObjects, distributeObjects, flipObjects } from './layout'
import type { AlignKind, DistributeKind, FlipAxis } from './layout'
import {
  cloneObject,
  groupMemberIds,
  moveObjectToLayerEdge,
  moveShapeInOrder,
  objectsInBounds,
  pruneEmptyGroups,
  selectableObjects,
  shiftObjectOrder,
  transformSelection,
} from './selection'

export function useSelection(getProject: () => ProjectDocument | undefined, apply: (next: ProjectDocument) => void) {
  const ids = shallowRef<string[]>([])
  const activeGroupId = ref<string>()
  const selectable = computed(() => {
    const project = getProject()
    return project ? selectableObjects(project) : []
  })
  const selected = computed(() => selectable.value.filter(({ id }) => ids.value.includes(id)))
  const selectedIds = computed(() => selected.value.map(({ id }) => id))
  const selectableIds = computed(() => new Set(selectable.value.map(({ id }) => id)))

  function clear() {
    ids.value = []
    activeGroupId.value = undefined
  }

  function selectAll() {
    activeGroupId.value = undefined
    const all = selectable.value.map(({ id }) => id)
    ids.value = all
    return all.length
  }

  function select(id?: string, add = false, direct = false) {
    if (!id || !selectableIds.value.has(id)) {
      if (!add) clear()
      return
    }
    const project = getProject()
    const object = project?.shapes.find((item) => item.id === id)
    if (!direct && project && object?.groupId && activeGroupId.value !== object.groupId) {
      const members = groupMemberIds(project, object.groupId)
      if (members.length) {
        if (!add) {
          activeGroupId.value = undefined
          ids.value = members
        } else {
          const allSelected = members.every((memberId) => ids.value.includes(memberId))
          ids.value = allSelected
            ? ids.value.filter((existing) => !members.includes(existing))
            : [...new Set([...ids.value, ...members])]
        }
        return
      }
    }
    if (object?.groupId !== activeGroupId.value) activeGroupId.value = undefined
    if (!add) ids.value = [id]
    else ids.value = ids.value.includes(id) ? ids.value.filter((existing) => id !== existing) : [...ids.value, id]
  }

  function selectGroup(groupId: string, add = false) {
    const project = getProject()
    if (!project) return
    const members = groupMemberIds(project, groupId)
    if (!members.length) {
      if (!add) clear()
      return
    }
    activeGroupId.value = undefined
    if (!add) {
      ids.value = members
    } else {
      const allSelected = members.every((memberId) => ids.value.includes(memberId))
      ids.value = allSelected
        ? ids.value.filter((existing) => !members.includes(existing))
        : [...new Set([...ids.value, ...members])]
    }
  }

  function enterGroup(groupId: string) {
    const project = getProject()
    if (!project || !project.groups.some((group) => group.id === groupId)) return
    activeGroupId.value = groupId
    const members = groupMemberIds(project, groupId)
    const kept = selectedIds.value.filter((id) => members.includes(id))
    ids.value = kept.length ? [kept[0]] : (members[0] ? [members[0]] : [])
  }

  function exitGroup() {
    activeGroupId.value = undefined
  }

  function selectFrame(bounds: Bounds, add: boolean) {
    const project = getProject()
    if (!project) return
    activeGroupId.value = undefined
    const inside = objectsInBounds(project, bounds)
    const expanded = new Set<string>()
    for (const id of inside) {
      const object = project.shapes.find((item) => item.id === id)
      if (object?.groupId) {
        for (const memberId of groupMemberIds(project, object.groupId)) expanded.add(memberId)
      } else {
        expanded.add(id)
      }
    }
    ids.value = add ? [...new Set([...selectedIds.value, ...expanded])] : [...expanded]
  }

  function move(moving: readonly string[], delta: Point, angle = 0) {
    const project = getProject()
    if (!project) return
    const requested = moving.filter((id) => selectableIds.value.has(id))
    const result = transformSelection(project, requested, delta, angle)
    if (result !== project) {
      ids.value = requested
      apply(result)
    }
  }

  function copy() {
    const project = getProject()
    if (!project || !selected.value.length) return
    const firstGroup = selected.value[0].groupId
    const wholeGroupSelected = !!firstGroup
      && activeGroupId.value !== firstGroup
      && selected.value.every((object) => object.groupId === firstGroup)
    if (wholeGroupSelected) {
      const sourceGroup = project.groups.find((group) => group.id === firstGroup)
      if (sourceGroup) {
        const clonedGroup: ObjectGroup = {
          id: crypto.randomUUID(),
          name: `${sourceGroup.name} (копия)`,
          visible: true,
          locked: false,
        }
        const copies = selected.value.map((object) => ({
          ...cloneObject(object, { x: 1000, y: -1000 }),
          groupId: clonedGroup.id,
        }))
        apply({
          ...project,
          groups: [...project.groups, clonedGroup],
          shapes: [...project.shapes, ...copies],
        })
        ids.value = copies.map(({ id }) => id)
        return
      }
    }
    const copies = selected.value.map((object) => cloneObject(object, { x: 1000, y: -1000 }))
    apply({ ...project, shapes: [...project.shapes, ...copies] })
    ids.value = copies.map(({ id }) => id)
  }

  function remove() {
    const project = getProject()
    if (!project || !selected.value.length) return
    const next = pruneEmptyGroups({
      ...project,
      shapes: project.shapes.filter(({ id }) => !selectedIds.value.includes(id)),
    })
    apply(next)
    clear()
  }

  function edit(
    update: Partial<Pick<SceneObject, 'name' | 'layerId' | 'showLabel' | 'showArea' | 'showDimensions' | 'labelLayout'>>,
    style: Partial<ShapeStyle> = {},
  ) {
    const project = getProject()
    if (!project) return
    apply({
      ...project,
      shapes: project.shapes.map((shape) => selectedIds.value.includes(shape.id)
        ? { ...shape, ...update, style: { ...shape.style, ...style } }
        : shape),
    })
  }

  function groupSelection(name?: string): ObjectGroup | undefined {
    const project = getProject()
    if (!project || !selected.value.length) return undefined
    const group: ObjectGroup = {
      id: crypto.randomUUID(),
      name: name?.trim() || `Группа ${project.groups.length + 1}`,
      visible: true,
      locked: false,
    }
    const picked = new Set(selectedIds.value)
    const next = pruneEmptyGroups({
      ...project,
      groups: [...project.groups, group],
      shapes: project.shapes.map((shape) => picked.has(shape.id) ? { ...shape, groupId: group.id } : shape),
    })
    activeGroupId.value = undefined
    apply(next)
    return group
  }

  function ungroupSelection(groupId?: string): boolean {
    const project = getProject()
    if (!project) return false
    const targetGroups = groupId
      ? new Set([groupId])
      : new Set(selected.value.flatMap((shape) => shape.groupId ? [shape.groupId] : []))
    if (!targetGroups.size) return false
    const strip = <T extends { groupId?: string }>(item: T): T => {
      if (!item.groupId || !targetGroups.has(item.groupId)) return item
      const { groupId: _removed, ...rest } = item
      void _removed
      return rest as T
    }
    if (activeGroupId.value && targetGroups.has(activeGroupId.value)) {
      activeGroupId.value = undefined
    }
    apply({
      ...project,
      groups: project.groups.filter((group) => !targetGroups.has(group.id)),
      shapes: project.shapes.map(strip),
      annotations: project.annotations.map(strip),
    })
    return true
  }

  function toggleGroup(groupId: string, property: 'visible' | 'locked' | 'collapsed') {
    const project = getProject()
    if (!project) return
    const groups = project.groups.map((group) => {
      if (group.id !== groupId) return group
      if (property === 'collapsed') {
        return group.collapsed ? { id: group.id, name: group.name, visible: group.visible, locked: group.locked } : { ...group, collapsed: true }
      }
      return { ...group, [property]: !group[property] }
    })
    if (activeGroupId.value === groupId && property !== 'collapsed') {
      const updated = groups.find((group) => group.id === groupId)
      if (updated && (!updated.visible || updated.locked)) activeGroupId.value = undefined
    }
    apply({ ...project, groups })
    ids.value = selectedIds.value
  }

  function renameGroup(groupId: string, name: string) {
    const project = getProject()
    const trimmed = name.trim()
    if (!project || !trimmed) return
    apply({
      ...project,
      groups: project.groups.map((group) => group.id === groupId ? { ...group, name: trimmed } : group),
    })
  }

  function toggleObject(id: string, property: 'visible' | 'locked') {
    const project = getProject()
    if (!project) return
    apply({
      ...project,
      shapes: project.shapes.map((shape) => {
        if (shape.id !== id) return shape
        if (property === 'visible') {
          if (shape.visible === false) {
            const { visible: _v, ...rest } = shape
            void _v
            return rest
          }
          return { ...shape, visible: false }
        }
        if (shape.locked) {
          const { locked: _l, ...rest } = shape
          void _l
          return rest
        }
        return { ...shape, locked: true }
      }),
    })
    ids.value = selectedIds.value
  }

  function renameObject(id: string, name: string) {
    const project = getProject()
    const trimmed = name.trim()
    if (!project || !trimmed) return
    apply({
      ...project,
      shapes: project.shapes.map((shape) => shape.id === id ? { ...shape, name: trimmed } : shape),
    })
  }

  function moveObjectTo(
    id: string,
    target: { layerId?: LayerId; groupId?: string | null; targetId?: string; position?: 'before' | 'after' },
  ) {
    const project = getProject()
    if (!project) return
    let shapes = project.shapes.map((shape) => {
      if (shape.id !== id) return shape
      let next = shape
      if (target.layerId) next = { ...next, layerId: target.layerId }
      if (target.groupId === null) {
        const { groupId: _g, ...rest } = next
        void _g
        next = rest
      } else if (typeof target.groupId === 'string') {
        next = { ...next, groupId: target.groupId }
      }
      return next
    })
    if (target.targetId && target.position) {
      shapes = moveShapeInOrder(shapes, id, target.targetId, target.position)
    }
    apply(pruneEmptyGroups({ ...project, shapes }))
    ids.value = selectedIds.value
  }

  function toggleLayer(id: LayerId, property: 'visible' | 'locked') {
    const project = getProject()
    if (!project) return
    apply({
      ...project,
      layers: project.layers.map((layer: Layer) => layer.id === id
        ? { ...layer, [property]: !layer[property] }
        : layer),
    })
    ids.value = selectedIds.value
  }

  function reorder(direction: -1 | 1 | 'front' | 'back') {
    const project = getProject()
    if (!project || selected.value.length !== 1) return
    const shapes = direction === 'front' || direction === 'back'
      ? moveObjectToLayerEdge(project.shapes, selected.value[0].id, direction)
      : shiftObjectOrder(project.shapes, selected.value[0].id, direction)
    if (shapes.some((shape, index) => shape !== project.shapes[index])) apply({ ...project, shapes })
  }

  function replaceSelected(updated: readonly SceneObject[]) {
    const project = getProject()
    if (!project || !updated.length) return
    const map = new Map(updated.map((item) => [item.id, item]))
    apply({
      ...project,
      shapes: project.shapes.map((shape) => map.get(shape.id) ?? shape),
    })
  }

  function align(kind: AlignKind) {
    if (selected.value.length < 2) return
    replaceSelected(alignObjects(selected.value, kind))
  }

  function distribute(kind: DistributeKind) {
    if (selected.value.length < 3) return
    replaceSelected(distributeObjects(selected.value, kind))
  }

  function flip(axis: FlipAxis) {
    if (!selected.value.length) return
    replaceSelected(flipObjects(selected.value, axis))
  }

  function selectSimilar(): number {
    const first = selected.value[0]
    if (!first) return 0
    const pool = selectable.value
    let matched: SceneObject[]
    if (first.family !== 'figure') {
      if (first.plant) {
        const sameSpecies = pool.filter((item) =>
          item.family === first.family && item.plant?.species === first.plant?.species)
        matched = sameSpecies.length > 1
          ? sameSpecies
          : pool.filter((item) => item.family === first.family)
      } else {
        matched = pool.filter((item) => item.family === first.family)
      }
    } else {
      const sameStyle = pool.filter((item) =>
        item.layerId === first.layerId && item.kind === first.kind && item.style.fill === first.style.fill)
      matched = sameStyle.length > 1
        ? sameStyle
        : pool.filter((item) => item.layerId === first.layerId && item.kind === first.kind)
    }
    activeGroupId.value = undefined
    ids.value = matched.map(({ id }) => id)
    return matched.length
  }

  return {
    selected,
    selectedIds,
    selectableIds,
    activeGroupId,
    clear,
    selectAll,
    select,
    selectGroup,
    enterGroup,
    exitGroup,
    selectFrame,
    move,
    copy,
    remove,
    edit,
    groupSelection,
    ungroupSelection,
    toggleGroup,
    renameGroup,
    toggleObject,
    renameObject,
    moveObjectTo,
    toggleLayer,
    reorder,
    align,
    distribute,
    flip,
    selectSimilar,
  }
}
