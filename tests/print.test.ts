import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'
import { PDFDocument, PrintScaling } from 'pdf-lib'
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { createProject } from '../src/domain/project'
import { createObject } from '../src/domain/scene'
import { buildSheet } from '../src/print/layout'
import { defaultPrintSettings } from '../src/domain/printSettings'
import { catalog, placeSample } from '../src/catalog/catalog'
import { loadPrintFont, writePdf } from '../src/print/pdf'

const require = createRequire(import.meta.url)
const fontPath = require.resolve('@expo-google-fonts/noto-sans/400Regular/NotoSans_400Regular.ttf')
const fontBytes = await readFile(fontPath)
const font = await loadPrintFont(fontBytes)

describe('sheet layout', () => {
  const project = createProject(20_000, 30_000)

  it('uses the smallest scale denominator that fits and flags clipping at 1:100', () => {
    const auto = buildSheet(project, defaultPrintSettings, font.measure)
    expect(auto.denominator).toBe(200)
    expect(auto.fits).toBe(true)

    const manual = buildSheet(project, {
      ...defaultPrintSettings, denominator: 100,
    }, font.measure)
    expect(manual.denominator).toBe(100)
    expect(manual.fits).toBe(false)
    expect(manual.suggestedDenominator).toBe(200)
  })

  it('keeps preferred orientation on ties and chooses a better one when it fits a closer scale', () => {
    const wide = createProject(22_000, 12_000)
    const sheet = buildSheet(wide, defaultPrintSettings, font.measure)
    expect(sheet.orientation).toBe('landscape')
    expect(sheet.denominator).toBe(100)

    const small = buildSheet(createProject(1000, 1000), defaultPrintSettings, font.measure)
    expect(small.orientation).toBe('portrait')
  })

  it('reserves more space for a wrapping title and handles no scale fitting', () => {
    const short = buildSheet(project, defaultPrintSettings, font.measure)
    const long = buildSheet({
      ...project, title: 'Посадочный план садового участка '.repeat(8).trim(),
    }, defaultPrintSettings, font.measure)
    expect(long.planArea.top).toBeGreaterThan(short.planArea.top)

    const large = buildSheet(createProject(10_000_000, 10_000_000), defaultPrintSettings, font.measure)
    expect(large.fits).toBe(false)
    expect(large.suggestedDenominator).toBeUndefined()
  })

  it('includes the footprint of a long Cyrillic label and rejects an oversized legend', () => {
    const labelled = buildSheet({
      ...project,
      annotations: [{
        id: 'outside', kind: 'text', position: { x: 25_000, y: 25_000 },
        text: 'Существующее плодовое дерево возле восточной границы участка',
        sizeMm: 3.2, angle: 0,
      }],
    }, { ...defaultPrintSettings, orientation: 'portrait' }, font.measure)
    expect(labelled.fits).toBe(true)
    expect(labelled.denominator).toBeGreaterThan(200)
    const tree = catalog.find(({ family }) => family === 'tree')!
    const shapes = Array.from({ length: 60 }, (_, index) => ({
      ...placeSample(tree, { x: 1000, y: 1000 }),
      plant: { species: `Плодовое дерево ${index}`, symbol: 'canopy' as const },
    }))
    const overflow = buildSheet({ ...project, shapes }, defaultPrintSettings, font.measure)
    expect(overflow.fits).toBe(false)
    expect(overflow.error).toContain('Легенда')
  })
})

