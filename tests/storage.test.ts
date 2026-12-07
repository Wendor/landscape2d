import { describe, expect, it } from 'vitest'
import { createProject, defaultPlotStyle, resizePlot } from '../src/domain/project'
import { createObject } from '../src/domain/scene'
import { startHistory, commit, undo, redo } from '../src/editor/history'
import { readProject, serializeProject } from '../src/storage/format'

describe('project history', () => {
  it('restores geometry in both directions and discards redo when a new edit is made', () => {
    const original = createProject(20_000, 30_000)
    const update = resizePlot(original, 15_000, 30_000)
    if (!update.ok) throw new Error(update.error)
    const changed = commit(startHistory(original), update.value)
    const reversed = undo(changed)
    expect(reversed.present).toEqual(original)
    expect(redo(reversed).present).toEqual(update.value)
    const alternate = resizePlot(original, 12_500, 30_000)
    if (!alternate.ok) throw new Error(alternate.error)
    expect(redo(commit(reversed, alternate.value)).present).toEqual(alternate.value)
  })
})

describe('project files', () => {
  const project = createProject(20_000, 30_000)

  it('round-trips print settings, IDs, groups and object visibility states in schema v4', () => {
    const groupId = 'group-1'
    const source = {
      ...project, title: '<Обмер участка>',
      plot: { ...project.plot, origin: { x: -250, y: 0 } },
      plotStyle: { ...defaultPlotStyle, fillEnabled: false, printFill: true },
      groups: [{ id: groupId, name: 'Клумба у террасы', visible: true, locked: true }],
      shapes: [
        {
          ...createObject({
            id: 'ell-1', kind: 'ellipse', center: { x: 4000, y: 5000 }, radiusXMm: 2000, radiusYMm: 1000, angle: 15,
          }),
          showLabel: true,
          showArea: true,
          visible: false,
          locked: true,
          groupId,
          style: {
            ...createObject({ id: 'tmp', kind: 'circle', center: { x: 0, y: 0 }, radiusMm: 100 }).style,
            fillEnabled: false, strokeOpacity: .4,
          },
        },
      ],
      annotations: [
        {
          id: 'note-1', kind: 'text' as const, text: 'Миксбордер', position: { x: 4200, y: 5200 },
          sizeMm: 3, angle: 0, visible: false, locked: true, groupId,
        },
      ],
      printSettings: { ...project.printSettings, format: 'A3' as const, denominator: 250 },
    }
    expect(readProject(serializeProject(source))).toEqual({ ok: true, value: source })

    const v3 = { ...project, schemaVersion: 3 }
    const { groups: _omit, ...legacyV3 } = v3
    void _omit
    expect(readProject(JSON.stringify(legacyV3))).toEqual({ ok: true, value: project })
  })

  it('rejects unknown versions, duplicate IDs and invalid geometry before restoring', () => {
    expect(readProject('{"schemaVersion":1')).toMatchObject({ ok: false })
    expect(readProject(JSON.stringify({ ...project, schemaVersion: 40 })))
      .toMatchObject({ ok: false, error: expect.stringContaining('40') })
    for (const plot of [
      { ...project.plot, id: project.id },
      { ...project.plot, widthMm: -1 },
      { ...project.plot, origin: { x: 0, y: null } },
    ]) {
      expect(readProject(JSON.stringify({ ...project, plot }))).toMatchObject({ ok: false })
    }
  })
})
