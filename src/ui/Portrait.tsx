import { useRef, useState, type PointerEvent } from 'react'
import { RotateCcw } from 'lucide-react'
import { photoUrl, type Photo } from '../data/model'
import { Modal } from './common'
type Point = { x: number; y: number }
const clamp = (v: number) => Math.max(0, Math.min(100, v))
export function Portrait({
  photo,
  save,
  close,
}: {
  photo: Photo
  save: (value: Photo) => void
  close: () => void
}) {
  const [offset, setOffset] = useState<Point>({ x: photo.x ?? 50, y: photo.y ?? 40 })
  const [zoom, setZoom] = useState(photo.zoom ?? 1)
  const drag = useRef<{ id: number; start: Point; original: Point; range: Point } | null>(null)
  const avatar = useRef<HTMLImageElement>(null)
  const anchor = offset.x + '% ' + offset.y + '%'
  function begin(e: PointerEvent<HTMLDivElement>) {
    const pic = avatar.current
    if (!pic?.naturalWidth || drag.current) return
    const size = e.currentTarget.clientWidth
    const k = (zoom * size) / Math.min(pic.naturalWidth, pic.naturalHeight)
    const range = { x: pic.naturalWidth * k - size, y: pic.naturalHeight * k - size }
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = { id: e.pointerId, start: { x: e.clientX, y: e.clientY }, original: offset, range }
  }
  function move(e: PointerEvent<HTMLDivElement>) {
    const d = drag.current
    if (!d || d.id !== e.pointerId) return
    setOffset({
      x: d.range.x > 1 ? clamp(d.original.x - ((e.clientX - d.start.x) * 100) / d.range.x) : d.original.x,
      y: d.range.y > 1 ? clamp(d.original.y - ((e.clientY - d.start.y) * 100) / d.range.y) : d.original.y,
    })
  }
  return (
    <Modal title="Портрет на дереве" close={close} bodyClass="cropper">
      <div
        className="crop-preview"
        tabIndex={0}
        role="group"
        aria-label="Положение портрета"
        onPointerDown={begin}
        onPointerMove={move}
        onLostPointerCapture={(e) => {
          if (drag.current?.id === e.pointerId) drag.current = null
        }}
        onKeyDown={(e) => {
          if (!e.key.startsWith('Arrow')) return
          e.preventDefault()
          setOffset({
            x: clamp(offset.x + (e.key === 'ArrowRight' ? -3 : e.key === 'ArrowLeft' ? 3 : 0)),
            y: clamp(offset.y + (e.key === 'ArrowDown' ? -3 : e.key === 'ArrowUp' ? 3 : 0)),
          })
        }}
      >
        <img
          ref={avatar}
          alt=""
          draggable={false}
          src={photoUrl(photo.id, 'screen')}
          style={{ objectPosition: anchor, transformOrigin: anchor, transform: `scale(${zoom})` }}
        />
      </div>
      <label className="slider">
        Масштаб
        <input
          type="range"
          min="1"
          max="3.5"
          step=".05"
          value={zoom}
          onChange={(e) => setZoom(Number(e.target.value))}
        />
        <b>{Math.round(zoom * 100)}%</b>
      </label>
      <p className="hint">Приблизь и перетащи снимок. В альбоме останется целая фотография.</p>
      <div className="form-end">
        <button
          className="text-button"
          type="button"
          onClick={() => {
            setOffset({ x: 50, y: 40 })
            setZoom(1)
          }}
        >
          <RotateCcw />
          Сбросить
        </button>
        <button className="btn primary" type="button" onClick={() => save({ ...photo, ...offset, zoom })}>
          Применить
        </button>
      </div>
    </Modal>
  )
}
