import { territoryBalance } from '../domain/balance'
import { catalog } from '../catalog/catalog'
import type { Orientation, PrintSettings } from '../domain/printSettings'
import type { ProjectDocument } from '../domain/project'
import { formatMeasurement, formatMetres } from '../domain/units'
import { boundsOf, rotatePoint } from '../geometry/primitives'
import { plantingLegend } from '../render/legend'
import { markBounds, offsetMark, paperLine, paperPath, paperText, planMarks, plantMarks } from './scene'
import type { MeasureText, PaperMark } from './scene'

export const denominators = [10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 5000] as const
const paperSizes = { A4: [210, 297], A3: [297, 420] } as const
const TITLE_SIZE_MM = 5
const TITLE_LEADING_MM = 7
const FOOTER_HEIGHT_MM = 28
const CONTROL_LENGTH_MM = 100

interface PaperBounds {
  left: number
  top: number
  width: number
  height: number
}

export interface PrintSheet {
  width: number
  height: number
  orientation: Orientation
  denominator: number
  fits: boolean
  error?: string
  suggestedDenominator?: number
  marginMm: number
  planArea: PaperBounds
  planBounds: PaperBounds
  legendArea?: PaperBounds
  legendMarks: PaperMark[]
  plan: PaperMark[]
  sheetMarks: PaperMark[]
}

function wrapText(title: string, maxWidth: number, measure: MeasureText, size: number): string[] {
  if (maxWidth <= 0) return []
  const lines: string[] = []
  let current = ''
  for (const word of title.trim().split(/\s+/u)) {
    const next = current ? `${current} ${word}` : word
    if (measure(next, size) <= maxWidth) {
      current = next
      continue
    }
    if (current) lines.push(current)
    current = ''
    for (const character of word) {
      if (current && measure(current + character, size) > maxWidth) {
        lines.push(current)
        current = ''
      }
      current += character
    }
  }
  if (current) lines.push(current)
  return lines
}

