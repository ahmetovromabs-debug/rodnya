import { memo, useEffect, useRef, useLayoutEffect, useState, type CSSProperties } from 'react'
import { Plus, Minus, LocateFixed, Network, Scan, Heart, Expand, Shrink, CornerUpLeft } from 'lucide-react'
import { ageText, dates, fullName, personName, type ViewOptions } from '../data/model'
import { Avatar, IconButton } from '../ui/common'
import { curve, type Chart, type Card } from './layout'
import { Connections } from './Connections'
import { useCamera, type Navigation } from './camera'

type Params = {
  chart: Chart
  focus: string
  home: string
  active: string
  drawer: boolean
  opts: ViewOptions
  edit: boolean
  select: (id: string) => void
  center: (id: string) => void
  add: (id: string) => void
  close: () => void
  fullScreen: boolean
  toggleScreen: () => void
}
function caption(c: Card, fullNames: boolean) {
  if (fullNames) return fullName(c.person)
  const name = personName(c.person)
  return name.length > 22 ? name.replace(/\s*\([^)]*\)/g, '') : name
}
const Layer = memo(function Layer({ chart, opts, focus, active, select, center, edit, add }: Params) {
  const dense = chart.full
  const lines = useRef<SVGSVGElement>(null)
  const [ends, setEnds] = useState<Map<string, number>>(new Map())
  useLayoutEffect(() => {
    const parent = lines.current?.parentElement
    if (!parent) return
    const single = new Set(
      chart.lines.filter((l) => l.type === 'branch' && l.members.length === 2).map((l) => l.members[0]),
    )
    if (!single.size) return
    const buttons = [...parent.querySelectorAll<HTMLElement>('.node')].filter((n) =>
      single.has(n.dataset.person!),
    )
    function measure() {
      const next = new Map(buttons.map((b) => [b.dataset.person!, b.offsetHeight + 6]))
      setEnds((old) =>
        old.size === next.size && [...next].every(([id, y]) => old.get(id) === y) ? old : next,
      )
    }
    const observer = new ResizeObserver(measure)
    buttons.forEach((el) => observer.observe(el))
    measure()
    return () => observer.disconnect()
  }, [chart])
  return (
    <>
      <svg ref={lines} className="lines" width="1" height="1" aria-hidden="true">
        <Connections chart={chart} ends={ends} active={active} />
      </svg>
      {chart.lines.map((l) =>
        l.heart ? (
          <span
            className="marriage"
            aria-label="Супруги"
            key={l.key}
            style={{ transform: `translate(${l.heart.x}px,${l.heart.y}px) translate(-50%,-50%)` }}
          >
            <Heart fill="currentColor" strokeWidth={0} size={dense ? 13 : 15} />
          </span>
        ) : null,
      )}
      {chart.cards.map((c) => {
        const p = c.person
        const isCenter = c.id === focus
        const title = caption(c, opts.fullNames)
        const longest = Math.max(...title.split(/\s+/).map((w) => w.length))
        const years = opts.years ? dates(p, opts.fullNames) : ''
        const details = opts.details ? [p.birthplace, ageText(p)].filter(Boolean).join(' · ') : ''
        return (
          <div
            key={c.id}
            data-person={c.id}
            className={
              'node ' + p.gender + (isCenter ? ' primary-person' : '') + (active === c.id ? ' chosen' : '')
            }
            style={
              {
                width: chart.width,
                transform: `translate3d(${c.x}px,${c.y}px,0) translateX(-50%)`,
                '--diameter': chart.portrait + 'px',
                '--longest': Math.max(longest, 1),
                '--caption-length': Math.max(title.length, 1),
              } as CSSProperties
            }
          >
            <button
              type="button"
              className="person"
              onClick={() => select(p.id)}
              title={[fullName(p), dates(p, true)].filter(Boolean).join(' · ')}
              aria-label={fullName(p)}
            >
              <span className="medallion">
                <Avatar p={p} show={opts.photos} size={chart.portrait - 6} />
              </span>
              {opts.labels && c.label && (!dense || isCenter) ? (
                <span className={c.label.length > 11 ? 'kin-label long' : 'kin-label'}>
                  {isCenter ? (
                    <>
                      <Network size={13} strokeWidth={2.2} />В центре
                    </>
                  ) : (
                    c.label
                  )}
                </span>
              ) : null}
              <span className="person-title">{title}</span>
              {years && <span className="person-years">{years}</span>}
              {details && <span className="person-place">{details}</span>}
            </button>
            {!isCenter && (
              <IconButton
                className="on-node branch"
                label={'Показать ветвь · ' + personName(p)}
                onClick={() => center(p.id)}
              >
                <Network size={16} />
              </IconButton>
            )}
            {edit && opts.add && (
              <IconButton
                className="on-node add"
                label={'Добавить родственника · ' + personName(p)}
                onClick={() => add(p.id)}
              >
                <Plus size={18} />
              </IconButton>
            )}
          </div>
        )
      })}
    </>
  )
})

