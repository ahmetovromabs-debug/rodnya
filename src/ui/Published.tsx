import { useRef, useState } from 'react'
import {
  Check,
  Copy,
  Download,
  FileArchive,
  FileText,
  Image,
  Network,
  PencilLine,
  Share2,
  UsersRound,
} from 'lucide-react'
import { useFamily } from '../data/workspace'
import { peopleCount, personName } from '../data/model'
import { Modal } from './common'
import { Alert } from './Editor'

type DialogProps = { close: () => void }

export function PublishedShare({ close, personId }: DialogProps & { personId?: string }) {
  const { tree, position } = useFamily()
  const [whole, setWhole] = useState(!personId && position.all)
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState('')
  const field = useRef<HTMLInputElement>(null)
  const person = tree.people.find((p) => p.id === (personId || position.focus))
  const url = new URL(location.pathname, location.origin)
  const hash = new URLSearchParams({ view: whole ? 'all' : 'branch' })
  if (person && !whole) hash.set('focus', person.id)
  url.hash = hash.toString()
  function pick(value: boolean) {
    setWhole(value)
    setCopied(false)
    setError('')
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(url.href)
      setError('')
      setCopied(true)
    } catch {
      field.current?.focus()
      field.current?.select()
      setError('Ссылка выделена. Скопируй её вручную.')
    }
  }
  async function send() {
    try {
      await navigator.share({ title: tree.title, url: url.href })
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setError('Скопируй ссылку и вставь её в сообщение.')
    }
  }
  return (
    <Modal title="Поделиться деревом" close={close}>
      <div className="role-choices">
        {([false, true] as const).map((v) => (
          <button
            type="button"
            key={String(v)}
            aria-pressed={whole === v}
            className={'line-action role-choice ' + (whole === v ? 'chosen' : '')}
            onClick={() => pick(v)}
          >
            {v ? <UsersRound /> : <Network />}
            <span>
              <b>{v ? 'Всё древо' : 'Ветвь'}</b>
              <small>{v ? peopleCount(tree.people.length) : person && personName(person)}</small>
            </span>
            <span className="rdot" />
          </button>
        ))}
      </div>
      <label className="field">
        <span>Ссылка для просмотра</span>
        <input ref={field} readOnly value={url.href} onFocus={(e) => e.target.select()} />
      </label>
      <p className="hint">
        Ссылка откроет выбранный вид. Каждый сможет посмотреть и скачать всё дерево с фотографиями.
      </p>
      <Alert>{error}</Alert>
      <div className="buttons">
        <button className="btn primary" onClick={copy}>
          {copied ? <Check /> : <Copy />}
          {copied ? 'Ссылка скопирована' : 'Скопировать'}
        </button>
        {typeof navigator.share === 'function' && (
          <button className="btn outline" onClick={send}>
            <Share2 />
            Отправить
          </button>
        )}
      </div>
    </Modal>
  )
}

const downloads = [
  ['pdf', FileText, 'PDF для печати', 'Полные имена и даты на одном листе'],
  ['png', Image, 'Картинка PNG', 'Всё дерево одним изображением'],
  ['html', PencilLine, 'Копия для редактирования', 'Открой HTML в браузере, внеси изменения и сохрани файл'],
  ['zip', FileArchive, 'Архив с фотографиями', 'Для импорта в «Родню» на компьютере'],
  ['ged', Network, 'GEDCOM', 'Для генеалогических программ, без фотографий'],
] as const

export function PublishedDownloads({ close }: DialogProps) {
  const { tree } = useFamily()
  return (
    <Modal title="Скачать дерево" close={close}>
      <p className="hint">
        {tree.title} · {peopleCount(tree.people.length)}. Изменения в скачанной копии останутся у тебя.
      </p>
      <div className="menu-list">
        {downloads.map(([ext, Icon, title, subtitle]) => (
          <a key={ext} className="line-action" href={'./family.' + ext} download={tree.title + '.' + ext}>
            <Icon />
            <span>
              <b>{title}</b>
              <small>{subtitle}</small>
            </span>
            <Download />
          </a>
        ))}
      </div>
    </Modal>
  )
}
