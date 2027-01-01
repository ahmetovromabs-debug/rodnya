import { useLayoutEffect, useMemo, useRef } from 'react'
import { curve, strokeLayers, type Chart, type XY } from './layout'

// Match the nodes' cubic-bezier(.65, 0, .35, 1) so the tree stays connected as it moves.
function ease(t: number) {
  let a = 0,
    b = 1
  for (let i = 0; i < 13; i++) {
    const u = (a + b) / 2,
      v = 1 - u
    const x = 1.95 * u * v * v + 1.05 * u * u * v + u * u * u
    if (x < t) a = u
    else b = u
  }
  const u = (a + b) / 2
  return u * u * (3 - 2 * u)
}
export function Connections({
  chart,
  ends,
  active,
}: {
  chart: Chart
  ends: Map<string, number>
  active: string
}) {
  const paths = useRef<SVGGElement>(null)
  const prior = useRef(new Map<string, XY[]>())
  const routes = useMemo(() => {
    const tops = new Map(chart.cards.map((c) => [c.id, c.y]))
    return strokeLayers(chart.lines).map((l) => {
      const id = l.members[0],
        h = ends.get(id)
      const points =
        l.type === 'branch' && l.members.length === 2 && h
          ? [{ ...l.points[0], y: tops.get(id)! + h }, ...l.points.slice(1)]
          : l.points
      return { ...l, points, d: curve(points) }
    })
  }, [chart, ends])
  useLayoutEffect(() => {
    const old = prior.current
    const current = new Map(routes.map((l) => [l.key, l.points]))
    prior.current = current
    if (
      !old.size ||
      routes.length > 900 ||
      matchMedia('(prefers-reduced-motion: reduce)').matches ||
      !paths.current
    )
      return
    const elements = paths.current.children
    const moving = routes.flatMap((line, i) => {
      const from = old.get(line.key)
      const to = line.points
      const el = elements[i]
      if (!from || from.length !== to.length) {
        el.animate([{ opacity: 0 }, { opacity: 0, offset: 0.36 }, { opacity: 1 }], {
          duration: 480,
          easing: 'ease-in-out',
        })
        return []
      }
      if (from.every((p, j) => p.x === to[j].x && p.y === to[j].y)) return []
      return [{ from, to, key: line.key, el }]
    })
    if (!moving.length) return
    let frame = 0
    const start = performance.now()
    const draw = (now: number) => {
      const t = Math.min(1, Math.max(0, (now - start) / 490))
      const mix = t >= 1 ? 1 : ease(t)
      for (const { from, to, key, el } of moving) {
        const path = to.map((p, j) => ({
          x: from[j].x + (p.x - from[j].x) * mix,
          y: from[j].y + (p.y - from[j].y) * mix,
        }))
        current.set(key, path)
        el.setAttribute('d', curve(path))
      }
      if (t < 1) frame = requestAnimationFrame(draw)
    }
    draw(start)
    return () => cancelAnimationFrame(frame)
  }, [routes])
  return (
    <g className="routes" ref={paths}>
      {routes.map((l) => (
        <path
          key={l.key}
          d={l.d}
          className={l.gap ? 'cross-gap' : (active && l.members.includes(active) ? 'lit ' : '') + l.type}
        />
      ))}
    </g>
  )
}