function MapView({ chart, nav }: { chart: Chart; nav: Navigation }) {
  const f = nav.frame,
    b = chart.bounds
  const w = f.w / f.k,
    h = f.h / f.k
  if (w > b.w * 0.97 && h > b.h * 0.97) return null
  return (
    <div className="minimap" aria-label="Обзор дерева">
      <svg
        viewBox={`${b.x} ${b.y} ${b.w} ${b.h}`}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          move(e)
        }}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) move(e)
        }}
      >
        {chart.lines.map((l) => (
          <path key={l.key} d={curve(l.points)} stroke="#b3c2d4" fill="none" strokeWidth={b.w / 320} />
        ))}
        {chart.cards.map((c) => (
          <circle
            key={c.id}
            cx={c.x}
            cy={c.y + chart.portrait / 2}
            r={Math.min(50, b.w / 78)}
            fill="#8397b3"
          />
        ))}
        <rect
          x={-f.x / f.k}
          y={-f.y / f.k}
          width={w}
          height={h}
          fill="#4770ed21"
          stroke="#4167d8"
          rx={b.w / 55}
          strokeWidth={b.w / 94}
        />
      </svg>
    </div>
  )
  function move(e: React.PointerEvent<SVGSVGElement>) {
    const t = e.currentTarget.getScreenCTM()
    if (t) nav.at(new DOMPoint(e.clientX, e.clientY).matrixTransform(t.inverse()))
  }
}
export function Stage(props: Params) {
  const ref = useRef<HTMLDivElement>(null),
    stage = useRef<HTMLDivElement>(null)
  const { chart, focus, drawer, home, center, fullScreen, toggleScreen, close } = props
  const nav = useCamera(ref, stage, chart, focus, drawer, props.active)
  const navRef = useRef(nav)
  useEffect(() => {
    navRef.current = nav
  }, [nav])
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        e.metaKey ||
        e.ctrlKey ||
        e.altKey ||
        document.querySelector('dialog[open]') ||
        (e.target as Element).closest('input,textarea,select,[contenteditable]')
      )
        return
      if (['+', '=', '-', '0', 'Home'].includes(e.key)) e.preventDefault()
      if (e.key === '+' || e.key === '=') navRef.current.zoom(1.25)
      if (e.key === '-') navRef.current.zoom(0.8)
      if (e.key === '0') navRef.current.fit()
      if (e.key === 'Home') navRef.current.locate()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])
  const scale = nav.frame.k * 100
  return (
    <>
      <div
        className="viewport"
        ref={ref}
        onClick={(e) => {
          if (e.target === ref.current) close()
        }}
        aria-label="Семейное древо"
      >
        <div
          className={
            'stage' +
            (chart.full ? ' dense' : chart.compact ? ' compact' : '') +
            (props.opts.fullNames ? ' long-names' : '') +
            (props.opts.labels ? '' : ' no-labels')
          }
          ref={stage}
        >
          <Layer {...props} />
        </div>
      </div>
      <div className="tools">
        <div className="tool-group">
          <IconButton label="Приблизить" onClick={() => nav.zoom(1.25)}>
            <Plus />
          </IconButton>
          <button
            className="zoom-number"
            type="button"
            onClick={() => nav.zoom(1 / nav.frame.k)}
            title="Масштаб 100%"
          >
            {scale >= 1 ? Math.round(scale) : scale.toFixed(1)}%
          </button>
          <IconButton label="Отдалить" onClick={() => nav.zoom(0.8)}>
            <Minus />
          </IconButton>
        </div>
        <div className="tool-group">
          <IconButton label="Вместить на экран" onClick={nav.fit}>
            <Scan />
          </IconButton>
          <IconButton label="К выбранному человеку" onClick={() => nav.locate(props.active || focus)}>
            <LocateFixed />
          </IconButton>
        </div>
        <div className="tool-group screen">
          <IconButton label={fullScreen ? 'Вернуть меню' : 'На весь экран'} onClick={toggleScreen}>
            {fullScreen ? <Shrink /> : <Expand />}
          </IconButton>
        </div>
      </div>
      <MapView chart={chart} nav={nav} />
      {focus !== home ? (
        <button type="button" className="back-home" onClick={() => center(home)}>
          <CornerUpLeft size={17} />К началу
        </button>
      ) : null}
    </>
  )
}
