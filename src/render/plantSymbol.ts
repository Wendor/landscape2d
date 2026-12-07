import type { PlantSymbol } from '../domain/scene'
import type { Point } from '../domain/shapes'

export function plantLines(center: Point, radius: number, symbol: PlantSymbol) {
  const count = { canopy: 7, round: 4, conifer: 12, hedge: 4 }[symbol]
  const length = { canopy: .72, round: .35, conifer: .88, hedge: .62 }[symbol] * radius
  return Array.from({ length: count }, (_, index) => {
    const angle = 2 * Math.PI * index / count + (symbol === 'hedge' ? Math.PI / 4 : 0)
    const end = { x: center.x + length * Math.cos(angle), y: center.y + length * Math.sin(angle) }
    return { start: center, end }
  })
}
