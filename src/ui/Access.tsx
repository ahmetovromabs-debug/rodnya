import { useEffect, useRef, useState, type FormEvent } from 'react'
import QRCode from 'qrcode'
import {
  QrCode,
  Check,
  ChevronRight,
  Copy,
  FileDown,
  History,
  Info,
  Link2,
  Network,
  PenLine,
  Plus,
  UsersRound,
  Eye,
  Link2Off,
  Share2,
  RotateCcw,
  UserRound,
  FolderTree,
  Settings2,
  HelpCircle,
  Download,
  Upload,
} from 'lucide-react'
import { portable } from '../data/portable'
import { api, message } from '../data/api'
import { emptyTree, peopleCount, personName, type Invite, type Change, type Snapshot } from '../data/model'
import { useFamily } from '../data/workspace'
import { Modal, IconButton, Avatar } from './common'
import { Alert, Confirm } from './Editor'
import type { Panel } from '../App'

type DialogProps = { show: (panel: Panel) => void; close: () => void }
const roleNames = { edit: 'Можно редактировать', view: 'Только просмотр', owner: 'Моё дерево' }
const stamp = (date: string) =>
  new Intl.DateTimeFormat('ru-RU', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(date))
export function Trees({ show, close, switched }: DialogProps & { switched: () => void }) {
  const { snap, data, requestTree, busy, owner, makeTree, tree, notify } = useFamily()
  const [error, setError] = useState('')
  async function pick(id: string) {
    try {
      if (id !== snap.id) {
        await requestTree(id)
        switched()
      } else close()
    } catch (e) {
      setError(message(e))
    }
  }
  return (
    <Modal title="Мои деревья" close={close}>
      <div className="menu-list">
        {data.trees.map((t) => (
          <button
            type="button"
            className={'line-action' + (t.id === snap.id ? ' chosen' : '')}
            key={t.id}
            disabled={busy}
            onClick={() => pick(t.id)}
          >
            <span className="chip-icon">
              <Network />
            </span>
            <span>
              <b>{t.title}</b>
              <small>
                {peopleCount(t.count)} · {roleNames[t.role]}
              </small>
            </span>
            {t.id === snap.id ? <Check /> : <ChevronRight />}
          </button>
        ))}
      </div>
      {!portable && (
        <div className="menu-list ruled">
          {tree.people.length > 0 && (
            <button
              className="line-action"
              disabled={busy}
              onClick={async () => {
                try {
                  await makeTree({ ...tree, title: (tree.title + ' — копия').slice(0, 120) })
                  switched()
                  notify('У тебя своя копия. Изменения увидишь только ты.')
                } catch (e) {
                  setError(message(e))
                }
              }}
            >
              <Copy />
              <span>
                <b>Сохранить копию себе</b>
                <small>Редактировать отдельно от оригинала</small>
              </span>
              <ChevronRight />
            </button>
          )}
          {owner && (
            <button className="line-action" onClick={() => show('rename')}>
              <PenLine />
              <b>Переименовать дерево</b>
              <ChevronRight />
            </button>
          )}
          <button className="line-action" onClick={() => show('new')}>
            <Plus />
            <span>
              <b>Создать дерево</b>
              <small>Без изменений в текущем дереве</small>
            </span>
            <ChevronRight />
          </button>
          <button className="line-action" onClick={() => show('import')}>
            <Upload />
            <span>
              <b>Импортировать из файла</b>
              <small>GEDCOM, HTML или резервная копия</small>
            </span>
            <ChevronRight />
          </button>
        </div>
      )}
      <Alert>{error}</Alert>
    </Modal>
  )
}

