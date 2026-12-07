import type { PlantSymbol } from '../domain/scene'
import type { Point } from '../domain/shapes'

export function plantLines(center: Point, radius: number, symbol: PlantSymbol) {
  const at = (a: number, r: number): Point => ({ x: center.x + radius * r * Math.cos(a), y: center.y + radius * r * Math.sin(a) })
  if (symbol === 'topiary') {
    const corners = [Math.PI / 4, 3 * Math.PI / 4, 5 * Math.PI / 4, 7 * Math.PI / 4].map(a => at(a, .88))
    return corners.map((start, i) => ({ start, end: corners[(i + 1) % 4] }))
  }
  if (symbol === 'cloud' || symbol === 'spiky') {
    const count = symbol === 'cloud' ? 160 : 32
    const points = Array.from({ length: count }, (_, i) => {
      const a = i * Math.PI * 2 / count
      return at(a, symbol === 'cloud' ? .8 + .1 * Math.cos(10 * a) : i % 2 ? .5 : .94)
    })
    return points.map((start, i) => ({ start, end: points[(i + 1) % count] }))
  }
  if (symbol === 'branched') {
    return Array.from({ length: 7 }, (_, i) => {
      const a = i * Math.PI * 2 / 7
      const start = at(a, .38)
      return [{ start: center, end: at(a, .85) }, { start, end: at(a + .3, .7) }, { start, end: at(a - .3, .7) }]
    }).flat()
  }
  const count = { canopy: 7, round: 4, conifer: 12, hedge: 4, radiant: 24 }[symbol]
  const length = { canopy: .72, round: .35, conifer: .88, hedge: .62, radiant: .9 }[symbol]
  return Array.from({ length: count }, (_, index) => {
    const angle = 2 * Math.PI * index / count + (symbol === 'hedge' ? Math.PI / 4 : 0)
    return { start: symbol === 'radiant' ? at(angle, .3) : center, end: at(angle, length) }
  })
}
