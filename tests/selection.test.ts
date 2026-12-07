import { expect, it } from 'vitest'
import { createProject } from '../src/domain/project'
import type { ProjectDocument } from '../src/domain/project'
import { createObject, visibleObjects } from '../src/domain/scene'
import { visibleAnnotations } from '../src/domain/annotations'
import { makeShape, distance } from '../src/geometry/primitives'
import { findTopShapeAtPoint, moveObjectToLayerEdge, moveShapeInOrder, objectsInBounds, pointInShape, pruneEmptyGroups, transformSelection } from '../src/editor/selection'
import { useSelection } from '../src/editor/useSelection'

function mark(x: number, y: number) {
  const shape = makeShape('circle', [{ x, y }, { x: x + 250, y }])
  if (!shape.ok || shape.value.kind !== 'circle') throw new Error('test circle')
  return createObject(shape.value, 'plants')
}

it('selects only fully enclosed objects on visible unlocked layers', () => {
  const visible = mark(1500, 1500)
  const cut = mark(2300, 1500)
  const hidden = { ...mark(1500, 1500), layerId: 'buildings' as const }
  const locked = { ...mark(1500, 1500), layerId: 'surfaces' as const }
  const original = createProject(20_000, 30_000)
  const project = {
    ...original,
    shapes: [visible, cut, hidden, locked],
    layers: original.layers.map((layer) => ({
      ...layer, visible: layer.id !== 'buildings', locked: layer.id === 'surfaces',
    })),
  }
  expect(objectsInBounds(project, { min: { x: 900, y: 900 }, max: { x: 2350, y: 2350 } }))
    .toEqual([visible.id])
})

it('moves and rotates three objects as a group without changing pairwise distances', () => {
  const shapes = [mark(0, 0), mark(1500, 0), mark(0, 2000)]
  const project = { ...createProject(20_000, 30_000), shapes }
  const moved = transformSelection(project, shapes.map(({ id }) => id), { x: -250, y: 1330 }, 90)
  const centers = moved.shapes.map((shape) => shape.kind === 'circle' ? shape.center : { x: 0, y: 0 })
  expect(distance(centers[0], centers[1])).toBeCloseTo(1500)
  expect(distance(centers[0], centers[2])).toBeCloseTo(2000)
  expect(distance(centers[1], centers[2])).toBeCloseTo(2500)
  expect(moved.shapes.map(({ id }) => id)).toEqual(shapes.map(({ id }) => id))
})

it('detects point containment and resolves the matching topmost object under a label', () => {
  const lawn = {
    ...createObject({ id: 'lawn', kind: 'rectangle', origin: { x: 0, y: 0 }, widthMm: 10_000, lengthMm: 10_000, angle: 0 }, 'surfaces'),
    name: 'Газон',
  }
  const house = {
    ...createObject({ id: 'house', kind: 'rectangle', origin: { x: 1000, y: 1000 }, widthMm: 4000, lengthMm: 4000, angle: 0 }, 'buildings'),
    name: 'Дом',
  }
  expect(pointInShape({ x: 2500, y: 2500 }, house)).toBe(true)
  expect(pointInShape({ x: 500, y: 500 }, house)).toBe(false)
  const selectable = new Set(['lawn', 'house'])
  expect(findTopShapeAtPoint([house, lawn], selectable, { x: 2500, y: 2500 }, 'Дом')?.id).toBe('house')
  expect(findTopShapeAtPoint([house, lawn], selectable, { x: 2500, y: 2500 })?.id).toBe('lawn')
})

it('selectAll selects all visible unlocked objects and skips hidden or locked layers', () => {
  const first = mark(1000, 1000)
  const second = { ...mark(3000, 3000), layerId: 'buildings' as const }
  const hidden = { ...mark(5000, 5000), layerId: 'surfaces' as const }
  const original = createProject(20_000, 30_000)
  const project = {
    ...original,
    shapes: [first, second, hidden],
    layers: original.layers.map((layer) => ({
      ...layer,
      visible: layer.id !== 'surfaces',
      locked: layer.id === 'buildings',
    })),
  }
  const selection = useSelection(() => project, () => undefined)
  expect(selection.selectAll()).toBe(1)
  expect(selection.selectedIds.value).toEqual([first.id])
})

