import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import {
  Camera,
  Plus,
  ChevronRight,
  UserRoundPlus,
  Heart,
  UserRound,
  Trash2,
  X,
  Star,
  ImagePlus,
  TriangleAlert,
  Undo2,
} from 'lucide-react'
import { portable, pictureInCopy } from '../data/portable'
import { useFamily } from '../data/workspace'
import { api, message } from '../data/api'
import {
  attach,
  blankPerson,
  graph,
  fullName,
  photoUrl,
  withoutPerson,
  relationInfo,
  relationOptions,
  uid,
  normalize,
  dates,
  type Gender,
  type Person,
  type Photo,
  type Relation,
} from '../data/model'
import { Portrait } from './Portrait'
import { Avatar, Modal, IconButton, PersonPicker } from './common'
type Close = { close: () => void }
export function Choices({
  base,
  add,
  close,
}: { base: Person; add: (base?: string, kind?: Relation) => void } & Close) {
  const { tree } = useFamily()
  const g = graph(tree)
  const parents = g.parents(base.id)
  return (
    <Modal title="Добавить человека" close={close}>
      <div className="from-person">
        <Avatar p={base} size={46} />
        <div>
          <small>Для кого</small>
          <b>{fullName(base)}</b>
        </div>
      </div>
      <div className="choices">
        {relationOptions.map(([kind, title, , gender]) => {
          const occupied =
            (kind === 'father' || kind === 'mother') &&
            (parents.find((p) => p.gender === gender) || parents.length === 2)
          if (occupied) return null
          const label =
            kind === 'partner'
              ? base.gender === 'male'
                ? 'Супруга'
                : base.gender === 'female'
                  ? 'Супруг'
                  : title
              : title
          return (
            <button
              type="button"
              className={'choice ' + gender}
              key={kind}
              onClick={() => add(base.id, kind)}
            >
              <span className="chip-icon">{kind === 'partner' ? <Heart /> : <UserRound />}</span>
              {label}
              <ChevronRight />
            </button>
          )
        })}
      </div>
      <button className="line-action" onClick={() => add()}>
        <UserRoundPlus />
        <span>
          <b>Без связи</b>
          <small>Человек появится на общем листе</small>
        </span>
        <ChevronRight />
      </button>
    </Modal>
  )
}

