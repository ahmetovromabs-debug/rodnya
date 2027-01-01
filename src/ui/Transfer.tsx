import { useState, useRef } from 'react'
import { Download, FileUp, Info, Check, Share2 } from 'lucide-react'
import { peopleCount, type ViewOptions } from '../data/model'
import { useFamily } from '../data/workspace'
import { message } from '../data/api'
import { Modal } from './common'
import { Alert } from './Editor'

const formats = {
  pdf: ['PDF', 'Один лист для печати. Имена остаются чёткими при увеличении.'],
  png: ['PNG', 'Одна картинка для переписки или фотоальбома.'],
  html: [
    'HTML',
    'Файл открывается в браузере без интернета. В нём можно искать людей, приближать портреты и переходить по ветвям.',
  ],
  ged: ['GEDCOM', 'Люди, связи, даты и записи для других родословных программ. Без фотографий.'],
  zip: [
    'ZIP',
    'Резервная копия дерева со всеми записями. Её можно открыть через «Импорт» и продолжить редактировать.',
  ],
}
type Format = keyof typeof formats
const keys = Object.keys(formats) as Format[]
const diagram = (value: Format) => value === 'png' || value === 'pdf'
export function ExportDialog({
  close,
  opt,
  count,
  share,
}: {
  close: () => void
  opt: ViewOptions
  count: number
  share?: { editable: boolean; photos: boolean }
}) {
  const { snap, tree, position } = useFamily()
  const [format, setFormat] = useState<Format>(share ? 'html' : 'pdf')
  const [all, setAll] = useState(true)
  const [fotos, setPhotos] = useState((share?.photos ?? opt.photos) && snap.withPhotos)
  const [editable, setEditable] = useState(share?.editable || false)
  const [long, setLong] = useState(true)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [result, setResult] = useState<File>()
  const hasImages = tree.people.some((p) => p.photos.length)
  const canShare = !!result && !!navigator.canShare?.({ files: [result] })
  const drawing = diagram(format)
  async function download() {
    setError('')
    setLoading(true)
    try {
      const payload = {
        format,
        editable: format === 'html' && editable,
        all: !drawing || all,
        focus: position.focus,
        options: { ...opt, fullNames: long, photos: format !== 'ged' && fotos },
      }
      const response = await fetch('/api/trees/' + snap.id + '/download', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-rodnya': '1' },
        body: JSON.stringify(payload),
      })
      if (!response.ok)
        throw Error((await response.json().catch(() => ({}))).error || 'Не получилось скачать файл.')
      const blob = await response.blob()
      const name = (tree.title + (payload.all ? '' : ' — ветвь')).replace(/[\\/:*?"<>|]/g, '-') + '.' + format
      const file = new File([blob], name, { type: blob.type })
      setResult(file)
      const url = URL.createObjectURL(file)
      const link = document.createElement('a')
      link.href = url
      link.download = name
      document.body.append(link)
      link.click()
      link.remove()
      setTimeout(() => URL.revokeObjectURL(url), 60000)
    } catch (e) {
      setError(message(e))
    } finally {
      setLoading(false)
    }
  }
  async function send() {
    try {
      if (result) await navigator.share({ files: [result], title: tree.title })
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setError(message(e))
    }
  }
  return (
    <Modal title={share ? 'Отправить файлом' : 'Скачать дерево'} close={loading ? () => {} : close}>
      <div className="segmented radio formats">
        {keys.map((k) => (
          <button
            type="button"
            aria-pressed={format === k}
            key={k}
            className={format === k ? 'active' : ''}
            disabled={loading}
            onClick={() => {
              setResult(undefined)
              setError('')
              setFormat(k)
            }}
          >
            {formats[k][0]}
          </button>
        ))}
      </div>
      <p className="hint">{formats[format][1]}</p>
      {drawing ? (
        <div className="segmented radio">
          <button
            className={all ? 'active' : ''}
            disabled={loading}
            onClick={() => {
              setAll(true)
              setResult(undefined)
            }}
          >
            Всё древо · {tree.people.length}
          </button>
          <button
            className={!all ? 'active' : ''}
            disabled={loading}
            onClick={() => {
              setAll(false)
              setResult(undefined)
            }}
          >
            Ветвь · {count}
          </button>
        </div>
      ) : (
        <div className="notice-box">
          <Info />
          <p>
            В файле будет всё дерево, {peopleCount(tree.people.length)}. У получателя останется копия, доступ
            к ней нельзя отозвать.
          </p>
        </div>
      )}
      {format === 'html' && (
        <>
          <label className="switch">
            Разрешить правки в копии
            <input
              type="checkbox"
              checked={editable}
              disabled={loading}
              onChange={(e) => {
                setEditable(e.target.checked)
                setResult(undefined)
              }}
            />
          </label>
          {editable && (
            <p className="hint">
              Попроси родственника нажать «Сохранить файл» и прислать его обратно. Открой его через «Импорт»,
              чтобы посмотреть правки отдельно от оригинала.
            </p>
          )}
        </>
      )}
      {drawing && (
        <label className="switch">
          Полные имена и даты
          <input
            type="checkbox"
            checked={long}
            disabled={loading}
            onChange={(e) => {
              setLong(e.target.checked)
              setResult(undefined)
            }}
          />
        </label>
      )}
      {format !== 'ged' && hasImages && (
        <label className="switch">
          С фотографиями
          <input
            type="checkbox"
            checked={fotos}
            disabled={loading}
            onChange={(e) => {
              setPhotos(e.target.checked)
              setResult(undefined)
            }}
          />
        </label>
      )}
      <Alert>{error}</Alert>
      {result && (
        <div className="info-line">
          <Check />
          <div>
            <b>Файл готов</b>
            <small>{result.name}</small>
          </div>
        </div>
      )}
      <div className="buttons">
        <button className={'btn ' + (canShare ? 'outline' : 'primary')} onClick={download} disabled={loading}>
          <Download />
          {loading ? 'Готовим файл…' : 'Скачать ' + formats[format][0]}
        </button>
        {canShare && (
          <button className="btn primary" onClick={send}>
            <Share2 />
            Отправить
          </button>
        )}
      </div>
    </Modal>
  )
}

export function ImportDialog({ close, switched }: { close: () => void; switched: () => void }) {
  const { busy, importTree } = useFamily()
  const [error, setError] = useState('')
  const [file, setFile] = useState<File>()
  const [title, setTitle] = useState('')
  const input = useRef<HTMLInputElement>(null)
  function pick(f?: File) {
    if (!f) return
    if (f.size > 128 * 1024 * 1024) {
      setError('Выбери файл объёмом до 128 МБ.')
      return
    }
    if (!f.size) {
      setError('В этом файле нет данных.')
      return
    }
    setFile(f)
    setError('')
  }
  async function load() {
    if (!file || busy) return
    setError('')
    try {
      await importTree(file, title.trim())
      switched()
    } catch (e) {
      setError(message(e))
    }
  }
  return (
    <Modal title="Импорт дерева" close={busy ? () => {} : close}>
      <p className="hint">Откроем файл отдельным деревом. Все твои текущие записи останутся на месте.</p>
      <input
        ref={input}
        hidden
        type="file"
        accept=".ged,.gedcom,.zip,.json,.html,.htm"
        onChange={(e) => pick(e.target.files?.[0])}
      />
      <button
        className="drop-file"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault()
          pick(e.dataTransfer.files[0])
        }}
        disabled={busy}
        onClick={() => input.current?.click()}
      >
        <FileUp />
        <b>{file?.name || 'Выбрать файл'}</b>
        <small>{file ? 'Нажми, чтобы выбрать другой' : 'GEDCOM, ZIP, HTML или JSON до 128 МБ'}</small>
      </button>
      <label className="field">
        <span>Название дерева</span>
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Взять из файла"
          disabled={busy}
          maxLength={120}
        />
      </label>
      <div className="notice-box">
        <Info />
        <p>
          В Familio выбери «Сохранить копию древа». Для переноса снимков загрузи ZIP с файлом GEDCOM и папкой
          фотографий.
        </p>
      </div>
      <Alert>{error}</Alert>
      <div className="form-end">
        <button className="btn outline" disabled={busy} onClick={close}>
          Отмена
        </button>
        <button className="btn primary" onClick={load} disabled={!file || busy}>
          {busy ? 'Загружаем…' : 'Импортировать'}
        </button>
      </div>
    </Modal>
  )
}