function compose(
  project: ProjectDocument,
  settings: PrintSettings,
  orientation: Orientation,
  denominator: number,
  measure: MeasureText,
): PrintSheet {
  const size = paperSizes[settings.format]
  const [width, height] = orientation === 'portrait' ? size : [size[1], size[0]]
  const margin = settings.marginMm
  const insideWidth = width - 2 * margin
  const groundMm = 40 * denominator
  const base = 10 ** Math.floor(Math.log10(groundMm))
  const scaleLengthMm = ([5, 2, 1].find((factor) => factor * base <= groundMm) ?? 1) * base
  const scalePaperMm = scaleLengthMm / denominator
  const singleLineFooter = insideWidth >= scalePaperMm + 16 + CONTROL_LENGTH_MM
  const footerHeight = singleLineFooter ? 14 : FOOTER_HEIGHT_MM
  const title = wrapText(project.title || 'План участка', insideWidth - (settings.north ? 25 : 0), measure, TITLE_SIZE_MM)
  const planTop = margin + Math.max(title.length * TITLE_LEADING_MM + 9, settings.north ? 20 : 0)
  const footerTop = height - margin - footerHeight - (settings.stamp ? 28 : 0)
  const groups = settings.legend ? plantingLegend(project) : []
  const freeLegend = settings.legendPlacement === 'free'
  const legendWidth = freeLegend ? settings.legendWidthMm ?? 80 : insideWidth
  const legendSize = 3.2
  const legend = groups.map((group) => ({
    ...group, lines: wrapText(`${group.code ? `${group.code}  ` : ''}${group.species}  ·  ${group.count} шт.`,
      legendWidth - (freeLegend ? 12 : 7), measure, legendSize),
  }))
  const legendTitle = freeLegend ? wrapText('Условные обозначения', legendWidth - 6, measure, 3.5) : ['Условные обозначения']
  const legendHeight = legend.length ? legend.reduce((total, entry) => total + Math.max(5, entry.lines.length * 4.2), 8 + (legendTitle.length - 1) * 4.5) : 0
  const balance = settings.balance ? territoryBalance(project) : undefined
  const balanceHeight = balance ? 19 + balance.rows.length * 6 : 0
  const balanceTop = footerTop - balanceHeight
  const legendTop = balanceTop - (freeLegend ? 0 : legendHeight)
  const planArea = { left: margin, top: planTop, width: insideWidth, height: legendTop - 4 - planTop }

  const original = planMarks(project, denominator, measure, settings.monochrome)
  const footprint = boundsOf(original.length ? original.flatMap((mark) => {
    const { min, max } = markBounds(mark, measure)
    return [min, max]
  }) : [{ x: 0, y: 0 }])
  const planWidth = footprint.max.x - footprint.min.x
  const planHeight = footprint.max.y - footprint.min.y

  const dx = planArea.left + (planArea.width - planWidth) / 2 - footprint.min.x + (settings.planOffset?.x ?? 0)
  const dy = planArea.top + (planArea.height - planHeight) / 2 - footprint.min.y + (settings.planOffset?.y ?? 0)
  const planBounds = { left: footprint.min.x + dx, top: footprint.min.y + dy, width: planWidth, height: planHeight }
  const legendArea = freeLegend && legend.length ? {
    left: settings.legendPosition?.x ?? margin + 3,
    top: settings.legendPosition?.y ?? planTop + 3,
    width: legendWidth, height: legendHeight + 6,
  } : undefined
  const outside = (box: PaperBounds, area: PaperBounds) => box.left < area.left - .001 || box.top < area.top - .001
    || box.left + box.width > area.left + area.width + .001 || box.top + box.height > area.top + area.height + .001

  const invalidPaper = !Number.isFinite(margin) || margin < 0
    || planArea.width < CONTROL_LENGTH_MM || planArea.height <= 0
  const error = invalidPaper
    ? legend.length ? 'Легенда и заголовок не помещаются. Отключите легенду или выберите больший лист.'
      : 'Уменьшите поля или выберите лист, на котором помещаются заголовок и шкала.'
    : legendArea && outside(legendArea, { left: margin, top: planTop, width: insideWidth, height: balanceTop - planTop })
      ? 'Легенда выходит за границы печатной области. Переместите её или уменьшите ширину.'
    : outside(planBounds, planArea)
      ? 'План выходит за границы печатной области.'
      : undefined

  const plan: PaperMark[] = []
  const sheetMarks: PaperMark[] = []
  const legendMarks: PaperMark[] = []
  const line = (x1: number, y1: number, x2: number, y2: number, widthMm: number) => {
    sheetMarks.push(paperLine({ x: x1, y: y1 }, { x: x2, y: y2 }, widthMm))
  }
  if (!invalidPaper) {
    title.forEach((text, index) => {
      sheetMarks.push(paperText(text, { x: margin, y: margin + TITLE_SIZE_MM + index * TITLE_LEADING_MM }, TITLE_SIZE_MM))
    })
    sheetMarks.push(paperText(`Масштаб 1:${denominator}`, { x: margin, y: planTop - 5 }, 3.5))
    if (settings.grid) {
      const area = { left: planArea.left, right: planArea.left + planArea.width, top: planArea.top, bottom: planArea.top + planArea.height }
      const step = 10
      const firstX = area.left + ((dx - area.left) % step + step) % step
      const firstY = area.top + ((dy - area.top) % step + step) % step
      for (let x = firstX; x <= area.right; x += step) sheetMarks.push(
        paperLine({ x, y: area.top }, { x, y: area.bottom }, .12, '#d6dcd7'))
      for (let y = firstY; y <= area.bottom; y += step) sheetMarks.push(
        paperLine({ x: area.left, y }, { x: area.right, y }, .12, '#d6dcd7'))
    }
    plan.push(...original.map((mark) => offsetMark(mark, dx, dy)))

    if (legend.length) {
      const marks = freeLegend ? legendMarks : sheetMarks
      const legendX = legendArea ? legendArea.left + 3 : margin
      if (legendArea) {
        marks.push(paperPath({ id: 'legend-background', kind: 'rectangle',
          origin: { x: legendArea.left, y: legendArea.top }, widthMm: legendArea.width, lengthMm: legendArea.height, angle: 0,
          family: 'figure', name: '', layerId: 'notes',
          style: { fill: '#ffffff', opacity: 1, pattern: 'solid', stroke: '#ffffff', strokeMm: 0, strokeType: 'solid' },
        }, point => point, 1, false))
      }
      let y = legendArea ? legendArea.top + 6 : legendTop + 1
      legendTitle.forEach((text, index) => marks.push(paperText(text, { x: legendX, y: y + index * 4.5 }, 3.5)))
      y += 5 + (legendTitle.length - 1) * 4.5
      for (const entry of legend) {
        const center = { x: legendX + 2, y: y - 1.05 }
        if (entry.exemplar.kind === 'circle') {
          const symbol = { ...entry.exemplar, center: { x: 0, y: 0 }, radiusMm: 1.4 }
          marks.push(paperPath(symbol, (point) => ({ x: center.x + point.x, y: center.y + point.y }), 1, settings.monochrome))
          marks.push(...plantMarks(symbol, center, 1.4, undefined, measure, settings.monochrome))
        }
        entry.lines.forEach((text, index) => {
          marks.push(paperText(text, { x: legendX + 6, y: y + index * 4.2 }, legendSize))
        })
        y += Math.max(5, entry.lines.length * 4.2)
      }
    }

    if (balance) {
      const top = balanceTop + 9
      sheetMarks.push(paperText('Баланс территории', { x: margin, y: balanceTop + 1 }, 3.5))
      sheetMarks.push(paperText(`Участок: ${formatMeasurement(balance.plotAreaM2)} м² · Растений: ${balance.plantCount} шт.`, { x: margin, y: balanceTop + 6 }, 3))
      const columns = [0, .4, .57, .7, .85, 1].map(f => margin + insideWidth * f)
      const rows = [['Категория', 'Площадь, м²', 'Доля, %', 'Длина, м', 'Кол-во'], ...balance.rows.map(row => [
        catalog.find(s => s.family === row.family)?.name ?? 'Фигуры',
        formatMeasurement(row.areaM2), formatMeasurement(row.percent), formatMeasurement(row.lengthM), String(row.count),
      ])]
      rows.forEach((cells, row) => {
        const y = top + row * 6
        line(margin, y, width - margin, y, .15)
        cells.forEach((text, col) => {
          const available = columns[col + 1] - columns[col] - 3
          let clipped = text
          while (clipped.length && measure(clipped, 2.8) > available) clipped = clipped.slice(0, -1)
          sheetMarks.push(paperText(clipped, { x: columns[col] + 1.5, y: y + 4 }, 2.8))
        })
      })
      const bottom = top + rows.length * 6
      line(margin, bottom, width - margin, bottom, .15)
      columns.forEach(x => line(x, top, x, bottom, .15))
    }

    if (settings.stamp) {
      const x = width - margin - Math.min(140, insideWidth)
      const right = width - margin
      const top = height - margin - 24
      const rows = [settings.stamp.project || project.title, `Заказчик: ${settings.stamp.customer}`, `Дата: ${settings.stamp.date} · Масштаб 1:${denominator} · Лист: ${settings.stamp.sheet}`]
      line(x, top, right, top, .25)
      line(x, top, x, height - margin, .25)
      line(right, top, right, height - margin, .25)
      rows.forEach((text, index) => {
        const y = top + index * 8 + 5
        const available = right - x - 4
        let clipped = text
        while (clipped.length && measure(clipped, 3) > available) clipped = clipped.slice(0, -1)
        sheetMarks.push(paperText(clipped, { x: x + 2, y }, 3))
        line(x, top + (index + 1) * 8, right, top + (index + 1) * 8, .2)
      })
    }

    if (settings.north) {
      const center = { x: width - margin - 10, y: margin + 8 }
      const turn = (x: number, y: number) => rotatePoint({ x: center.x + x, y: center.y + y }, center, settings.northAngle)
      const tip = turn(0, -6)
      const bottom = turn(0, 6)
      sheetMarks.push(
        paperLine(tip, bottom, .3), paperLine(tip, turn(-2, -1), .3), paperLine(tip, turn(2, -1), .3),
        paperText('С', { x: tip.x - 1.1, y: tip.y - 1.3 }, 3.2),
      )
    }

    if (singleLineFooter) {
      const barY = footerTop + 7
      line(margin, barY, margin + scalePaperMm, barY, .25)
      line(margin, barY - 1, margin, barY + 1, .25)
      line(margin + scalePaperMm, barY - 1, margin + scalePaperMm, barY + 1, .25)
      sheetMarks.push(
        paperText('0', { x: margin, y: barY - 2 }, 3),
        paperText(formatMetres(scaleLengthMm), { x: margin + scalePaperMm, y: barY - 2 }, 3),
      )

      const controlX = width - margin - CONTROL_LENGTH_MM
      line(controlX, barY, controlX + CONTROL_LENGTH_MM, barY, .25)
      line(controlX, barY - 1, controlX, barY + 1, .25)
      line(controlX + CONTROL_LENGTH_MM, barY - 1, controlX + CONTROL_LENGTH_MM, barY + 1, .25)
      sheetMarks.push(paperText('Контрольный отрезок 100 мм', { x: controlX, y: barY - 2 }, 3))
    } else {
      const scaleY = footerTop + 6
      line(margin, scaleY, margin + scalePaperMm, scaleY, .25)
      line(margin, scaleY - 1, margin, scaleY + 1, .25)
      line(margin + scalePaperMm, scaleY - 1, margin + scalePaperMm, scaleY + 1, .25)
      sheetMarks.push(
        paperText('0', { x: margin, y: scaleY - 2 }, 3),
        paperText(formatMetres(scaleLengthMm), { x: margin + scalePaperMm, y: scaleY - 2 }, 3),
      )

      const controlY = footerTop + 16
      line(margin, controlY, margin + CONTROL_LENGTH_MM, controlY, .25)
      line(margin, controlY - 1, margin, controlY + 1, .25)
      line(margin + CONTROL_LENGTH_MM, controlY - 1, margin + CONTROL_LENGTH_MM, controlY + 1, .25)
      sheetMarks.push(paperText('Контрольный отрезок 100 мм', { x: margin, y: controlY + 6 }, 3))
    }
  }
  return { width, height, orientation, denominator, fits: !error, error, marginMm: margin, planArea, planBounds, legendArea, legendMarks, plan, sheetMarks }
}