describe('recorded PDF geometry', () => {
  it.each([
    { format: 'A4', orientation: 'portrait', width: 210, height: 297 },
    { format: 'A3', orientation: 'landscape', width: 420, height: 297 },
  ] as const)('measures a physical $format $orientation sheet and 100 mm test edges', async ({
    format, orientation, width, height,
  }) => {
    const project = { ...createProject(10_000, 10_000), title: 'Контрольный участок' }
    const sheet = buildSheet(project, {
      ...defaultPrintSettings, format, orientation, denominator: 100,
    }, font.measure)
    const bytes = await writePdf(sheet, fontBytes)
    const task = getDocument({ data: bytes, useSystemFonts: false })
    try {
      const pdf = await task.promise
      expect(pdf.numPages).toBe(1)
      const page = await pdf.getPage(1)
      const [, , widthPt, heightPt] = page.view
      expect(widthPt * 25.4 / 72).toBeCloseTo(width, 2)
      expect(heightPt * 25.4 / 72).toBeCloseTo(height, 2)

      const operators = await page.getOperatorList()
      const edges: Array<{ dx: number; dy: number }> = []
      operators.fnArray.forEach((op, index) => {
        if (op !== OPS.constructPath) return
        const [commands, coords] = operators.argsArray[index] as [number[], number[]]
        let previous: number[] | undefined
        let offset = 0
        for (const command of commands) {
          if (command !== OPS.moveTo && command !== OPS.lineTo) break
          const point = coords.slice(offset, offset + 2)
          if (command === OPS.lineTo && previous) {
            edges.push({
              dx: Math.abs(point[0] - previous[0]) * 25.4 / 72,
              dy: Math.abs(point[1] - previous[1]) * 25.4 / 72,
            })
          }
          previous = point
          offset += 2
        }
      })
      expect(edges.filter(({ dx, dy }) => Math.abs(dx - 100) < 0.1 && dy < 0.1)).toHaveLength(3)
      expect(edges.filter(({ dx, dy }) => Math.abs(dy - 100) < 0.1 && dx < 0.1)).toHaveLength(2)
      const text = await page.getTextContent()
      expect(text.items.some((item) => 'str' in item && item.str.includes(project.title))).toBe(true)
    } finally {
      await task.destroy()
    }
  })

  it('exports an unfilled curved walkway as a masked vector outline with its own opacity', async () => {
    const project = createProject(20_000, 30_000)
    const arc = createObject({
      id: 'arc-path',
      kind: 'line',
      vertices: [
        { id: 'a1', x: 2000, y: 5000, bendMm: 1200 },
        { id: 'a2', x: 10_000, y: 5000 },
      ],
    }, 'surfaces')
    const arcLine = {
      ...arc,
      style: { ...arc.style, fillEnabled: false, strokeOpacity: .4 },
      pathWidthMm: 1000,
    }
    const sheet = buildSheet({ ...project, shapes: [arcLine] }, {
      ...defaultPrintSettings, denominator: 200,
    }, font.measure)
    const bytes = await writePdf(sheet, fontBytes)
    const task = getDocument({ data: bytes, useSystemFonts: false })
    try {
      const pdf = await task.promise
      const page = await pdf.getPage(1)
      const operators = await page.getOperatorList()
      const graphicsStates = operators.argsArray.flatMap((args, index) =>
        operators.fnArray[index] === OPS.setGState ? args[0] as Array<[string, unknown]> : [],
      )
      expect(graphicsStates).toContainEqual(['SMask', true])
      expect(graphicsStates).toContainEqual(['CA', .4])
      let curves = 0
      operators.fnArray.forEach((op, index) => {
        if (op !== OPS.constructPath) return
        const [commands] = operators.argsArray[index] as [number[], number[]]
        curves += commands.filter((cmd) => cmd === OPS.curveTo).length
      })
      expect(curves).toBeGreaterThan(0)
    } finally {
      await task.destroy()
    }
  })
})

it('prints raster backdrops and uses even-odd paths for holes', async () => {
  const { booleanShapes } = await import('../src/geometry/booleanOps')
  const project = createProject(20000, 30000)
  const outer = createObject({ id: 'outside', kind: 'rectangle', origin: { x: 1000, y: 1000 }, widthMm: 10000, lengthMm: 10000, angle: 0 })
  const cutter = createObject({ id: 'cut', kind: 'rectangle', origin: { x: 3000, y: 3000 }, widthMm: 4000, lengthMm: 4000, angle: 0 })
  const result = booleanShapes(outer, cutter, 'difference')
  if (!result.ok) throw new Error(result.error)
  project.shapes = result.value
  project.backdrop = { dataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==',
    widthPx: 1, heightPx: 1, origin: { x: 0, y: 30000 }, mmPerPixel: 10000, angle: 0, opacity: .5, visible: true, locked: true }
  const sheet = buildSheet(project, defaultPrintSettings, font.measure)
  expect(sheet.plan[0].kind).toBe('image')
  const pdf = await getDocument({ data: await writePdf(sheet, fontBytes), useSystemFonts: true }).promise
  const page = await pdf.getPage(1)
  const operators = (await page.getOperatorList()).fnArray
  expect(operators).toContain(OPS.eoFill)
  expect(operators.some(op => op === OPS.paintImageXObject || op === OPS.paintInlineImageXObject)).toBe(true)
  await pdf.destroy()
})

it('writes the configured stamp and territory balance into the PDF within the sheet', async () => {
  const project = createProject(20000, 30000)
  const settings = { ...defaultPrintSettings, balance: true, stamp: { project: 'Сад у реки', customer: 'Иванов', date: '08.12.2026', sheet: '2' } }
  const sheet = buildSheet(project, settings, font.measure)
  expect(sheet.fits).toBe(true)
  const bytes = await writePdf(sheet, fontBytes)
  const pdf = await getDocument({ data: bytes.slice(), useSystemFonts: true }).promise
  try {
    const page = await pdf.getPage(1)
    const content = await page.getTextContent()
    const text = content.items.flatMap(item => 'str' in item ? [item.str] : []).join(' ')
    expect(text).toContain('Заказчик: Иванов')
    expect(text).toContain('Сад у реки')
    expect(text).toContain('Баланс территории')
    expect(text).toContain('600 м²')
    expect(text).toContain(`Масштаб 1:${sheet.denominator}`)
    for (const mark of sheet.sheetMarks) {
      if (mark.kind !== 'text') continue
      expect(mark.position.y).toBeLessThan(sheet.height - sheet.marginMm)
      expect(mark.position.x + font.measure(mark.text, mark.size)).toBeLessThanOrEqual(sheet.width - sheet.marginMm + .01)
    }
  } finally { await pdf.destroy() }
})

