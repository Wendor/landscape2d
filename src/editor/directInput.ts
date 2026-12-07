import type { DrawingTool, Point } from '../domain/shapes'
import { parseLength } from '../domain/units'
import type { Result } from '../domain/units'
import { cross, distance } from '../geometry/primitives'
import { constrainAngle } from './snapping'

function parsePositiveSize(raw: string): Result<number> {
  const parsed = parseLength(raw)
  if (!parsed.ok || parsed.value <= 0) {
    return { ok: false, error: 'Введите размер больше нуля.' }
  }
  return parsed
}

export function parseDirectInput(
  text: string,
  tool: DrawingTool | 'boundary',
  draft: readonly Point[],
  cursorWorld?: Point,
  angleLock?: boolean,
): Result<Point> {
  const trimmed = text.trim()
  if (!trimmed || !draft.length) {
    return { ok: false, error: 'Укажите первую точку на холсте, затем введите размер.' }
  }
  const from = draft[draft.length - 1]

  if ((tool === 'rectangle' || tool === 'ellipse') && draft.length === 1) {
    const pairMatch = /^(.+?)\s*[xх*×]\s*(.+)$/iu.exec(trimmed)
    const spaceMatch = !pairMatch ? /^([^\s]+)\s+([^\s]+)$/u.exec(trimmed) : null
    const parts = pairMatch
      ? [pairMatch[1], pairMatch[2]]
      : (spaceMatch && !/^(мм|см|м)$/iu.test(spaceMatch[2]) ? [spaceMatch[1], spaceMatch[2]] : null)
    const signX = cursorWorld && cursorWorld.x < from.x ? -1 : 1
    const signY = cursorWorld && cursorWorld.y < from.y ? -1 : 1
    if (parts) {
      const w = parsePositiveSize(parts[0])
      const l = parsePositiveSize(parts[1])
      if (!w.ok) return w
      if (!l.ok) return l
      return { ok: true, value: { x: from.x + signX * w.value, y: from.y + signY * l.value } }
    }
    const side = parsePositiveSize(trimmed)
    if (!side.ok) return side
    return { ok: true, value: { x: from.x + signX * side.value, y: from.y + signY * side.value } }
  }

  if (tool === 'circle' && draft.length === 1) {
    const diameterMatch = /^[dдø]\s*(.+)$/iu.exec(trimmed)
    if (diameterMatch) {
      const d = parsePositiveSize(diameterMatch[1])
      if (!d.ok) return d
      return { ok: true, value: { x: from.x + d.value / 2, y: from.y } }
    }
    const radiusMatch = /^[rр]\s*(.+)$/iu.exec(trimmed)
    const r = parsePositiveSize(radiusMatch ? radiusMatch[1] : trimmed)
    if (!r.ok) return r
    return { ok: true, value: { x: from.x + r.value, y: from.y } }
  }

  if (tool === 'arc' && draft.length === 2) {
    const bend = parseLength(trimmed)
    if (!bend.ok) return bend
    const [a, b] = draft
    const chord = distance(a, b)
    if (chord <= 0) return { ok: false, error: 'Концы дуги совпадают.' }
    const ux = (b.x - a.x) / chord
    const uy = (b.y - a.y) / chord
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
    const candidate = { x: mid.x - uy * bend.value, y: mid.y + ux * bend.value }
    if (Math.abs(cross(a, b, candidate) / chord - bend.value) > 0.1) {
      return { ok: true, value: { x: mid.x + uy * bend.value, y: mid.y - ux * bend.value } }
    }
    return { ok: true, value: candidate }
  }

  const angleMatch = /^(.+?)\s*(?:[<@]|°|\s)\s*([+−-]?\d+(?:[.,]\d+)?)°?$/u.exec(trimmed)
  if (angleMatch) {
    const len = parsePositiveSize(angleMatch[1])
    const deg = Number(angleMatch[2].replace('−', '-').replace(',', '.'))
    if (!len.ok) return len
    if (!Number.isFinite(deg)) return { ok: false, error: 'Некорректный угол.' }
    const rad = deg * Math.PI / 180
    return { ok: true, value: { x: from.x + len.value * Math.cos(rad), y: from.y + len.value * Math.sin(rad) } }
  }

  const len = parsePositiveSize(trimmed)
  if (!len.ok) return len
  const target = cursorWorld && distance(from, cursorWorld) > 1e-4
    ? (angleLock ? constrainAngle(from, cursorWorld) : cursorWorld)
    : { x: from.x + 1, y: from.y }
  const dirLen = distance(from, target)
  return {
    ok: true,
    value: {
      x: from.x + ((target.x - from.x) / dirLen) * len.value,
      y: from.y + ((target.y - from.y) / dirLen) * len.value,
    },
  }
}