export function NameForm({
  mode,
  close,
  switched,
}: {
  mode: 'new' | 'rename' | 'name'
  close: () => void
  switched: () => void
}) {
  const { makeTree, save, tree, busy, data, setName, notify } = useFamily()
  const [value, setValue] = useState(mode === 'rename' ? tree.title : mode === 'name' ? data.name : '')
  const [error, setError] = useState('')
  async function submit(e: FormEvent) {
    e.preventDefault()
    const name = value.trim()
    if (!name && mode !== 'name') {
      setError('Введи название дерева.')
      return
    }
    try {
      if (mode === 'name') {
        await setName(name)
        notify('Имя сохранено')
      }
      if (mode === 'rename') await save({ ...tree, title: name }, 'Изменено название дерева')
      if (mode === 'new') {
        await makeTree(emptyTree(name))
        switched()
      }
      close()
    } catch (e) {
      setError(message(e))
    }
  }
  return (
    <Modal
      title={mode === 'new' ? 'Новое дерево' : mode === 'name' ? 'Имя для истории' : 'Название дерева'}
      close={close}
    >
      <form className="stack" onSubmit={submit}>
        <label className="field">
          <span>{mode === 'name' ? 'Как подписывать твои правки' : 'Название'}</span>
          <input
            autoFocus
            autoComplete="off"
            maxLength={mode === 'name' ? 60 : 120}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder={mode === 'name' ? 'Твоё имя' : 'Моё древо'}
          />
        </label>
        {mode === 'new' && (
          <p className="hint">
            Текущее дерево останется в списке. Переключаться можно через название над деревом.
          </p>
        )}
        <Alert>{error}</Alert>
        <div className="form-end">
          <button type="button" className="btn outline" onClick={close}>
            Отмена
          </button>
          <button type="submit" className="btn primary" disabled={busy}>
            {mode === 'new' ? 'Создать' : 'Сохранить'}
          </button>
        </div>
      </form>
    </Modal>
  )
}
export function More({ show, close }: DialogProps) {
  const { tree, owner, edit, data } = useFamily()
  const entries = [
    ['trees', FolderTree, 'Мои деревья', 'Создать или открыть другое дерево', true],
    ['options', Settings2, 'Вид дерева', 'Поколения, подписи и фотографии', !!tree.people.length],
    ['export', Download, 'Скачать дерево', 'PDF, изображение, GEDCOM или копия', !!tree.people.length],
    ['import', Upload, 'Загрузить из файла', 'Открыть в отдельном дереве', true],
    ['share', UsersRound, 'Совместный доступ', 'Приглашения и права', owner],
    ['history', History, 'История изменений', 'Посмотреть или вернуть прошлую версию', owner],
    ['name', UserRound, 'Подпись правок', data.name || 'Указать имя', edit],
    ['help', HelpCircle, 'Управление деревом', 'Жесты и клавиши', true],
  ] as const
  return (
    <Modal title="Меню дерева" close={close}>
      <div className="menu-list">
        {entries
          .filter(
            (x) =>
              x[4] &&
              (!portable || ['options', 'help'].includes(x[0]) || (portable.published && x[0] === 'export')),
          )
          .map(([k, Icon, title, hint]) => (
            <button key={k} className="line-action" onClick={() => show(k)}>
              <Icon />
              <span>
                <b>{title}</b>
                <small>{hint}</small>
              </span>
              <ChevronRight />
            </button>
          ))}
      </div>
    </Modal>
  )
}