it('places the scale bar and 100 mm control line on a single footer row on A4 portrait', () => {
  const project = createProject(20_000, 30_000)
  const sheet = buildSheet(project, { ...defaultPrintSettings, format: 'A4', orientation: 'portrait', denominator: 200 }, font.measure)
  const footerLines = sheet.sheetMarks.filter(
    (mark): mark is Extract<typeof mark, { kind: 'line' }> =>
      mark.kind === 'line' && Math.abs(mark.start.y - mark.end.y) < 0.01 && mark.start.y > sheet.planArea.top + sheet.planArea.height,
  )
  const controlLine = footerLines.find((line) => Math.abs(Math.abs(line.end.x - line.start.x) - 100) < 0.01)
  const scaleLine = footerLines.find((line) => Math.abs(line.start.x - sheet.marginMm) < 0.01 && Math.abs(line.end.x - line.start.x) <= 45)
  expect(controlLine).toBeDefined()
  expect(scaleLine).toBeDefined()
  expect(controlLine!.start.y).toBeCloseTo(scaleLine!.start.y, 4)
  expect(sheet.planArea.height).toBeGreaterThan(235)
})

it('exports the free legend at its paper coordinates after the plan', async () => {
  const project = createProject(20_000, 20_000)
  project.shapes.push(placeSample(catalog.find(s => s.family === 'tree')!, { x: 2000, y: 2000 }))
  const sheet = buildSheet(project, {
    ...defaultPrintSettings, denominator: 200, legendPlacement: 'free',
    legendPosition: { x: 18, y: 45 }, legendWidthMm: 80, planOffset: { x: 5, y: -2 },
  }, font.measure)
  expect(sheet.fits).toBe(true)
  const pdf = await getDocument({ data: await writePdf(sheet, fontBytes), useSystemFonts: true }).promise
  try {
    const page = await pdf.getPage(1)
    const content = await page.getTextContent()
    const title = content.items.find(item => 'str' in item && item.str === 'Условные обозначения')
    expect(title && 'transform' in title).toBe(true)
    if (title && 'transform' in title) {
      expect(title.transform[4] * 25.4 / 72).toBeCloseTo(21, 2)
      expect(sheet.height - title.transform[5] * 25.4 / 72).toBeCloseTo(51, 2)
    }
  } finally {
    await pdf.destroy()
  }
})

it.each(['A4', 'A3'] as const)('keeps the control bar at 100 mm and a 13 m edge at 100 mm at 1:130 on %s', async (format) => {
  const sheet = buildSheet(createProject(13_000, 13_000), {
    ...defaultPrintSettings, format, orientation: 'landscape', denominator: 130,
  }, font.measure)
  expect(sheet.fits).toBe(true)
  expect(sheet.denominator).toBe(130)
  const pdf = await getDocument({ data: await writePdf(sheet, fontBytes), useSystemFonts: false }).promise
  try {
    const page = await pdf.getPage(1)
    const operators = await page.getOperatorList()
    const lengths: number[] = []
    operators.fnArray.forEach((op, index) => {
      if (op !== OPS.constructPath) return
      const [commands, coords] = operators.argsArray[index] as [number[], number[]]
      let previous: number[] | undefined
      let offset = 0
      for (const command of commands) {
        if (command !== OPS.moveTo && command !== OPS.lineTo) break
        const point = coords.slice(offset, offset + 2)
        if (command === OPS.lineTo && previous && Math.abs(point[1] - previous[1]) < .01) {
          lengths.push(Math.abs(point[0] - previous[0]) * 25.4 / 72)
        }
        previous = point
        offset += 2
      }
    })
    expect(lengths.filter(length => Math.abs(length - 100) < .01)).toHaveLength(3)
    expect(page.view[2] * 25.4 / 72).toBeCloseTo(format === 'A3' ? 420 : 297, 3)
    expect(page.view[3] * 25.4 / 72).toBeCloseTo(format === 'A3' ? 297 : 210, 3)
  } finally {
    await pdf.destroy()
  }
})

it('requests actual-size printing in the PDF viewer preferences', async () => {
  const sheet = buildSheet(createProject(13_000, 13_000), {
    ...defaultPrintSettings, denominator: 130,
  }, font.measure)
  const pdf = await PDFDocument.load(await writePdf(sheet, fontBytes))
  expect(pdf.catalog.getOrCreateViewerPreferences().getPrintScaling()).toBe(PrintScaling.None)
})