function Fields({ children, label, wide = false }: { children: ReactNode; label: string; wide?: boolean }) {
  return (
    <label className={'field' + (wide ? ' span2' : '')}>
      <span>{label}</span>
      {children}
    </label>
  )
}
export function Alert({ children }: { children: ReactNode }) {
  return children ? (
    <div className="alert" role="alert">
      <TriangleAlert />
      {children}
    </div>
  ) : null
}
export function Confirm({
  title,
  text,
  accept,
  close,
  danger = true,
  action,
}: Close & {
  title: string
  text: string
  accept: string
  action: () => void | Promise<void>
  danger?: boolean
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  return (
    <Modal title={title} close={busy ? () => {} : close}>
      <p className="dialog-message">{text}</p>
      <Alert>{error}</Alert>
      <div className="form-end">
        <button className="btn outline" type="button" disabled={busy} onClick={close}>
          Отмена
        </button>
        <button
          className={'btn ' + (danger ? 'danger' : 'primary')}
          type="button"
          disabled={busy}
          onClick={async () => {
            setBusy(true)
            try {
              await action()
            } catch (e) {
              setError(message(e))
            } finally {
              setBusy(false)
            }
          }}
        >
          {busy ? 'Сохраняем…' : accept}
        </button>
      </div>
    </Modal>
  )
}
export function RemovePerson({ p, close, after }: Close & { p: Person; after: () => void }) {
  const { tree, save } = useFamily()
  return (
    <Confirm
      title="Удалить человека?"
      text={
        fullName(p) +
        '. Его карточка, фотографии и связи исчезнут из текущего дерева. Карточки родственников останутся.'
      }
      accept="Удалить"
      action={async () => {
        await save(withoutPerson(tree, p.id), 'Удалена карточка · ' + fullName(p))
        after()
      }}
      close={close}
    />
  )
}

function dateProblem(raw: string) {
  const date = raw.trim()
  if (!date) return false
  if (/^\d{1,2}\.\d{1,2}\.\d{4}$/.test(date)) {
    const [day, month, year] = date.split('.').map(Number)
    const actual = new Date(Date.UTC(year, month - 1, day))
    return (
      actual.getUTCDate() !== day || actual.getUTCMonth() !== month - 1 || actual.getUTCFullYear() !== year
    )
  }
  return /^\d+$/.test(date) && date.length !== 4
}
function birthAfterDeath(p: Person) {
  const exact = (value: string) => /^(\d{1,2}\.\d{1,2}\.)?\d{4}$/.test(value.trim())
  if (!p.deceased || !exact(p.born) || !exact(p.died)) return false
  const toNumber = (d: string) =>
    d
      .split('.')
      .reverse()
      .reduce((s, n) => s * 100 + Number(n), 0)
  return p.born.includes('.') && p.died.includes('.')
    ? toNumber(p.born) > toNumber(p.died)
    : Number(p.born.slice(-4)) > Number(p.died.slice(-4))
}
type EditProps = Close & {
  initial?: Person
  base?: Person
  kind?: Relation
  done: (p: Person) => void
  remove?: () => void
  startSection?: string
}
export function Editor({ initial, base, kind, close, done, remove, startSection }: EditProps) {
  const { tree, snap, busy, save } = useFamily()
  const gender: Gender =
    kind === 'partner' && base
      ? base.gender === 'male'
        ? 'female'
        : base.gender === 'female'
          ? 'male'
          : 'unknown'
      : kind
        ? relationInfo(kind)[3]
        : 'unknown'
  const [draft, setDraft] = useState(() => (initial ? structuredClone(initial) : blankPerson(gender)))
  const [mode, setMode] = useState<'new' | 'existing'>('new')
  const [choice, setChoice] = useState<Person>()
  const [error, setError] = useState('')
  const [warn, setWarn] = useState<'discard' | 'duplicate' | 'updated' | ''>('')
  const [dirty, setDirty] = useState(false)
  const [loading, setLoading] = useState(false)
  const [previous, setPrevious] = useState<Photo[]>()
  const [crop, setCrop] = useState<Photo>()
  const [section, setSection] = useState(startSection || 'Данные')
  const [original, setOriginal] = useState(initial)
  const uploadInput = useRef<HTMLInputElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const g = useMemo(() => graph(tree), [tree])
  const isChild = kind === 'son' || kind === 'daughter'
  const partners = base ? g.peers(base.id) : []
  const [second, setSecond] = useState(isChild && partners.length === 1 ? partners[0].id : '')
  const [tags, setTags] = useState(draft.tags.join(', '))
  const field = <K extends keyof Person>(key: K, value: Person[K]) => {
    setDirty(true)
    setError('')
    setWarn('')
    setDraft((old) => ({ ...old, [key]: value }))
  }
  useEffect(() => {
    if (!dirty && !loading) return
    function beforeUnload(e: BeforeUnloadEvent) {
      e.preventDefault()
      e.returnValue = true
    }
    window.addEventListener('beforeunload', beforeUnload)
    return () => window.removeEventListener('beforeunload', beforeUnload)
  }, [dirty, loading])
  async function addPhotos(files: FileList | null) {
    if (!files?.length) return
    setLoading(true)
    const list = [...draft.photos]
    try {
      for (const file of Array.from(files)) {
        if (file.size > 25 * 1024 * 1024) throw Error('Файл «' + file.name + '» больше 25 МБ.')
        const { id } = portable
          ? await pictureInCopy(file, uid())
          : await api<{ id: string }>('/trees/' + snap.id + '/photo', 'POST', file)
        list.push({ id, caption: '' })
        field('photos', [...list])
      }
    } catch (e) {
      setError(message(e))
    } finally {
      setLoading(false)
      if (uploadInput.current) uploadInput.current.value = ''
    }
  }
  function changeSection(name: string) {
    setSection(name)
    scroller.current?.scrollTo(0, 0)
  }
  function cancel() {
    if (loading || busy) return
    if (dirty && warn !== 'discard') setWarn('discard')
    else close()
  }
  const chosen = mode === 'existing' ? choice : draft
  const existing = useMemo(
    () =>
      tree.people
        .filter((p) => p.id !== base?.id)
        .filter((p) => {
          if (!kind || !base) return true
          if (
            (kind === 'father' || kind === 'mother') &&
            (g.up.get(base.id)?.has(p.id) || g.down.get(base.id)?.has(p.id))
          )
            return false
          if (kind === 'partner' && g.partners.get(base.id)?.has(p.id)) return false
          if (isChild && g.down.get(base.id)?.has(p.id)) return false
          if ((kind === 'brother' || kind === 'sister') && g.siblings(base.id).some((s) => s.id === p.id))
            return false
          return true
        }),
    [base, kind, isChild, g, tree],
  )
  const heading = initial
    ? 'Изменить карточку'
    : kind
      ? 'Добавить ' + relationInfo(kind)[2]
      : tree.people.length
        ? 'Добавить человека'
        : 'Первый человек'
  const simple = (
    label: string,
    key: 'first' | 'last' | 'middle' | 'maiden' | 'born' | 'birthplace' | 'died' | 'deathplace',
    placeholder = '',
    auto = false,
  ) => (
    <Fields label={label}>
      <input
        name={key}
        maxLength={250}
        autoComplete="off"
        autoFocus={auto}
        value={draft[key]}
        placeholder={placeholder}
        onChange={(e) => field(key, e.target.value)}
      />
    </Fields>
  )
  const latest = initial ? tree.people.find((p) => p.id === initial.id) : undefined
  const concurrent = initial && JSON.stringify(latest) !== JSON.stringify(original)
  async function submit(e?: FormEvent, allowDuplicate = false) {
    e?.preventDefault()
    if (busy || loading || !chosen) return
    setError('')
    setWarn('')
    if (concurrent) {
      setWarn('updated')
      return
    }
    const person =
      mode === 'existing'
        ? g.get.get(chosen.id)
        : {
            ...draft,
            first: draft.first.trim(),
            last: draft.last.trim(),
            maiden: draft.maiden.trim(),
            middle: draft.middle.trim(),
            events: draft.events
              .filter((v) => v.title.trim() || v.date || v.place || v.note)
              .map((e) => ({ ...e, title: e.title.trim() || 'Событие' })),
            sources: draft.sources
              .filter((s) => s.url || s.title || s.note)
              .map((s) => ({
                ...s,
                url: s.url && !/^https?:\/\//i.test(s.url) ? 'https://' + s.url.trim() : s.url.trim(),
              })),
            tags: [
              ...new Set(
                tags
                  .split(',')
                  .map((t) => t.trim())
                  .filter(Boolean),
              ),
            ],
          }
    if (!person) {
      setError('Этот человек больше не в дереве. Обнови список.')
      return
    }
    if ((person.first || person.last || person.middle) && person.nameUnavailable && mode !== 'existing')
      delete person.nameUnavailable
    if (!person.first && !person.last && !person.middle && !person.nameUnavailable) {
      changeSection('Данные')
      setError('Укажи хотя бы имя или фамилию.')
      return
    }
    if (mode === 'new') {
      if (
        dateProblem(person.born) ||
        (person.deceased && dateProblem(person.died)) ||
        birthAfterDeath(person)
      ) {
        changeSection('Данные')
        setError('Проверь даты рождения и смерти. Если точная дата неизвестна, можно указать год.')
        return
      }
      for (const s of person.sources)
        if (s.url) {
          try {
            const u = new URL(s.url)
            if (!u.host || !/^https?:$/.test(u.protocol)) throw Error()
          } catch {
            changeSection('Источники')
            setError('Проверь адрес источника.')
            return
          }
        }
      if (
        !initial &&
        !allowDuplicate &&
        tree.people.some(
          (p) =>
            normalize(fullName(p)) === normalize(fullName(person)) &&
            (!person.born || !p.born || p.born === person.born),
        )
      ) {
        setWarn('duplicate')
        return
      }
    }
    try {
      if (base && !g.get.has(base.id))
        throw Error('Исходная карточка удалена. Закрой форму и выбери другого человека.')
      const next = attach(tree, base?.id || '', person, kind, isChild ? second : undefined)
      await save(
        next,
        (initial ? 'Изменена карточка' : mode === 'existing' ? 'Добавлена связь' : 'Добавлен человек') +
          ' · ' +
          fullName(person),
      )
      done(person)
    } catch (e) {
      setError(message(e))
    }
  }
  const inputTitle =
    mode === 'existing'
      ? 'Связать'
      : initial
        ? 'Сохранить'
        : tree.people.length
          ? 'Добавить'
          : 'Создать дерево'
  return (
    <Modal title={heading} close={cancel} wide bodyClass="editor">
      {base && (
        <div className="base-line">
          <Avatar p={base} size={30} />
          <span>
            <strong>{fullName(base)}</strong> · {relationInfo(kind!)[1].toLowerCase()}
          </span>
        </div>
      )}
      {kind && existing.length > 0 && (
        <div className="segmented radio edit-choice">
          <button
            className={mode === 'new' ? 'active' : ''}
            onClick={() => {
              setMode('new')
              setError('')
            }}
          >
            Новый человек
          </button>
          <button
            className={mode === 'existing' ? 'active' : ''}
            onClick={() => {
              setMode('existing')
              setError('')
            }}
          >
            Уже в дереве
          </button>
        </div>
      )}
      {isChild && partners.length > 0 && (
        <label className="co-parent">
          Второй родитель
          <select value={second} onChange={(e) => setSecond(e.target.value)}>
            <option value="">Не указывать</option>
            {partners
              .filter((p) => p.id !== choice?.id)
              .map((p) => (
                <option value={p.id} key={p.id}>
                  {fullName(p)}
                </option>
              ))}
          </select>
        </label>
      )}
      {mode === 'existing' ? (
        !choice ? (
          <div className="existing-picker">
            <PersonPicker people={existing} choose={(id) => setChoice(g.get.get(id))} />
          </div>
        ) : (
          <div className="from-person">
            <Avatar p={choice} />
            <div>
              <b>{fullName(choice)}</b>
              <small>{dates(choice, true)}</small>
            </div>
            <button className="text-button" onClick={() => setChoice(undefined)}>
              Другой
            </button>
          </div>
        )
      ) : (
        <>
          <div className="tabs">
            {['Данные', 'Фото', 'События', 'Источники'].map((t) => (
              <button
                type="button"
                key={t}
                className={t === section ? 'active' : ''}
                onClick={() => changeSection(t)}
              >
                {t}
              </button>
            ))}
          </div>
          <form className="fields-body" id="person-form" onSubmit={submit}>
            <input
              ref={uploadInput}
              data-testid="photo-files"
              type="file"
              multiple
              hidden
              accept="image/jpeg,image/png,image/webp,image/heic,image/avif,image/gif"
              onChange={(e) => addPhotos(e.target.files)}
            />
            <div className="form-scroller" ref={scroller}>
              {section === 'Данные' && (
                <div className="form-grid">
                  <div className="photo-choice span2">
                    <button
                      type="button"
                      className="photo-select"
                      onClick={() => uploadInput.current?.click()}
                      disabled={loading}
                    >
                      <Avatar p={draft} size={66} />
                      <span>
                        <Camera />
                      </span>
                    </button>
                    <div>
                      <button
                        type="button"
                        className="text-button"
                        disabled={loading}
                        onClick={() =>
                          draft.photos.length ? changeSection('Фото') : uploadInput.current?.click()
                        }
                      >
                        {loading ? 'Загружаем…' : draft.photos.length ? 'Изменить фото' : 'Добавить фото'}
                      </button>
                      <small>JPG, PNG или WebP до 25 МБ</small>
                    </div>
                  </div>
                  {simple('Имя', 'first', '', !initial)}
                  {simple('Фамилия', 'last')}
                  {simple('Отчество', 'middle')}
                  {simple('Фамилия при рождении', 'maiden')}
                  <div className="field span2" role="group" aria-label="Пол">
                    <span>Пол</span>
                    <span className="segmented radio">
                      {(
                        [
                          ['male', 'Мужской'],
                          ['female', 'Женский'],
                          ['unknown', 'Не указан'],
                        ] as const
                      ).map(([v, text]) => (
                        <button
                          type="button"
                          className={draft.gender === v ? 'active' : ''}
                          key={v}
                          aria-pressed={draft.gender === v}
                          onClick={() => field('gender', v)}
                        >
                          {text}
                        </button>
                      ))}
                    </span>
                  </div>
                  {simple('Дата рождения', 'born', 'Дата или год')}
                  {simple('Место рождения', 'birthplace')}
                  <label className="check span2">
                    <input
                      type="checkbox"
                      checked={draft.deceased}
                      onChange={(e) => field('deceased', e.target.checked)}
                    />
                    Человека уже нет в живых
                  </label>
                  {draft.deceased && (
                    <>
                      {simple('Дата смерти', 'died', 'Дата или год')}
                      {simple('Место смерти', 'deathplace')}
                    </>
                  )}
                  <Fields wide label="Биография">
                    <textarea
                      name="bio"
                      maxLength={80000}
                      rows={4}
                      value={draft.bio}
                      onChange={(e) => field('bio', e.target.value)}
                      placeholder="Чем запомнился человек, где жил и чем занимался"
                    />
                  </Fields>
                  <Fields wide label="Метки">
                    <input
                      maxLength={500}
                      placeholder="Через запятую"
                      name="tags"
                      value={tags}
                      onChange={(e) => {
                        setTags(e.target.value)
                        setDirty(true)
                      }}
                    />
                  </Fields>
                </div>
              )}
              {section === 'Фото' && (
                <div className="stack">
                  <div className="section-title">
                    <h3>Фотографии</h3>
                    <button
                      type="button"
                      disabled={loading}
                      onClick={() => uploadInput.current?.click()}
                      className="text-button"
                    >
                      <ImagePlus />
                      {loading ? 'Загружаем…' : 'Добавить фото'}
                    </button>
                  </div>
                  <p className="hint">
                    Первый снимок станет портретом на дереве. Остальные останутся в альбоме.
                  </p>
                  {draft.photos.map((pic, i) => (
                    <div className="edit-photo" key={pic.id}>
                      {i === 0 ? (
                        <button
                          type="button"
                          className="crop-entry"
                          aria-label="Настроить портрет"
                          onClick={() => setCrop(pic)}
                        >
                          <Avatar p={draft} size={80} />
                        </button>
                      ) : (
                        <img src={photoUrl(pic.id)} alt="" />
                      )}
                      <div>
                        <label className="field">
                          <span>{i === 0 ? 'Портрет' : 'Снимок ' + (i + 1)}</span>
                          <input
                            aria-label="Подпись к фото"
                            value={pic.caption}
                            placeholder="Что на фото"
                            maxLength={500}
                            onChange={(e) =>
                              field(
                                'photos',
                                draft.photos.map((ph) =>
                                  ph === pic ? { ...pic, caption: e.target.value } : ph,
                                ),
                              )
                            }
                          />
                        </label>
                        {i === 0 && (
                          <button type="button" className="text-button" onClick={() => setCrop(pic)}>
                            Настроить портрет
                          </button>
                        )}
                        {!!i && (
                          <button
                            type="button"
                            className="text-button"
                            onClick={() => field('photos', [pic, ...draft.photos.filter((ph) => ph !== pic)])}
                          >
                            <Star />
                            Сделать портретом
                          </button>
                        )}
                      </div>
                      <IconButton
                        label="Убрать снимок"
                        className="red"
                        onClick={() => {
                          setPrevious(draft.photos)
                          field(
                            'photos',
                            draft.photos.filter((ph) => ph !== pic),
                          )
                        }}
                      >
                        <X />
                      </IconButton>
                    </div>
                  ))}
                  {previous && (
                    <button
                      type="button"
                      className="text-button"
                      onClick={() => {
                        field('photos', [
                          ...previous,
                          ...draft.photos.filter((p) => !previous.some((v) => v.id === p.id)),
                        ])
                        setPrevious(undefined)
                      }}
                    >
                      <Undo2 />
                      Вернуть снимок
                    </button>
                  )}
                </div>
              )}
              {section === 'События' && (
                <div className="stack">
                  <p className="hint">Рождение и смерть заполняются на вкладке «Данные».</p>
                  {draft.events.map((ev, i) => {
                    const set = (v: Partial<typeof ev>) =>
                      field(
                        'events',
                        draft.events.map((old, j) => (j === i ? { ...ev, ...v } : old)),
                      )
                    return (
                      <div key={ev.id} className="form-grid entry">
                        <Fields label="Событие">
                          <input
                            type="text"
                            list="event-types"
                            maxLength={500}
                            value={ev.title}
                            onChange={(e) => set({ title: e.target.value })}
                          />
                        </Fields>
                        <Fields label="Дата">
                          <input
                            placeholder="Дата или год"
                            maxLength={255}
                            value={ev.date}
                            onChange={(e) => set({ date: e.target.value })}
                          />
                        </Fields>
                        <Fields label="Место" wide>
                          <input
                            maxLength={500}
                            value={ev.place}
                            onChange={(e) => set({ place: e.target.value })}
                          />
                        </Fields>
                        <Fields label="Описание" wide>
                          <textarea
                            rows={2}
                            value={ev.note}
                            onChange={(e) => set({ note: e.target.value })}
                          />
                        </Fields>
                        <button
                          type="button"
                          className="text-button red"
                          onClick={() =>
                            field(
                              'events',
                              draft.events.filter((o) => o.id !== ev.id),
                            )
                          }
                        >
                          <Trash2 />
                          Убрать событие
                        </button>
                      </div>
                    )
                  })}
                  <datalist id="event-types">
                    {['Бракосочетание', 'Переезд', 'Служба', 'Учёба', 'Работа', 'Путешествие'].map((t) => (
                      <option key={t} value={t} />
                    ))}
                  </datalist>
                  <button
                    type="button"
                    className="btn outline"
                    onClick={() =>
                      field('events', [
                        ...draft.events,
                        { id: uid(), title: '', date: '', place: '', note: '' },
                      ])
                    }
                  >
                    <Plus />
                    Добавить событие
                  </button>
                </div>
              )}
              {section === 'Источники' && (
                <div className="stack">
                  <p className="hint">
                    Здесь можно указать архив, ссылку на документ или записать, кто рассказал эту историю.
                  </p>
                  {draft.sources.map((s, i) => {
                    const set = (v: Partial<typeof s>) =>
                      field(
                        'sources',
                        draft.sources.map((old, j) => (j === i ? { ...s, ...v } : old)),
                      )
                    return (
                      <div className="form-grid entry" key={s.id}>
                        <Fields label="Название" wide>
                          <input
                            maxLength={500}
                            value={s.title}
                            onChange={(e) => set({ title: e.target.value })}
                          />
                        </Fields>
                        <Fields label="Ссылка" wide>
                          <input
                            type="text"
                            maxLength={4096}
                            placeholder="https://"
                            value={s.url}
                            onChange={(e) => set({ url: e.target.value })}
                          />
                        </Fields>
                        <Fields label="Комментарий" wide>
                          <textarea rows={2} value={s.note} onChange={(e) => set({ note: e.target.value })} />
                        </Fields>
                        <button
                          type="button"
                          className="text-button red"
                          onClick={() =>
                            field(
                              'sources',
                              draft.sources.filter((o) => o.id !== s.id),
                            )
                          }
                        >
                          <Trash2 />
                          Убрать источник
                        </button>
                      </div>
                    )
                  })}
                  <button
                    type="button"
                    className="btn outline"
                    onClick={() =>
                      field('sources', [...draft.sources, { id: uid(), title: '', note: '', url: '' }])
                    }
                  >
                    <Plus />
                    Добавить источник
                  </button>
                </div>
              )}
            </div>
          </form>
        </>
      )}
      <Alert>{error}</Alert>
      {crop && (
        <Portrait
          photo={crop}
          close={() => setCrop(undefined)}
          save={(photo) => {
            field(
              'photos',
              draft.photos.map((item) => (item.id === photo.id ? photo : item)),
            )
            setCrop(undefined)
          }}
        />
      )}
      {warn === 'discard' ? (
        <div className="decision">
          <span>Закрыть без сохранения?</span>
          <button className="btn outline" onClick={() => setWarn('')}>
            Остаться
          </button>
          <button className="btn danger" onClick={close}>
            Не сохранять
          </button>
        </div>
      ) : warn === 'duplicate' ? (
        <div className="decision">
          <span>В дереве уже есть человек с таким именем. Это другой человек?</span>
          <button
            className="btn outline"
            onClick={() => {
              setWarn('')
              if (kind) setMode('existing')
            }}
          >
            {kind ? 'Выбрать своего' : 'Проверить'}
          </button>
          <button className="btn primary" onClick={() => submit(undefined, true)}>
            Да, добавить
          </button>
        </div>
      ) : warn === 'updated' ? (
        <div className="decision">
          <span>Карточку изменили, пока ты её заполнял. Твой черновик пока здесь.</span>
          <button className="btn outline" onClick={close}>
            Закрыть
          </button>
          {latest && (
            <button
              className="btn primary"
              onClick={() => {
                setOriginal(latest)
                setDraft(latest)
                setTags(latest.tags.join(', '))
                setWarn('')
                setDirty(false)
              }}
            >
              Взять новую версию
            </button>
          )}
        </div>
      ) : (
        <div className="form-end">
          {initial && remove && (
            <IconButton className="red" label="Удалить человека" onClick={remove}>
              <Trash2 />
            </IconButton>
          )}
          <span className="spacer" />
          <button className="btn outline" onClick={cancel} disabled={busy || loading}>
            Отмена
          </button>
          <button
            className="btn primary"
            type="button"
            onClick={() => submit()}
            disabled={busy || loading || !chosen}
          >
            {loading ? 'Загружаем…' : busy ? 'Сохраняем…' : inputTitle}
          </button>
        </div>
      )}
    </Modal>
  )
}