it('applies cascade group/object visibility and locking, creates/dissolves cross-layer groups, and reorders shapes', () => {
  const bed = { ...createObject({ id: 'bed', kind: 'rectangle', origin: { x: 0, y: 0 }, widthMm: 3000, lengthMm: 2000, angle: 0 }, 'surfaces'), name: 'Клумба' }
  const shrub = { ...mark(1500, 1000), name: 'Куст' }
  let doc: ProjectDocument = {
    ...createProject(20_000, 30_000),
    shapes: [bed, shrub],
    annotations: [{ id: 'note-1', kind: 'text', text: 'Метка', position: { x: 500, y: 500 }, sizeMm: 3, angle: 0 }],
  }
  const selection = useSelection(() => doc, (next) => { doc = next })
  selection.select(bed.id)
  selection.select(shrub.id, true)
  const created = selection.groupSelection('Миксбордер')
  expect(created?.name).toBe('Миксбордер')
  expect(doc.shapes.every((item) => item.groupId === created?.id)).toBe(true)

  selection.clear()
  selection.select(bed.id)
  expect(selection.selectedIds.value).toEqual([bed.id, shrub.id])

  selection.toggleGroup(created!.id, 'visible')
  expect(visibleObjects(doc)).toHaveLength(0)

  selection.toggleGroup(created!.id, 'visible')
  selection.toggleObject(shrub.id, 'locked')
  selection.select(bed.id)
  expect(selection.selectedIds.value).toEqual([bed.id])

  doc.annotations[0].visible = false
  expect(visibleAnnotations(doc)).toHaveLength(0)

  const reordered = moveShapeInOrder(doc.shapes, bed.id, shrub.id, 'after')
  expect(reordered.map(({ id }) => id)).toEqual([shrub.id, bed.id])

  selection.ungroupSelection(created!.id)
  expect(doc.groups).toHaveLength(0)
  expect(pruneEmptyGroups(doc).groups).toHaveLength(0)
})

it('moves an object to the front or back edge within its layer', () => {
  const s1 = { ...createObject({ id: 's1', kind: 'rectangle', origin: { x: 0, y: 0 }, widthMm: 1000, lengthMm: 1000, angle: 0 }, 'surfaces'), name: 'S1' }
  const b1 = { ...createObject({ id: 'b1', kind: 'rectangle', origin: { x: 0, y: 0 }, widthMm: 1000, lengthMm: 1000, angle: 0 }, 'buildings'), name: 'B1' }
  const s2 = { ...createObject({ id: 's2', kind: 'rectangle', origin: { x: 0, y: 0 }, widthMm: 1000, lengthMm: 1000, angle: 0 }, 'surfaces'), name: 'S2' }
  const s3 = { ...createObject({ id: 's3', kind: 'rectangle', origin: { x: 0, y: 0 }, widthMm: 1000, lengthMm: 1000, angle: 0 }, 'surfaces'), name: 'S3' }
  const shapes = [s1, b1, s2, s3]

  const toFront = moveObjectToLayerEdge(shapes, 's1', 'front')
  expect(toFront.filter((item) => item.layerId === 'surfaces').map(({ id }) => id)).toEqual(['s2', 's3', 's1'])
  expect(moveObjectToLayerEdge(toFront, 's1', 'front')).toEqual(toFront)

  const toBack = moveObjectToLayerEdge(toFront, 's1', 'back')
  expect(toBack.filter((item) => item.layerId === 'surfaces').map(({ id }) => id)).toEqual(['s1', 's2', 's3'])
})
