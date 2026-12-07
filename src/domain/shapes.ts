export interface Point {
  x: number
  y: number
}

export interface Vertex extends Point {
  id: string
  bendMm?: number
  roundMm?: number
}

export interface Rectangle {
  id: string
  kind: 'rectangle'
  origin: Point
  widthMm: number
  lengthMm: number
  angle: number
}

export interface Circle {
  id: string
  kind: 'circle'
  center: Point
  radiusMm: number
}

export interface Ellipse {
  id: string
  kind: 'ellipse'
  center: Point
  radiusXMm: number
  radiusYMm: number
  angle: number
}

export interface Polygon {
  id: string
  kind: 'polygon'
  vertices: Vertex[]
  holes?: Point[][]
  smooth?: boolean
}

export interface Line {
  id: string
  kind: 'line'
  vertices: Vertex[]
  smooth?: boolean
}

export type Plot = Rectangle | Polygon
export type Shape = Plot | Circle | Ellipse | Line
export type DrawingTool = Shape['kind'] | 'triangle' | 'path' | 'arc'
