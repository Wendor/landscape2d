import { gzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { createProject, defaultPlotStyle, defaultSetbackSettings, resizePlot } from '../src/domain/project'
import { createObject } from '../src/domain/scene'
import { startHistory, commit, undo, redo } from '../src/editor/history'
import { crc32, packProjectArchive, unpackProjectArchive } from '../src/storage/archive'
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
          labelLayout: { sizeMm: 3.4, offset: { x: 500, y: -300 }, angle: 25, color: '#a3362b', fontFamily: 'serif' as const, bold: true, italic: true },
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
          sizeMm: 3, angle: 0, color: '#2b5876', fontFamily: 'mono' as const, bold: true, italic: true,
          visible: false, locked: true, groupId,
        },
      ],
      printSettings: { ...project.printSettings, format: 'A3' as const, denominator: 250 },
      setbacks: { ...defaultSetbackSettings, enabled: true, houseMm: 3500 },
    }
    expect(readProject(serializeProject(source))).toEqual({ ok: true, value: source })
    expect(readProject(JSON.stringify({ ...project, setbacks: { ...defaultSetbackSettings, houseMm: -10 } })))
      .toMatchObject({ ok: false })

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

describe('compressed project archive', () => {
  it('packs and unpacks ZIP archives with and without raster backdrop, saving space', async () => {
    const project = createProject(20_000, 30_000)
    project.title = 'Архивный сад'
    project.shapes = Array.from({ length: 40 }, (_, index) => ({
      ...createObject({
        id: `obj-${index}`,
        kind: 'rectangle',
        origin: { x: index * 300, y: 1000 },
        widthMm: 200,
        lengthMm: 500,
        angle: 0,
      }),
      name: `Грядка ${index + 1}`,
    }))
    const rawImage = Buffer.alloc(1200, 0x7a).toString('base64')
    project.backdrop = {
      dataUrl: `data:image/png;base64,${rawImage}`,
      widthPx: 200,
      heightPx: 150,
      origin: { x: 0, y: 30_000 },
      mmPerPixel: 100,
      angle: 0,
      opacity: 0.7,
      visible: true,
      locked: false,
    }

    const packed = await packProjectArchive(project)
    expect(packed[0]).toBe(0x50)
    expect(packed[1]).toBe(0x4b)
    expect(packed[2]).toBe(0x03)
    expect(packed[3]).toBe(0x04)

    const plainSize = new TextEncoder().encode(serializeProject(project)).byteLength
    expect(packed.byteLength).toBeLessThan(plainSize * 0.5)

    const unpacked = await unpackProjectArchive(packed)
    expect(unpacked).toEqual({ ok: true, value: project })
  })

  it('auto-detects GZIP and plain UTF-8 JSON payloads', async () => {
    const project = createProject(15_000, 25_000)
    const jsonBytes = new TextEncoder().encode(serializeProject(project))
    const gzipped = new Uint8Array(gzipSync(jsonBytes))

    expect(await unpackProjectArchive(gzipped)).toEqual({ ok: true, value: project })
    expect(await unpackProjectArchive(jsonBytes)).toEqual({ ok: true, value: project })
  })

  it('rejects empty, corrupted CRC, or malformed archives cleanly', async () => {
    expect(await unpackProjectArchive(new Uint8Array())).toMatchObject({ ok: false })
    expect(await unpackProjectArchive(new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3]))).toMatchObject({ ok: false })
    expect(await unpackProjectArchive(new Uint8Array([0x1f, 0x8b, 0x08, 0, 1, 2]))).toMatchObject({ ok: false })

    const project = createProject(10_000, 10_000)
    const packed = await packProjectArchive(project)
    const view = new DataView(packed.buffer, packed.byteOffset, packed.byteLength)
    const corrupted = packed.slice()
    corrupted[55] ^= 0xff
    expect(crc32(new Uint8Array([1, 2, 3]))).not.toBe(0)
    expect(view.getUint32(0, true)).toBe(0x04034b50)
    expect(await unpackProjectArchive(corrupted)).toMatchObject({ ok: false })
  })
})
