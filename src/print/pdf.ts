import fontkit from '@pdf-lib/fontkit'
import {
  PDFDocument, PrintScaling, LineCapStyle, LineJoinStyle, appendBezierCurve, clipEvenOdd, PDFOperator, PDFOperatorNames, closePath, degrees, endPath,
  fill, grayscale, lineTo, moveTo, popGraphicsState, pushGraphicsState, rectangle, rgb, setDashPattern, setFillingColor,
  setGraphicsState, setLineCap, setLineJoin, setLineWidth, setStrokingColor, stroke,
} from 'pdf-lib'
import type { PDFName } from 'pdf-lib'
import type { PrintSheet } from './layout'
import { hatches, ink, printDash } from './scene'
import type { PaperLine, PaperMark, PaperPath } from './scene'

const POINTS_PER_MM = 72 / 25.4

async function embedFont(document: PDFDocument, font: Uint8Array) {
  document.registerFontkit(fontkit)
  return document.embedFont(font)
}

export async function loadPrintFont(bytes: Uint8Array) {
  const font = await embedFont(await PDFDocument.create(), bytes)
  return { measure: (text: string, sizeMm: number) => font.widthOfTextAtSize(text, sizeMm) }
}

function color(hex = ink) {
  return rgb(
    Number.parseInt(hex.slice(1, 3), 16) / 255,
    Number.parseInt(hex.slice(3, 5), 16) / 255,
    Number.parseInt(hex.slice(5, 7), 16) / 255,
  )
}

