import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Network,
  UsersRound,
  MapPin,
  Images,
  Search,
  Share2,
  ChevronDown,
  UserRoundPlus,
  SlidersHorizontal,
  Ellipsis,
  GitFork,
  Plus,
  ChevronLeft,
  FileDown,
  SquarePen,
  LockKeyhole,
  HelpCircle,
  Upload,
  ChevronRight,
} from 'lucide-react'
import { useFamily, type Page } from './data/workspace'
import {
  defaults,
  ageText,
  lifeEvents,
  peopleCount,
  generationCount,
  personName,
  fullName,
  dates,
  graph,
  relatives,
  type Relation,
  type ViewOptions,
} from './data/model'
import { buildChart } from './tree/layout'
import { Stage } from './tree/Stage'
import { Avatar, IconButton, Modal, PersonPicker } from './ui/common'

import { Directory, PhotoViewer } from './ui/Directory'
import { Trees, NameForm, More, Share, Revisions } from './ui/Access'
import { portable } from './data/portable'
import { ExportDialog, ImportDialog } from './ui/Transfer'
import { PublishedDownloads, PublishedShare } from './ui/Published'
import { Choices, Editor, RemovePerson } from './ui/Editor'

const tabs = [
  ['tree', 'Древо', Network],
  ['people', 'Люди', UsersRound],
  ['photos', 'Фото', Images],
  ['places', 'Места', MapPin],
] as const
export type Panel =
  | 'search'
  | 'trees'
  | 'new'
  | 'rename'
  | 'share'
  | 'options'
  | 'more'
  | 'export'
  | 'sharefile'
  | 'import'
  | 'history'
  | 'help'
  | 'add'
  | 'edit'
  | 'choose'
  | 'remove'
  | 'name'
  | 'all'
  | 'photo'
  | 'person'
function options() {
  try {
    return { ...defaults, ...JSON.parse(localStorage.getItem('rodnya.options') || '{}') } as ViewOptions
  } catch {
    return defaults
  }
}

