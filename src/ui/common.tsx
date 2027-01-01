import { useEffect, useRef, useState, type ReactNode, type ButtonHTMLAttributes } from 'react'
import { X, Search, ImageOff, Network, ChevronRight } from 'lucide-react'
import { fullName, photoUrl, searchPeople, dates, type Person } from '../data/model'
export function IconButton({
  label,
  children,
  className = '',
  ...rest
}: { label: string; children: ReactNode } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button aria-label={label} title={label} className={'icon ' + className} type="button" {...rest}>
      {children}
    </button>
  )
}
export function Avatar({ p, size = 44, show = true }: { p: Person; size?: number; show?: boolean }) {
  const pic = p.photos[0]
  const anchor = `${pic?.x ?? 50}% ${pic?.y ?? 40}%`
  const [failed, setFailed] = useState('')
  return (
    <span className={'avatar ' + p.gender} style={{ width: size, height: size }}>
      {show && pic && failed !== pic.id ? (
        <img
          draggable={false}
          src={photoUrl(pic.id)}
          alt=""
          style={{ objectPosition: anchor, transformOrigin: anchor, transform: `scale(${pic.zoom ?? 1})` }}
          onError={() => setFailed(pic.id)}
        />
      ) : show && pic && failed === pic.id ? (
        <ImageOff size={size * 0.32} />
      ) : (
        <svg className="silhouette" viewBox="0 0 100 100" fill="currentColor" aria-hidden="true">
          {p.gender === 'female' ? (
            <path d="M49 19c-15 0-23 13-23 27 0 11-2 18-8 22 5 3 12 4 22 4-4 8-21 7-27 21v9h74v-8c-5-15-22-14-27-22 8 0 17-1 22-4-6-4-8-12-8-23 0-15-9-26-25-26Z" />
          ) : (
            <path d="M50 18c-12 0-21 8-21 23l1 7c-3-1-4 1-3 6l3 7 3 1c1 6 5 9 6 10v5c-1 3-15 6-21 10-5 3-7 9-7 14h78c0-5-2-11-7-14-6-4-19-7-21-10v-5c1-1 5-5 6-10l3-1 3-7c1-5 0-7-3-6l1-8c0-14-9-22-21-22Z" />
          )}
        </svg>
      )}
    </span>
  )
}

export function Modal({
  title,
  children,
  close,
  wide = false,
  bodyClass = '',
}: {
  title: string
  children: ReactNode
  close: () => void
  wide?: boolean
  bodyClass?: string
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => {
      dialog.close()
    }
  }, [])
  return (
    <dialog
      ref={ref}
      aria-label={title}
      className={'modal ' + (wide ? 'wide ' : '') + bodyClass}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
      onCancel={(e) => {
        e.preventDefault()
        e.stopPropagation()
        close()
      }}
    >
      <div className="modal-inside">
        <div className="dialog-top">
          <h2>{title}</h2>
          <IconButton label="Закрыть" onClick={close}>
            <X />
          </IconButton>
        </div>
        {children}
      </div>
    </dialog>
  )
}

export function PersonPicker({
  people,
  choose,
  view,
  query,
  setQuery,
  placeholder = 'Имя, фамилия или место',
  hint,
}: {
  people: Person[]
  choose: (id: string) => void
  view?: (id: string) => void
  query?: string
  setQuery?: (value: string) => void
  placeholder?: string
  hint?: string
}) {
  const [q, setQ] = useState('')
  const value = query ?? q
  const result = searchPeople(people, value)
  return (
    <>
      <label className="text-search">
        <Search size={19} />
        <input
          autoFocus
          value={value}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && result.length) {
              e.preventDefault()
              choose(result[0].id)
            }
          }}
          placeholder={placeholder}
          onChange={(e) => (setQuery || setQ)(e.target.value)}
        />
      </label>
      {hint ? <p className="hint">{hint}</p> : null}
      <div className="picker-list">
        {!result.length && <p className="muted text-center">Никого не нашли. Попробуй другую фамилию.</p>}
        {result.map((p) => (
          <div key={p.id} className="pick-row">
            <button type="button" onClick={() => choose(p.id)}>
              <Avatar p={p} />
              <span>
                <b>{fullName(p)}</b>
                <small>{[dates(p, true), p.birthplace].filter(Boolean).join(' · ')}</small>
              </span>
              {!view && <ChevronRight size={17} />}
            </button>
            {view && (
              <IconButton label={'Древо от ' + fullName(p)} onClick={() => view(p.id)}>
                <Network />
              </IconButton>
            )}
          </div>
        ))}
      </div>
    </>
  )
}
