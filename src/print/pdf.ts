import fontkit from '@pdf-lib/fontkit'
import {
  PDFDocument, LineCapStyle, LineJoinStyle, appendBezierCurve, clip, closePath, degrees, endPath,
  fill, grayscale, lineTo, moveTo, popGraphicsState, pushGraphicsState, rectangle, rgb, setDashPattern, setFillingColor,
  setGraphicsState, setLineCap, setLineJoin, setLineWidth, setStrokingColor, stroke,
} from 'pdf-lib'
import type { PDFName, PDFOperator } from 'pdf-lib'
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
        ...commands, fill(), popGraphicsState())
      const hatch = hatches(mark)
      if (hatch.length) page.pushOperators(pushGraphicsState(), opacity(.60 * style.opacity), ...commands,
        clip(), endPath(), ...hatch.flatMap(line), popGraphicsState())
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
      setDashPattern(printDash[style.strokeType].map(pt), 0), ...commands, stroke(), popGraphicsState(),
    )
  }

  function draw(mark: PaperMark) {
    if (mark.kind === 'line') page.pushOperators(...line(mark))
    else if (mark.kind === 'path') path(mark)
    else page.drawText(mark.text, {
      x: pt(mark.position.x), y: y(mark.position.y), size: pt(mark.size),
      font, color: color(mark.color), rotate: degrees(mark.angle ?? 0),
    })
  }
  sheet.sheetMarks.forEach(draw)
  sheet.plan.forEach(draw)
  return document.save()
}