export function App() {
  const family = useFamily()
  const { snap, tree, position, owner, edit, go } = family
  const { page, focus, all } = position
  const [dialog, setDialog] = useState<Panel>()
  const [selected, setSelected] = useState('')
  const [fullScreen, setFullScreen] = useState(false)
  const [related, setRelated] = useState('')
  const [section, setSection] = useState('Данные')
  const relatedPerson = tree.people.find((p) => p.id === related)
  const [relation, setRelation] = useState<Relation>()
  const [opt, setOpt] = useState(options)
  const [album, setAlbum] = useState({ id: '', index: 0 })
  const [fileMode, setFileMode] = useState({ editable: false, photos: true })
  const [fitKey, setFitKey] = useState(0)
  const smallRule = '(max-width:739px), (max-width:935px) and (orientation:portrait)'
  const [small, setSmall] = useState(() => matchMedia(smallRule).matches)
  useEffect(() => {
    const mq = matchMedia(smallRule)
    const update = () => setSmall(mq.matches)
    mq.addEventListener('change', update)
    return () => mq.removeEventListener('change', update)
  }, [])
  const current = tree.people.find((p) => p.id === focus) || tree.people.find((p) => p.id === tree.home)
  const selectedPerson = tree.people.find((p) => p.id === selected)
  const complete = useMemo(() => buildChart(tree, tree.home, true, opt), [tree, opt])
  const branch = useMemo(() => buildChart(tree, focus, false, opt, small), [tree, focus, opt, small])
  const chart = all ? complete : branch
  const titleRef = useRef<HTMLButtonElement>(null)
  const show = useCallback((panel: Panel) => setDialog(panel), [])
  const close = useCallback(() => setDialog(undefined), [])
  const choose = useCallback(
    (id: string) => {
      setSelected(id)
      close()
    },
    [close],
  )
  const center = useCallback(
    (id: string) => {
      if (position.page === 'tree' && position.focus === id && !position.all) setFitKey((k) => k + 1)
      go({ focus: id, all: false, page: 'tree', profile: '' })
      close()
      setSelected('')
    },
    [close, go, position],
  )
  function switchPage(page: Page) {
    go({ page, profile: '' })
    setSelected('')
    close()
    setFullScreen(false)
  }
  function showAll(next: boolean) {
    if (all === next) setFitKey((k) => k + 1)
    go({ all: next, profile: '', page: 'tree' })
    setSelected('')
    close()
  }
  function applyOpt(v: Partial<ViewOptions>) {
    const value = { ...opt, ...v }
    if (!portable)
      try {
        localStorage.setItem('rodnya.options', JSON.stringify(value))
      } catch {}
    setOpt(value)
  }
  function add(id = '', kind?: Relation) {
    if (!edit) return
    setRelated(id)
    setRelation(kind)
    show(id && !kind ? 'choose' : 'add')
  }
  function detail(id: string) {
    setSelected('')
    go({ profile: id, page: 'people' })
    close()
  }
  function editPerson(id: string, from = 'Данные') {
    setRelated(id)
    setSection(from)
    show('edit')
  }
  function photo(id: string, index = 0) {
    setAlbum({ id, index })
    show('photo')
  }
  useEffect(() => {
    document.title = tree.title + ' · Родня'
  }, [tree.title])
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        (e.target as Element).closest('input,textarea,select,dialog') ||
        document.querySelector('dialog[open]')
      )
        return
      if (e.key === 'Escape') {
        if (dialog) close()
        else if (selected) setSelected('')
        else if (fullScreen) setFullScreen(false)
      }
      if (e.key === '/' || ((e.metaKey || e.ctrlKey) && e.code === 'KeyK')) {
        e.preventDefault()
        show('search')
      }
    }
    function back() {
      setSelected('')
      close()
    }
    window.addEventListener('keydown', key)
    window.addEventListener('popstate', back)
    return () => {
      window.removeEventListener('keydown', key)
      window.removeEventListener('popstate', back)
    }
  }, [selected, dialog, close, show, fullScreen])
  function switched() {
    setSelected('')
    close()
    setFullScreen(false)
  }
  const dialogs = { show, close, switched }
  return (
    <div
      className={
        'app' + (fullScreen ? ' fullscreen' : '') + (selectedPerson && page === 'tree' ? ' drawer-open' : '')
      }
    >
      <header className="header">
        <button className="logo" onClick={() => center(tree.home)} title="К началу дерева">
          <img src={portable?.published ? './mark.svg' : '/mark.svg'} alt="" width="39" height="41" />
          Родня
        </button>
        <nav className="nav" aria-label="Разделы">
          {tabs.map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              className={page === id ? 'active' : ''}
              aria-current={page === id ? 'page' : undefined}
              onClick={() => switchPage(id)}
            >
              <Icon />
              {label}
            </button>
          ))}
        </nav>
        <div className="header-end">
          <button className="quick-search" aria-label="Найти человека" onClick={() => show('search')}>
            <Search />
            <span>Найти человека</span>
            <kbd>⌘ K</kbd>
          </button>
          {portable && edit ? (
            <button
              className="btn primary share"
              aria-label="Сохранить файл"
              onClick={family.saveFile}
              disabled={family.busy}
            >
              <FileDown />
              <span>Сохранить файл</span>
            </button>
          ) : portable && !portable.published ? (
            <button className="btn quiet share" title="О файле" onClick={() => show('help')}>
              <LockKeyhole />
              <span>Копия для просмотра</span>
            </button>
          ) : owner || portable?.published ? (
            <button className="btn primary share" aria-label="Поделиться" onClick={() => show('share')}>
              <Share2 />
              <span>Поделиться</span>
            </button>
          ) : (
            <button className="btn quiet share" title="Открыть мои деревья" onClick={() => show('trees')}>
              {edit ? <SquarePen /> : <LockKeyhole />}
              <span>{edit ? 'Редактор' : 'Просмотр'}</span>
            </button>
          )}
        </div>
      </header>
      {page === 'tree' ? (
        <main className="workspace">
          <div className="top-controls">
            <div className="title-block">
              <button ref={titleRef} className="tree-title" onClick={() => show('trees')} title="Мои деревья">
                <span>{tree.title}</span>
                <ChevronDown />
              </button>
              <div className="figures">
                {!all && branch.cards.length < tree.people.length
                  ? 'В ветви ' + branch.cards.length + ' из ' + tree.people.length
                  : peopleCount(tree.people.length)}{' '}
                {!!tree.people.length && (
                  <>
                    <i />
                    {generationCount(complete.generations)}
                  </>
                )}
              </div>
            </div>
            {tree.people.length > 0 && (
              <div className="segmented mode">
                <button
                  type="button"
                  className={!all ? 'active' : ''}
                  aria-pressed={!all}
                  onClick={() => showAll(false)}
                >
                  <GitFork />
                  Ветвь
                </button>
                <button
                  type="button"
                  className={all ? 'active' : ''}
                  aria-pressed={all}
                  onClick={() => showAll(true)}
                >
                  <Network />
                  Всё древо
                </button>
              </div>
            )}
            <div className="actions">
              {edit && current && (
                <button
                  type="button"
                  className="btn add-person float"
                  aria-label="Добавить человека"
                  onClick={() => add(selectedPerson?.id || current.id)}
                >
                  <UserRoundPlus />
                  <span>Добавить</span>
                </button>
              )}
              {current && (
                <IconButton className="float" label="Настроить вид" onClick={() => show('options')}>
                  <SlidersHorizontal />
                </IconButton>
              )}
              <IconButton className="float" label="Меню дерева" onClick={() => show('more')}>
                <Ellipsis />
              </IconButton>
            </div>
          </div>
          {current ? (
            <Stage
              key={snap.id + fitKey}
              chart={chart}
              opts={opt}
              focus={focus}
              home={tree.home}
              active={selected}
              drawer={!!selectedPerson}
              edit={edit}
              select={choose}
              center={center}
              add={add}
              close={() => setSelected('')}
              fullScreen={fullScreen}
              toggleScreen={() => setFullScreen((x) => !x)}
            />
          ) : (
            <div className="empty-start">
              <img src={portable?.published ? './mark.svg' : '/mark.svg'} width={60} alt="" />
              <h1>{edit ? 'С кого начнём?' : 'Это древо пока пусто'}</h1>
              {edit && (
                <>
                  <p>Добавь себя или близкого человека, а потом свяжи его с родными.</p>
                  <div className="row">
                    <button className="btn primary" onClick={() => add()}>
                      <Plus />
                      Добавить человека
                    </button>
                    {!portable && (
                      <button className="btn outline" onClick={() => show('import')}>
                        <Upload />
                        Импорт
                      </button>
                    )}
                  </div>
                </>
              )}
            </div>
          )}
          <div className="foot-left">
            <IconButton className="float" label="Как управлять деревом" onClick={() => show('help')}>
              <HelpCircle />
            </IconButton>
            {(!portable || portable.published) && current && (
              <button
                className="btn float download-trigger"
                aria-label="Скачать"
                onClick={() => show('export')}
              >
                <FileDown />
                <span>Скачать</span>
              </button>
            )}
          </div>
          {selectedPerson && (
            <aside key={selectedPerson.id} className="drawer">
              <div className="drawer-bar">
                <button type="button" className="text-button" onClick={() => setSelected('')}>
                  <ChevronLeft />К дереву
                </button>
                {edit && (
                  <IconButton label="Изменить" onClick={() => editPerson(selectedPerson.id)}>
                    <SquarePen />
                  </IconButton>
                )}
              </div>
              <div className="profile-hero">
                <button
                  className="photo-open"
                  disabled={!selectedPerson.photos.length}
                  onClick={() => photo(selectedPerson.id)}
                >
                  <Avatar p={selectedPerson} size={104} />
                </button>
                <h2>{fullName(selectedPerson)}</h2>
                <p>
                  {[dates(selectedPerson, true), ageText(selectedPerson), selectedPerson.birthplace]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
                <div className="row">
                  <button className="btn primary" onClick={() => center(selectedPerson.id)}>
                    <Network />
                    Показать ветвь
                  </button>
                  <button className="btn outline" onClick={() => detail(selectedPerson.id)}>
                    Профиль
                  </button>
                </div>
              </div>
              <section>
                <div className="section-title">
                  <h3>Родственники</h3>
                  {edit && (
                    <button className="text-button" onClick={() => add(selectedPerson.id)}>
                      <Plus />
                      Добавить
                    </button>
                  )}
                </div>
                {relatives(graph(tree), selectedPerson.id).map((r) => (
                  <button className="relative" key={r.kind + r.p.id} onClick={() => choose(r.p.id)}>
                    <Avatar p={r.p} size={42} />
                    <span>
                      <b>{personName(r.p)}</b>
                      <small>{r.label}</small>
                    </span>
                    <ChevronRight />
                  </button>
                ))}
              </section>
              <section>
                <h3>Биография</h3>
                <p className="description">{selectedPerson.bio || 'Пока нет описания.'}</p>
              </section>
              <section>
                <h3>События</h3>
                {lifeEvents(selectedPerson).map((e, i) => (
                  <div className="event-mini" key={i}>
                    <b>{e.title}</b>
                    <small>{[e.date, e.place].filter(Boolean).join(' · ')}</small>
                  </div>
                ))}
              </section>
            </aside>
          )}
        </main>
      ) : (
        <Directory
          key={snap.id + page}
          actions={{ center, detail, editPerson, add, photo, showTrees: () => show('trees') }}
        />
      )}
      {dialog === 'photo' && <PhotoViewer close={close} album={album} detail={detail} />}
      {dialog === 'trees' && <Trees {...dialogs} />}
      {(dialog === 'new' || dialog === 'name' || dialog === 'rename') && (
        <NameForm {...dialogs} mode={dialog} />
      )}
      {dialog === 'more' && <More {...dialogs} />}
      {dialog === 'share' && portable?.published && (
        <PublishedShare close={close} personId={position.profile || selectedPerson?.id} />
      )}
      {dialog === 'export' && portable?.published && <PublishedDownloads close={close} />}
      {dialog === 'share' && owner && (
        <Share
          close={close}
          personId={position.profile || selectedPerson?.id || focus}
          sendFile={(mode) => {
            setFileMode(mode)
            show('sharefile')
          }}
        />
      )}
      {(dialog === 'export' || dialog === 'sharefile') && !portable && (
        <ExportDialog
          close={close}
          opt={opt}
          count={branch.cards.length}
          share={dialog === 'sharefile' ? fileMode : undefined}
        />
      )}
      {dialog === 'import' && !portable && <ImportDialog close={close} switched={switched} />}
      {dialog === 'history' && owner && <Revisions close={close} />}
      {dialog === 'choose' && relatedPerson && edit && (
        <Choices close={close} base={relatedPerson} add={add} />
      )}
      {dialog === 'edit' && relatedPerson && edit && (
        <Editor
          initial={relatedPerson}
          close={close}
          done={close}
          startSection={section}
          remove={() => show('remove')}
        />
      )}
      {dialog === 'add' && edit && (
        <Editor
          base={relatedPerson}
          kind={relation}
          close={close}
          done={(p) => {
            close()
            if (!tree.people.length || !relatedPerson) {
              go({ page: 'tree', focus: p.id, profile: '', all: !!tree.people.length })
              setSelected('')
            } else if (page === 'tree') {
              if (!all && relatedPerson.id !== focus && !chart.cards.some((c) => c.id === p.id))
                go({ focus: relatedPerson.id, all: false, profile: '' })
              setSelected(p.id)
            } else detail(p.id)
          }}
        />
      )}
      {dialog === 'remove' && relatedPerson && edit && (
        <RemovePerson
          p={relatedPerson}
          close={close}
          after={() => {
            setSelected('')
            close()
          }}
        />
      )}
      {dialog === 'search' && (
        <Modal title="Найти человека" close={close}>
          <PersonPicker
            people={tree.people}
            choose={(id) => {
              if (page === 'tree') {
                if (!chart.cards.some((c) => c.id === id)) go({ focus: id, all: false })
                choose(id)
              } else detail(id)
            }}
            view={center}
            hint="Нажми на имя, чтобы открыть карточку, или на значок справа, чтобы показать ветвь."
          />
        </Modal>
      )}
      {dialog === 'options' && (
        <Modal title="Вид дерева" close={close}>
          <p className="option-count">
            {all ? 'На общем листе' : 'В ветви'} · {peopleCount(chart.cards.length)} ·{' '}
            {generationCount(chart.generations)}
          </p>
          {all ? (
            <p className="hint">
              На общем листе видны все поколения. Ограничения глубины действуют только для ветви.
            </p>
          ) : (
            <>
              <div className="section-title">
                <h3>Поколения</h3>
                <button
                  className="text-button"
                  onClick={() =>
                    applyOpt({
                      up: Math.max(6, complete.generations - 1),
                      down: Math.max(6, complete.generations - 1),
                      sides: 2,
                    })
                  }
                >
                  Показать все
                </button>
              </div>
              {(['up', 'down'] as const).map((dir) => (
                <label key={dir} className="slider">
                  {dir === 'up' ? 'Предки' : 'Потомки'}
                  <input
                    type="range"
                    min={0}
                    max={Math.max(6, complete.generations - 1)}
                    value={opt[dir]}
                    onChange={(e) => applyOpt({ [dir]: +e.target.value })}
                  />
                  <b>{opt[dir]}</b>
                </label>
              ))}
              <h3>Боковые ветви</h3>
              <div className="segmented radio">
                {(['Скрыть', 'Братья и сёстры', 'С семьями'] as const).map((text, index) => (
                  <button
                    key={index}
                    className={opt.sides === index ? 'active' : ''}
                    onClick={() => applyOpt({ sides: index as 0 | 1 | 2 })}
                  >
                    {text}
                  </button>
                ))}
              </div>
            </>
          )}
          <h3>Карточки</h3>
          {(
            [
              ['photos', 'Портреты'],
              ['labels', 'Степень родства'],
              ['years', 'Даты жизни'],
              ['fullNames', 'Полные имена и даты'],
              ['details', 'Место рождения и возраст'],
              ['add', 'Кнопки добавления'],
            ] as const
          ).map(
            ([field, label]) =>
              (field !== 'add' || edit) && (
                <label className="switch" key={field}>
                  {label}
                  <input
                    type="checkbox"
                    checked={opt[field]}
                    onChange={(e) => applyOpt({ [field]: e.target.checked })}
                  />
                </label>
              ),
          )}
          <div className="form-end">
            <button className="text-button" onClick={() => applyOpt(defaults)}>
              Сбросить
            </button>
            <button className="btn primary" onClick={close}>
              Готово
            </button>
          </div>
        </Modal>
      )}
      {dialog === 'help' && (
        <Modal title="Управление деревом" close={close}>
          {portable && (
            <p className="notice-box">
              {portable.published
                ? 'Здесь можно смотреть всё дерево. Чтобы добавить родственников, выбери «Скачать» и открой копию для редактирования.'
                : edit
                  ? 'Ты редактируешь отдельную копию. Сохрани файл, чтобы передать изменения семье.'
                  : 'Это копия для просмотра. Изменения в исходном дереве сюда не попадают.'}
            </p>
          )}
          <div className="guide">
            <p>
              <b>Двигай дерево</b>Потяни свободное место или портрет мышью или пальцем.
            </p>
            <p>
              <b>Меняй масштаб</b>Сведи или разведи два пальца, прокрути колёсико или дважды нажми на фон.
              Клавиши + и − тоже работают.
            </p>
            <p>
              <b>Выбери человека</b>Нажми на портрет, затем «Показать ветвь». Вернуться к исходному человеку
              можно через «К началу».
            </p>
            <p>
              <b>Посмотри всю семью</b>«Всё древо» открывает общий лист. Нажми 0, чтобы снова уместить его на
              экране.
            </p>
            <p>
              <b>Обозначения</b>Сердце соединяет супругов. От линии родителей вниз идут дети. Пунктир
              связывает братьев и сестёр без указанных родителей.
            </p>
          </div>
        </Modal>
      )}
    </div>
  )
}