export function Share({
  close,
  sendFile,
  personId,
}: {
  close: () => void
  personId: string
  sendFile: (mode: { photos: boolean; editable: boolean }) => void
}) {
  const { snap, data, tree, position } = useFamily()
  const [role, setRole] = useState<'view' | 'edit'>('view')
  const [withPhotos, setPhotos] = useState(true)
  const [label, setLabel] = useState('')
  const [url, setUrl] = useState('')
  const [invites, setInvites] = useState<Invite[]>([])
  const [revoke, setRevoke] = useState<Invite>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  const [code, setCode] = useState('')
  const [showCode, setShowCode] = useState(false)
  const [tab, setTab] = useState<'share' | 'list'>('share')
  const input = useRef<HTMLInputElement>(null)
  const base = '/trees/' + snap.id + '/links'
  useEffect(() => {
    let mounted = true
    api<Invite[]>(base)
      .then((list) => {
        if (mounted) setInvites(list)
      })
      .catch((e) => {
        if (mounted) setError(message(e))
      })
    return () => {
      mounted = false
    }
  }, [base])
  async function copy(value: string) {
    let success = false
    try {
      await navigator.clipboard.writeText(value)
      success = true
    } catch {
      if (input.current) {
        input.current.focus()
        input.current.select()
        success = document.execCommand('copy')
      }
    }
    setCopied(success)
    if (!success) setError('Выдели ссылку и скопируй её вручную.')
    else setError('')
  }
  async function create() {
    setBusy(true)
    setError('')
    setCopied(false)
    try {
      const answer = await api<{ key: string; base: string }>(base, 'POST', {
        role,
        withPhotos: role === 'edit' || withPhotos,
        label,
      })
      const hash = new URLSearchParams({
        invite: answer.key,
        view: position.page === 'tree' && position.all ? 'all' : 'branch',
      })
      if (personId) hash.set('person', personId)
      const link = (answer.base || location.origin) + '/tree#' + hash.toString()
      setUrl(link)
      setShowCode(false)
      setCode('')
      QRCode.toDataURL(link, {
        width: 360,
        margin: 4,
        errorCorrectionLevel: 'M',
        color: { dark: '#192437', light: '#ffffff' },
      })
        .then(setCode)
        .catch(() => {})
      try {
        await navigator.clipboard.writeText(link)
        setCopied(true)
      } catch {}
      setInvites(await api<Invite[]>(base))
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }
  const offline = data.local && !data.sharedBase
  const onLan = data.local && !!data.sharedBase
  const person = tree.people.find((p) => p.id === personId)
  return (
    <>
      <Modal title="Поделиться деревом" close={busy ? () => {} : close}>
        <div className="segmented radio">
          <button className={tab === 'share' ? 'active' : ''} onClick={() => setTab('share')}>
            Приглашение
          </button>
          <button className={tab === 'list' ? 'active' : ''} onClick={() => setTab('list')}>
            Активные ссылки · {invites.length}
          </button>
        </div>
        {tab === 'share' ? (
          <>
            <div className="from-person">
              {person ? (
                <Avatar p={person} size={46} />
              ) : (
                <span className="chip-icon">
                  <Network />
                </span>
              )}
              <div>
                <b>{tree.title}</b>
                <small>
                  {peopleCount(tree.people.length)} ·{' '}
                  {position.page === 'tree' && position.all
                    ? 'Общий лист'
                    : person
                      ? 'В центре · ' + personName(person)
                      : 'Новое дерево'}
                </small>
              </div>
            </div>
            {!url ? (
              <>
                <div className="role-choices">
                  {(['view', 'edit'] as const).map((v) => (
                    <button
                      key={v}
                      disabled={busy}
                      type="button"
                      aria-pressed={role === v}
                      onClick={() => setRole(v)}
                      className={'line-action role-choice ' + (role === v ? 'chosen' : '')}
                    >
                      {v === 'edit' ? <PenLine /> : <Eye />}
                      <span>
                        <b>{roleNames[v]}</b>
                        <small>
                          {v === 'view'
                            ? 'Можно открыть любую ветвь и сохранить себе копию.'
                            : 'Правки, фотографии и новые люди появятся у всех.'}
                        </small>
                      </span>
                      <span className="rdot" />
                    </button>
                  ))}
                </div>
                {role === 'view' ? (
                  <label className="switch">
                    Показывать фотографии
                    <input
                      type="checkbox"
                      checked={withPhotos}
                      onChange={(e) => setPhotos(e.target.checked)}
                    />
                  </label>
                ) : (
                  <p className="hint">
                    Редактор видит все фотографии и может менять и удалять записи. Ссылки и историю
                    контролируешь только ты.
                  </p>
                )}
                <label className="field">
                  <span>Название ссылки для себя</span>
                  <input
                    maxLength={80}
                    value={label}
                    onChange={(e) => setLabel(e.target.value)}
                    placeholder="Необязательно"
                  />
                </label>
              </>
            ) : (
              <div className="stack">
                <div className="info-line">
                  <Check />
                  <div>
                    <b>{copied ? 'Ссылка скопирована' : 'Ссылка готова'}</b>
                    <small>
                      {roleNames[role]} ·{' '}
                      {withPhotos || role === 'edit' ? 'С фотографиями' : 'Без фотографий'}
                    </small>
                  </div>
                </div>
                <label className="field">
                  <span>Ссылка для приглашения</span>
                  <input
                    ref={input}
                    readOnly
                    aria-label="Ссылка для приглашения"
                    value={url}
                    onFocus={(e) => e.target.select()}
                  />
                </label>
                <div className="buttons">
                  <button className="btn primary" onClick={() => copy(url)}>
                    <Copy />
                    Скопировать
                  </button>
                  {!!navigator.share && (
                    <button
                      className="btn outline"
                      onClick={async () => {
                        try {
                          await navigator.share({ title: tree.title, url })
                        } catch (e) {
                          if ((e as Error).name !== 'AbortError') setError(message(e))
                        }
                      }}
                    >
                      <Share2 />
                      Отправить
                    </button>
                  )}
                </div>
                {code && (
                  <div className="invite-qr">
                    <button
                      type="button"
                      className="text-button"
                      aria-expanded={showCode}
                      onClick={() => setShowCode(!showCode)}
                    >
                      <QrCode />
                      {showCode ? 'Скрыть QR-код' : 'Показать QR-код'}
                    </button>
                    {showCode && (
                      <div>
                        <img src={code} alt="QR-код приглашения" />
                        <small>Наведи камеру телефона на код</small>
                      </div>
                    )}
                  </div>
                )}
                <button
                  className="text-button"
                  onClick={() => {
                    setUrl('')
                    setLabel('')
                    setError('')
                    setCopied(false)
                  }}
                >
                  Создать ещё одну ссылку
                </button>
              </div>
            )}
            <div className="notice-box">
              <Info />
              <p>
                {offline
                  ? 'Эта ссылка откроется только на этом компьютере. Чтобы передать дерево на другое устройство, скачай копию.'
                  : onLan
                    ? 'Ссылка работает в одной сети Wi-Fi, пока на этом Mac запущен сайт. Доступ получит каждый, у кого есть ссылка.'
                    : 'Ссылка даёт доступ ко всему дереву, даже если открывается на одной ветви. Доступ можно отозвать.'}
              </p>
            </div>
          </>
        ) : (
          <div className="stack">
            <p className="hint">
              Если закрыть доступ, эта ссылка перестанет работать у всех, кто её открывал. Скачанные копии
              останутся у получателей.
            </p>
            {!invites.length ? (
              <p className="empty-note">Активных ссылок пока нет.</p>
            ) : (
              invites.map((item) => (
                <div key={item.id} className="info-line">
                  <Link2 />
                  <div>
                    <b>{item.label || roleNames[item.role]}</b>
                    <small>
                      {item.label ? roleNames[item.role] + ' · ' : ''}
                      {item.withPhotos ? 'С фотографиями' : 'Без фотографий'}
                    </small>
                    <small>
                      {stamp(item.created)} · Подключений {item.guests}
                    </small>
                  </div>
                  <IconButton label="Закрыть доступ" className="red" onClick={() => setRevoke(item)}>
                    <Link2Off />
                  </IconButton>
                </div>
              ))
            )}
          </div>
        )}
        <Alert>{error}</Alert>
        {tab === 'share' && !url && (
          <>
            <button className="btn primary" onClick={create} disabled={busy}>
              <Link2 />
              {busy ? 'Создаём…' : 'Создать ссылку'}
            </button>
            {tree.people.length > 0 && (
              <button
                className="text-button"
                onClick={() => sendFile({ photos: role === 'edit' || withPhotos, editable: role === 'edit' })}
                disabled={busy}
              >
                <FileDown />
                Отправить файлом без Wi-Fi
              </button>
            )}
          </>
        )}
      </Modal>
      {revoke && (
        <Confirm
          title="Закрыть доступ?"
          text="По этой ссылке больше не получится открыть дерево. У других приглашений права останутся."
          accept="Закрыть доступ"
          close={() => setRevoke(undefined)}
          action={async () => {
            await api(base + '/' + revoke.id, 'DELETE')
            setInvites(invites.filter((i) => i.id !== revoke.id))
            setRevoke(undefined)
            setUrl('')
            setLabel('')
          }}
        />
      )}
    </>
  )
}

export function Revisions({ close }: { close: () => void }) {
  const { snap, reload, notify } = useFamily()
  const [items, setItems] = useState<Change[]>()
  const [past, setPast] = useState<Change>()
  const [error, setError] = useState('')
  useEffect(() => {
    api<Change[]>('/trees/' + snap.id + '/history')
      .then(setItems)
      .catch((e) => setError(message(e)))
  }, [snap.id, snap.version])
  return (
    <>
      <Modal title="История изменений" close={close}>
        <p className="hint">
          Можно вернуться к первой или одной из ста последних версий. Новые правки останутся в истории.
        </p>
        <Alert>{error}</Alert>
        <div className="menu-list history">
          {items ? (
            items.map((c) => (
              <div className="info-line" key={c.version}>
                <div>
                  <small>
                    {stamp(c.date)} · {c.author}
                  </small>
                  <b>{c.text}</b>
                </div>
                {c.version === snap.version ? (
                  <small>Сейчас</small>
                ) : (
                  <IconButton label={'Вернуть версию ' + c.version} onClick={() => setPast(c)}>
                    <RotateCcw />
                  </IconButton>
                )}
              </div>
            ))
          ) : (
            <p className="hint">Загружаем историю…</p>
          )}
        </div>
      </Modal>
      {past && (
        <Confirm
          title="Вернуть версию?"
          text={stamp(past.date) + ' · ' + past.text + '. Изменение увидят все, кому ты дал доступ.'}
          accept="Вернуть"
          danger={false}
          close={() => setPast(undefined)}
          action={async () => {
            reload(
              await api<Snapshot>('/trees/' + snap.id + '/restore', 'POST', {
                past: past.version,
                version: snap.version,
              }),
            )
            setPast(undefined)
            notify('Версия восстановлена')
            close()
          }}
        />
      )}
    </>
  )
}
