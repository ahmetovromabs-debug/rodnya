import { useCallback, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import type { Chart, XY } from './layout'

export type Camera = XY & { k: number }
export type Frame = { w: number; h: number; x: number; y: number; k: number }
export type Navigation = {
  zoom: (factor: number) => void
  fit: () => void
  locate: (id?: string) => void
  at: (point: XY) => void
  frame: Frame
}
const dist = (a: XY, b: XY) => Math.hypot(a.x - b.x, a.y - b.y)
const mid = (a: XY, b: XY) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(v, hi))
const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches
export function useCamera(
  view: RefObject<HTMLDivElement | null>,
  stage: RefObject<HTMLDivElement | null>,
  chart: Chart,
  focus: string,
  drawer: boolean,
  active: string,
): Navigation {
  const cur = useRef<Camera>({ x: 0, y: 0, k: 1 })
  const [frame, setFrame] = useState<Frame>({ ...cur.current, w: 1, h: 1 })
  const data = useRef({ chart, focus, drawer })
  const raf = useRef(0),
    last = useRef(''),
    previous = useRef({ w: 0, h: 0, drawer: false, active: '' })
  const scheduled = useRef(0)
  const beforeDrawer = useRef<Camera | undefined>(undefined)
  const getSpace = useCallback(() => {
    const w = view.current?.clientWidth ?? 1,
      h = view.current?.clientHeight ?? 1
    const small = w < 740
    const side = data.current.drawer && !small ? Math.min(422, w * 0.45) : 0
    const landscape = window.innerHeight <= 520 && window.innerWidth > window.innerHeight
    const short = small && window.innerHeight <= 710
    const bottomTools = small || w <= 935 || window.innerHeight <= 560
    const fullscreen = !!view.current?.closest('.fullscreen')
    const top = fullscreen ? (landscape ? 50 : 69) : landscape ? 58 : short ? 96 : small ? 120 : 90
    const bottom = bottomTools ? (landscape ? 50 : short ? 57 : 74) : 25
    const pad = small ? 5 : bottomTools ? 24 : Math.min(90, w * 0.08)
    const b = data.current.chart.bounds
    const fit = Math.min((w - 2 * pad - side) / b.w, (h - top - bottom) / b.h)
    return {
      w,
      h,
      usableWidth: w - side - 2 * pad,
      usableHeight: h - top - bottom,
      cx: (w - side) / 2,
      cy: (h + top - bottom) / 2,
      fit: clamp(fit, 0.0001, 1.15),
      small,
    }
  }, [view])
  const draw = useCallback(
    (c: Camera) => {
      if (!stage.current || !view.current) return
      const { w, h } = getSpace()
      const { bounds: b } = data.current.chart
      const edgeX = Math.min(w * 0.33, 140),
        edgeY = Math.min(h * 0.26, 110)
      const x = clamp(c.x, edgeX - (b.x + b.w) * c.k, w - edgeX - b.x * c.k)
      const y = clamp(c.y, edgeY - (b.y + b.h) * c.k, h - edgeY - b.y * c.k)
      cur.current = { x, y, k: c.k }
      stage.current.style.transform = `translate3d(${x}px, ${y}px, 0) scale(${c.k})`
      stage.current.style.visibility = 'visible'
      if (!scheduled.current)
        scheduled.current = requestAnimationFrame(() => {
          scheduled.current = 0
          setFrame({ ...cur.current, w, h })
        })
    },
    [stage, view, getSpace],
  )
  const cancel = useCallback(() => {
    cancelAnimationFrame(raf.current)
    raf.current = 0
  }, [])
  const go = useCallback(
    (target: Camera, duration = 450) => {
      cancel()
      const start = cur.current
      if (reduced() || duration === 0) {
        draw(target)
        return
      }
      const t0 = performance.now()
      const step = (t: number) => {
        const u = clamp((t - t0) / duration, 0, 1)
        const ease = u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2
        draw({
          x: start.x + (target.x - start.x) * ease,
          y: start.y + (target.y - start.y) * ease,
          k: start.k + (target.k - start.k) * ease,
        })
        if (u < 1) raf.current = requestAnimationFrame(step)
        else raf.current = 0
      }
      raf.current = requestAnimationFrame(step)
    },
    [draw, cancel],
  )
  const place = useCallback(
    (p: XY, k: number, ms?: number) => {
      const { cx, cy } = getSpace()
      go({ x: cx - p.x * k, y: cy - p.y * k, k }, ms)
    },
    [getSpace, go],
  )
  const fitView = useCallback(
    (ms = 420, initial = false) => {
      const { fit, small, usableWidth, usableHeight } = getSpace(),
        { chart, focus } = data.current
      const b = chart.bounds
      const c = chart.cards.find((n) => n.id === focus)
      // Even a small family may be very wide. Fit the full sheet unconditionally,
      // but open a wide branch close enough to read its centre and nearest relatives.
      const wide = b.w * (small ? 0.5 : 0.56) > usableWidth
      if (initial && !chart.full && c && (wide || (chart.cards.length > 20 && fit < 0.56))) {
        const k = small ? 0.86 : 0.84
        const y = b.h * k <= usableHeight ? b.y + b.h / 2 : c.y + chart.height * 0.5
        place({ x: c.x, y }, k, ms)
      } else place({ x: b.x + b.w / 2, y: b.y + b.h / 2 }, fit, ms)
    },
    [getSpace, place],
  )
  const locate = useCallback(
    (id?: string) => {
      const { chart, focus } = data.current
      const p = chart.cards.find((n) => n.id === (id || focus))
      if (p) place({ x: p.x, y: p.y + chart.height / 2 }, clamp(cur.current.k, 0.94, 1.55))
    },
    [place],
  )
  const zoomAt = useCallback(
    (factor: number, p?: XY, duration = 230) => {
      const { cx, cy, fit } = getSpace()
      const { x, y, k } = cur.current
      const anchor = p || { x: cx, y: cy }
      const scale = clamp(k * factor, Math.min(fit * 0.63, 0.28), 3.3)
      go(
        { k: scale, x: anchor.x - ((anchor.x - x) * scale) / k, y: anchor.y - ((anchor.y - y) * scale) / k },
        duration,
      )
    },
    [getSpace, go],
  )
  useLayoutEffect(() => {
    data.current = { chart, focus, drawer }
    const key = [focus, chart.full, chart.bounds.w, chart.bounds.h, chart.cards.length, chart.height].join(
      '|',
    )
    const { w, h, small } = getSpace()
    const selected = chart.cards.find((p) => p.id === active)
    const { x, y, k } = cur.current
    if (drawer && !previous.current.drawer) beforeDrawer.current = { ...cur.current }
    const offset = Math.min(422, w * 0.45) / 2
    const padX = (chart.width * k) / 2
    const covered =
      selected &&
      (x + selected.x * k - padX < (previous.current.drawer ? 0 : offset) ||
        x + selected.x * k + padX > w - offset * (previous.current.drawer ? 2 : 1) - 60 ||
        y + selected.y * k < 70 ||
        y + (selected.y + chart.height) * k > h)
    if (!small && drawer && active !== previous.current.active && selected && (covered || k < 0.53))
      locate(active)
    else if (key !== last.current) fitView(last.current ? 495 : 0, true)
    else if (previous.current.drawer !== drawer && !small) {
      if (!drawer && beforeDrawer.current) go(beforeDrawer.current, 350)
      else go({ ...cur.current, x: cur.current.x + (drawer ? -offset : offset) }, 340)
    }
    if (!drawer) beforeDrawer.current = undefined
    last.current = key
    previous.current = { w, h, drawer, active }
  }, [chart, drawer, focus, fitView, go, getSpace, active, locate])
  useLayoutEffect(() => {
    const element = view.current!
    if (!element) return
    const pointers = new Map<number, XY>()
    let dragging = false,
      origin: XY = { x: 0, y: 0 },
      movedAt = -1e4
    let base: Camera = cur.current,
      span = 1,
      velocity = { x: 0, y: 0 },
      startAt = 0
    let tap: { at: number; p: XY } | null = null
    let impulse: Camera | null = null
    const position = (e: { clientX: number; clientY: number }) => {
      const b = element.getBoundingClientRect()
      return { x: e.clientX - b.left, y: e.clientY - b.top }
    }
    function reset() {
      const [a, b] = pointers.values()
      if (!a) return
      origin = b ? mid(a, b) : a
      span = b ? Math.max(1, dist(a, b)) : 1
      base = cur.current
      velocity = { x: 0, y: 0 }
      startAt = performance.now()
    }
    function down(e: PointerEvent) {
      if (e.button > 1 || pointers.size >= 2) return
      cancel()
      impulse = null
      if (!pointers.size) {
        dragging = false
        movedAt = -1e4
      }
      pointers.set(e.pointerId, position(e))
      if (pointers.size === 2) dragging = true
      reset()
      if (!(e.target as Element).closest('button')) element.setPointerCapture(e.pointerId)
    }
    function move(e: PointerEvent) {
      if (!pointers.has(e.pointerId)) return
      const now = performance.now(),
        before = pointers.get(e.pointerId)!,
        p = position(e)
      pointers.set(e.pointerId, p)
      const [a, b] = pointers.values()
      if (!dragging && dist(origin, p) < 5 && !b) return
      dragging = true
      if (!element.hasPointerCapture(e.pointerId)) element.setPointerCapture(e.pointerId)
      element.classList.add('dragging')
      if (b) {
        const { fit } = getSpace()
        const pivot = mid(a, b),
          k = clamp((base.k * dist(a, b)) / span, Math.min(fit * 0.63, 0.28), 3.3)
        draw({
          x: pivot.x - ((origin.x - base.x) * k) / base.k,
          y: pivot.y - ((origin.y - base.y) * k) / base.k,
          k,
        })
      } else {
        const dt = Math.max(9, now - startAt)
        velocity = {
          x: ((p.x - before.x) / dt) * 0.6 + velocity.x * 0.4,
          y: ((p.y - before.y) / dt) * 0.6 + velocity.y * 0.4,
        }
        startAt = now
        draw({ ...base, x: base.x + p.x - origin.x, y: base.y + p.y - origin.y })
      }
    }
    function up(e: PointerEvent) {
      if (!pointers.delete(e.pointerId)) return
      if (pointers.size) {
        reset()
        return
      }
      element.classList.remove('dragging')
      const now = performance.now()
      if (dragging) {
        movedAt = now
        tap = null
        const v = velocity
        if (
          now - startAt < 80 &&
          e.type === 'pointerup' &&
          e.pointerType === 'touch' &&
          !reduced() &&
          Math.hypot(v.x, v.y) > 0.15
        ) {
          const from = cur.current,
            dx = clamp(v.x * 115, -350, 350),
            dy = clamp(v.y * 115, -350, 350)
          const coast = (t: number) => {
            const f = clamp((t - now) / 420, 0, 1),
              k = 1 - (1 - f) ** 3
            draw({ ...from, x: from.x + dx * k, y: from.y + dy * k })
            if (f < 1) raf.current = requestAnimationFrame(coast)
          }
          raf.current = requestAnimationFrame(coast)
        }
      } else if (e.type === 'pointerup' && !(e.target as Element).closest('button')) {
        const p = position(e)
        if (tap && now - tap.at < 320 && dist(tap.p, p) < 26) {
          zoomAt(1.65, p)
          tap = null
        } else tap = { at: now, p }
      }
    }
    function clicked(e: MouseEvent) {
      if (e.detail && performance.now() - movedAt < 330) {
        e.stopPropagation()
        e.preventDefault()
      }
    }
    function wheel(e: WheelEvent) {
      e.preventDefault()
      const unit = e.deltaMode === 1 ? 18 : e.deltaMode === 2 ? element.clientHeight : 1
      if (!e.ctrlKey && !e.metaKey && (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY) * 0.38)) {
        cancel()
        impulse = null
        const { x, y, k } = cur.current
        draw({
          x: x - unit * (e.deltaX || (e.shiftKey ? e.deltaY : 0)),
          y: y - (e.shiftKey ? 0 : e.deltaY * unit),
          k,
        })
        return
      }
      const p = position(e),
        { fit } = getSpace()
      const next = impulse || cur.current
      const factor = Math.exp(-clamp(e.deltaY * unit * (e.ctrlKey ? 0.01 : 0.002), -0.52, 0.52))
      const scale = clamp(next.k * factor, Math.min(fit * 0.63, 0.28), 3.3)
      impulse = {
        k: scale,
        x: p.x - ((p.x - next.x) * scale) / next.k,
        y: p.y - ((p.y - next.y) * scale) / next.k,
      }
      cancel()
      if (reduced() || e.ctrlKey) {
        draw(impulse)
        impulse = null
        return
      }
      const step = () => {
        if (!impulse) return
        const c = cur.current
        if (Math.abs(c.k - impulse.k) < 0.0003) {
          draw(impulse)
          impulse = null
          return
        }
        draw({
          x: c.x + (impulse.x - c.x) * 0.36,
          y: c.y + (impulse.y - c.y) * 0.36,
          k: c.k + (impulse.k - c.k) * 0.36,
        })
        raf.current = requestAnimationFrame(step)
      }
      raf.current = requestAnimationFrame(step)
    }
    let safariScale = 1
    function gesture(e: Event) {
      e.preventDefault()
      if (pointers.size > 1) return
      const event = e as Event & { scale: number; clientX: number; clientY: number }
      if (e.type === 'gesturestart') {
        safariScale = 1
        return
      }
      if (!event.scale) return
      zoomAt(event.scale / safariScale, event.clientX ? position(event) : undefined, 0)
      safariScale = event.scale
    }
    const observer = new ResizeObserver(() => {
      const { w, h } = getSpace(),
        old = previous.current
      if (w === old.w && h === old.h) return
      previous.current = { ...old, w, h }
      if (Math.abs(w - old.w) > 4 || Math.abs(h - old.h) > 35) fitView(0, true)
    })
    observer.observe(element)
    element.addEventListener('pointerdown', down)
    element.addEventListener('pointermove', move)
    element.addEventListener('pointerup', up)
    element.addEventListener('pointercancel', up)
    element.addEventListener('wheel', wheel, { passive: false })
    element.addEventListener('gesturestart', gesture, { passive: false })
    element.addEventListener('gesturechange', gesture, { passive: false })
    element.addEventListener('click', clicked, true)
    return () => {
      cancel()
      cancelAnimationFrame(scheduled.current)
      scheduled.current = 0
      observer.disconnect()
      element.removeEventListener('pointerdown', down)
      element.removeEventListener('pointermove', move)
      element.removeEventListener('pointerup', up)
      element.removeEventListener('pointercancel', up)
      element.removeEventListener('wheel', wheel)
      element.removeEventListener('gesturestart', gesture)
      element.removeEventListener('gesturechange', gesture)
      element.removeEventListener('click', clicked, true)
    }
  }, [cancel, draw, fitView, getSpace, view, zoomAt])
  return { frame, fit: () => fitView(), locate, zoom: zoomAt, at: (p: XY) => place(p, cur.current.k, 0) }
}