export function buildSheet(
  project: ProjectDocument,
  settings: PrintSettings,
  measure: MeasureText,
): PrintSheet {
  const widths = new Map<string, number>()
  const memoMeasure: MeasureText = (text, size) => {
    const key = `${size}\u0000${text}`
    const width = widths.get(key) ?? measure(text, size)
    widths.set(key, width)
    return width
  }
  const preferred = settings.preferredOrientation
  const orientations: Orientation[] = settings.orientation === 'auto'
    ? [preferred, preferred === 'portrait' ? 'landscape' : 'portrait']
    : [settings.orientation]

  function candidates(denominator: number) {
    return orientations.map((orientation) => compose(project, settings, orientation, denominator, memoMeasure))
  }

  const manualDenominator = settings.denominator
  if (manualDenominator !== null) {
    if (!Number.isSafeInteger(manualDenominator) || manualDenominator <= 0) {
      return {
        ...candidates(100)[0], fits: false, error: 'Введите положительный целый знаменатель масштаба.',
      }
    }
    const manual = candidates(manualDenominator)
    const fitting = manual.find((sheet) => sheet.fits)
    if (fitting) return fitting
    if (manual[0].error?.startsWith('Легенда выходит')) return manual[0]
    const suggestion = denominators.find((denominator) =>
      denominator > manualDenominator && candidates(denominator).some((sheet) => sheet.fits),
    )
    const preview = manual[0]
    if (!suggestion && preview.planArea.width >= CONTROL_LENGTH_MM && preview.planArea.height > 0) {
      return {
        ...preview,
        error: `${preview.error} Увеличьте знаменатель масштаба или смените формат либо ориентацию.`,
      }
    }
    return { ...preview, suggestedDenominator: suggestion }
  }

  for (const denominator of denominators) {
    const fitting = candidates(denominator).find((sheet) => sheet.fits)
    if (fitting) return fitting
  }
  const largest = candidates(denominators[denominators.length - 1])[0]
  return { ...largest, error: `${largest.error} Выберите больший лист или задайте масштаб вручную.` }
}
