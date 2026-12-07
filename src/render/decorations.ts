import type { SceneObject } from '../domain/scene'
import type { Point, Shape } from '../domain/shapes'
import { arcPoint } from '../geometry/arcs'
import { distance, rotatePoint, shapeBounds, shapeEdges } from '../geometry/primitives'

export function scallopedOutline(shape: Shape): Point[] {
  let points: Point[]
  const closed = shape.kind !== 'line'
  if (shape.kind === 'circle' || shape.kind === 'ellipse') {
    points = Array.from({ length: 192 }, (_, i) => {
      const a = i * Math.PI * 2 / 192
      const rx = shape.kind === 'circle' ? shape.radiusMm : shape.radiusXMm
      const ry = shape.kind === 'circle' ? shape.radiusMm : shape.radiusYMm
      const p = { x: shape.center.x + rx * Math.cos(a), y: shape.center.y + ry * Math.sin(a) }
      return shape.kind === 'ellipse' ? rotatePoint(p, shape.center, shape.angle) : p
    })
  } else {
    const edges = shapeEdges(shape)
    points = edges.flatMap(e => e.arc ? Array.from({ length: 32 }, (_, i) => arcPoint(e.arc!, i / 32)) : [e.start])
    if (!closed && edges.length) points.push(edges.at(-1)!.end)
  }
  if (points.length < 2) return []
  const segments = points.slice(0, closed ? points.length : -1).map((p, i) => ({ a: p, b: points[(i + 1) % points.length], length: distance(p, points[(i + 1) % points.length]) }))
  const total = segments.reduce((s, e) => s + e.length, 0)
  const waves = Math.max(4, Math.min(256, Math.round(total / 500)))
  const amplitude = Math.min(80, total / waves * .15)
  const result: Point[] = []
  let index = 0, before = 0
  const count = waves * 12
  for (let i = 0; i <= count; i++) {
    const s = i / count * total
    while (index < segments.length - 1 && s > before + segments[index].length) before += segments[index++].length
    const e = segments[index], t = e.length ? (s - before) / e.length : 0
    const bulge = amplitude * Math.sin(i / count * waves * Math.PI * 2)
    result.push({ x: e.a.x + (e.b.x - e.a.x) * t - (e.b.y - e.a.y) / (e.length || 1) * bulge,
      y: e.a.y + (e.b.y - e.a.y) * t + (e.b.x - e.a.x) / (e.length || 1) * bulge })
  }
  return result
}

export function fixtureLines(object: SceneObject): { start: Point; end: Point }[] {
  if (!object.symbol) return []
  const bounds = shapeBounds(object)
  const at = (x: number, y: number): Point => object.kind === 'rectangle'
    ? rotatePoint({ x: object.origin.x + x * object.widthMm, y: object.origin.y + y * object.lengthMm }, object.origin, object.angle)
    : { x: bounds.min.x + x * (bounds.max.x - bounds.min.x), y: bounds.min.y + y * (bounds.max.y - bounds.min.y) }
  const lines: number[][] = []
  const line = (x: number, y: number, u: number, v: number) => lines.push([x, y, u, v])
  const box = (x: number, y: number, w: number, h: number) => { line(x,y,x+w,y); line(x+w,y,x+w,y+h); line(x+w,y+h,x,y+h); line(x,y+h,x,y) }
  const circle = (cx: number, cy: number, r: number, start = 0, sweep = Math.PI * 2) => {
    for (let i = 0; i < 32; i++) {
      const a = start + i / 32 * sweep, b = start + (i + 1) / 32 * sweep
      line(cx + r * Math.cos(a), cy + r * Math.sin(a), cx + r * Math.cos(b), cy + r * Math.sin(b))
    }
  }
  switch (object.symbol) {
    case 'car': box(.18,.12,.64,.76); box(.23,.32,.54,.42); line(.18,.25,.82,.25); line(.18,.8,.82,.8); break
    case 'gate': line(0,0,.5,1); line(1,0,.5,1); circle(0,0,.5,0,Math.PI/2); circle(1,0,.5,Math.PI/2,Math.PI/2); break
    case 'wicket': line(.05,.5,.95,.5); line(.7,.25,.95,.5); line(.7,.75,.95,.5); break
    case 'gazebo': for (let i=0;i<6;i++) { const a=i*Math.PI/3,b=(i+1)*Math.PI/3; line(.5+.4*Math.cos(a),.5+.4*Math.sin(a),.5+.4*Math.cos(b),.5+.4*Math.sin(b)); line(.5,.5,.5+.4*Math.cos(a),.5+.4*Math.sin(a)) } break
    case 'pool': box(.08,.08,.84,.84); for(let y=.3;y<.8;y+=.2) line(.2,y,.8,y); break
    case 'bbq': box(.15,.15,.7,.7); for(let y=.25;y<.8;y+=.15) line(.2,y,.8,y); break
    case 'swing': line(.1,.1,.9,.1); line(.1,.9,.9,.9); line(.3,.1,.3,.9); line(.7,.1,.7,.9); box(.25,.35,.5,.3); break
    case 'greenhouse': line(.5,0,.5,1); for(let y=.2;y<1;y+=.2) line(0,y,1,y); break
    case 'bed': box(.1,.05,.8,.9); break
    case 'steps': for(let y=.1;y<1;y+=.2) line(0,y,1,y); break
    case 'well': circle(.5,.5,.3); line(.1,.1,.9,.9); line(.1,.9,.9,.1); break
    case 'light': line(.15,.5,.85,.5); line(.5,.15,.5,.85); line(.25,.25,.75,.75); line(.25,.75,.75,.25); break
    case 'sprinkler': circle(.5,.5,.04); for(let i=0;i<8;i++){const a=i*Math.PI/4;line(.5+.12*Math.cos(a),.5+.12*Math.sin(a),.5+.45*Math.cos(a),.5+.45*Math.sin(a))} break
  }
  return lines.map(([x,y,u,v]) => ({ start: at(x,y), end: at(u,v) }))
}