export async function writePdf(sheet: PrintSheet, fontBytes: Uint8Array): Promise<Uint8Array> {
  if (!sheet.fits) throw new RangeError(sheet.error ?? 'Лист не помещается на странице.')
  const document = await PDFDocument.create()
  document.catalog.getOrCreateViewerPreferences().setPrintScaling(PrintScaling.None)
  const font = await embedFont(document, fontBytes)
  const pt = (mm: number) => mm * POINTS_PER_MM
  const y = (mm: number) => pt(sheet.height - mm)
  const page = document.addPage([pt(sheet.width), pt(sheet.height)])
  const opacityStates = new Map<number, PDFName>()

  function opacity(value: number) {
    let name = opacityStates.get(value)
    if (!name) {
      name = page.node.newExtGState('Alpha', document.context.obj({ Type: 'ExtGState', CA: value, ca: value }))
      opacityStates.set(value, name)
    }
    return setGraphicsState(name)
  }

  function pathCommands(path: PaperPath): PDFOperator[] {
    const commands = path.nodes.map(({ point, controls }, index) => {
      if (controls) return appendBezierCurve(
        pt(controls[0].x), y(controls[0].y), pt(controls[1].x), y(controls[1].y), pt(point.x), y(point.y),
      )
      return index === 0 ? moveTo(pt(point.x), y(point.y)) : lineTo(pt(point.x), y(point.y))
    })
    if (path.closed) commands.push(closePath())
    for (const nodes of path.holes ?? []) commands.push(...pathCommands({ ...path, nodes, holes: undefined }))
    return commands
  }

  function line(mark: PaperLine) {
    return [
      setLineWidth(pt(mark.width)), setStrokingColor(color(mark.color)),
      moveTo(pt(mark.start.x), y(mark.start.y)), lineTo(pt(mark.end.x), y(mark.end.y)), stroke(),
    ]
  }

  function walkwayOutlineMask(mark: PaperPath, width: number, commands: PDFOperator[]) {
    const pad = (width + mark.style.strokeMm) / 2 + 1
    const left = pt(mark.bounds.min.x - pad)
    const right = pt(mark.bounds.max.x + pad)
    const bottom = y(mark.bounds.max.y + pad)
    const top = y(mark.bounds.min.y - pad)
    const mask = document.context.flateStream([
      setFillingColor(grayscale(1)), rectangle(left, bottom, right - left, top - bottom), fill(),
      setStrokingColor(grayscale(0)), setLineWidth(pt(width)),
      setLineCap(LineCapStyle.Round), setLineJoin(LineJoinStyle.Round), ...commands, stroke(),
    ].map(String).join('\n'), {
      Type: 'XObject',
      Subtype: 'Form',
      BBox: [left, bottom, right, top],
      Group: { S: 'Transparency', CS: 'DeviceGray', I: true },
      Resources: {},
    })
    const state = document.context.obj({
      Type: 'ExtGState',
      SMask: { S: 'Luminosity', G: document.context.register(mask), BC: [1] },
    })
    return setGraphicsState(page.node.newExtGState('PathOutline', state))
  }

  function path(mark: PaperPath) {
    const commands = pathCommands(mark)
    const style = mark.style
    if (mark.closed && style.fillEnabled !== false && style.opacity > 0) {
      page.pushOperators(pushGraphicsState(), opacity(style.opacity), setFillingColor(color(style.fill)),
        ...commands, PDFOperator.of(PDFOperatorNames.FillEvenOdd), popGraphicsState())
      const hatch = hatches(mark)
      if (hatch.length) page.pushOperators(pushGraphicsState(), opacity(.60 * style.opacity), ...commands,
        clipEvenOdd(), endPath(), ...hatch.flatMap(line), popGraphicsState())
    }
    if (mark.width && style.fillEnabled !== false && style.opacity > 0) page.pushOperators(
      pushGraphicsState(), opacity(style.opacity), setLineWidth(pt(mark.width)), setStrokingColor(color(style.fill)),
      setLineCap(LineCapStyle.Round), setLineJoin(LineJoinStyle.Round),
      ...commands, stroke(), popGraphicsState(),
    )
    const strokeOpacity = style.strokeOpacity ?? 1
    if (style.strokeMm > 0 && strokeOpacity > 0) page.pushOperators(
      pushGraphicsState(), opacity(strokeOpacity),
      ...(mark.width ? [walkwayOutlineMask(mark, mark.width, commands)] : []),
      setLineWidth(pt((mark.width ?? 0) + style.strokeMm)), setStrokingColor(color(style.stroke)),
      setLineCap(LineCapStyle.Round), setLineJoin(LineJoinStyle.Round),
      setDashPattern(printDash[style.strokeType].map(pt), 0), ...pathCommands(mark.outline ? { ...mark, nodes: mark.outline } : mark), stroke(), popGraphicsState(),
    )
  }

  const images = new Map<string, Awaited<ReturnType<PDFDocument['embedPng']>>>()
  for (const mark of [...sheet.sheetMarks, ...sheet.plan, ...sheet.legendMarks]) {
    if (mark.kind === 'image' && !images.has(mark.dataUrl)) images.set(mark.dataUrl,
      mark.dataUrl.startsWith('data:image/jpeg') ? await document.embedJpg(mark.dataUrl) : await document.embedPng(mark.dataUrl))
  }

  function draw(mark: PaperMark) {
    if (mark.kind === 'line') page.pushOperators(...line(mark))
    else if (mark.kind === 'path') path(mark)
    else if (mark.kind === 'image') {
      const a = mark.angle * Math.PI / 180
      page.drawImage(images.get(mark.dataUrl)!, { x: pt(mark.origin.x + mark.height * Math.sin(a)),
        y: y(mark.origin.y + mark.height * Math.cos(a)), width: pt(mark.width), height: pt(mark.height),
        rotate: degrees(mark.angle), opacity: mark.opacity })
    }
    else page.drawText(mark.text, {
      x: pt(mark.position.x), y: y(mark.position.y), size: pt(mark.size),
      font, color: color(mark.color), rotate: degrees(mark.angle ?? 0),
    })
  }
  sheet.sheetMarks.forEach(draw)
  sheet.plan.forEach(draw)
  sheet.legendMarks.forEach(draw)
  return document.save()
}
