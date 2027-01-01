import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Copy,
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  LayoutGrid,
  MapPin,
  Network,
  PenLine,
  Plus,
  Search,
  Share2,
  Star,
  UserRoundPlus,
  X,
  Unlink,
  Maximize2,
  Minimize2,
  Rows3,
} from 'lucide-react'
import { useFamily } from '../data/workspace'
import { message } from '../data/api'
import {
  lifeEvents,
  ageText,
  dates,
  fullName,
  graph,
  kinKey,
  normalize,
  peopleCount,
  personName,
  photoCount,
  photoUrl,
  relatives,
  searchPeople,
  plural,
  type Person,
  type Photo,
  type Kin,
  type Tree,
} from '../data/model'
import { Avatar, IconButton } from './common'
import { Confirm } from './Editor'

type Actions = {
  center: (id: string) => void
  detail: (id: string) => void
  add: (base?: string) => void
  editPerson: (id: string, section?: string) => void
  photo: (id: string, index?: number) => void
  showTrees: () => void
}
type AlbumItem = { p: Person; pic: Photo; index: number }

const clean = (s: string) => (/^неизвестно$/i.test(s) ? '' : s)
function Filter({
  value,
  set,
  placeholder,
}: {
  value: string
  set: (v: string) => void
  placeholder: string
}) {
  return (
    <label className="text-search">
      <Search />
      <input placeholder={placeholder} value={value} onChange={(e) => set(e.target.value)} />
      {value && (
        <IconButton label="Очистить поиск" onClick={() => set('')}>
          <X />
        </IconButton>
      )}
    </label>
  )
}
export function Gallery({ items, open }: { items: AlbumItem[]; open: Actions['photo'] }) {
  return (
    <div className="gallery">
      {items.map(({ p, pic, index }) => (
        <button type="button" className="gallery-item" key={p.id + pic.id} onClick={() => open(p.id, index)}>
          <span className="frame">
            <img
              src={photoUrl(pic.id, 'thumb')}
              loading="lazy"
              alt={pic.caption || fullName(p)}
              width={340}
              height={300}
            />
          </span>
          <b>{pic.caption || personName(p)}</b>
          <small>{pic.caption ? personName(p) : dates(p)}</small>
        </button>
      ))}
    </div>
  )
}
function PeopleList({ items, actions, grid = false }: { items: Person[]; actions: Actions; grid?: boolean }) {
  return (
    <div className={grid ? 'people-grid' : 'person-list'}>
      {items.map((p) => (
        <article key={p.id} className="people-card">
          <button type="button" className="person-summary" onClick={() => actions.detail(p.id)}>
            <Avatar p={p} size={grid ? 85 : 50} />
            <span>
              <b>{fullName(p)}</b>
              <small>{[dates(p, true), !grid ? p.birthplace : ''].filter(Boolean).join(' · ')}</small>
            </span>
          </button>
          {!grid && (
            <span className="label-group">
              {p.tags.slice(0, 2).map((t) => (
                <span className="tag" key={t}>
                  {t}
                </span>
              ))}
            </span>
          )}
          <button
            className="text-button"
            title={'Показать ветвь · ' + personName(p)}
            onClick={() => actions.center(p.id)}
          >
            <Network />
            <span>Ветвь</span>
          </button>
        </article>
      ))}
    </div>
  )
}
function locations(tree: Tree) {
  const map = new Map<string, { name: string; people: Set<Person> }>()
  for (const p of tree.people) {
    for (const place of [p.birthplace, p.deathplace, ...p.events.map((e) => e.place)]) {
      const name = place.trim()
      if (!name || !clean(name)) continue
      const key = normalize(name)
      const entry = map.get(key) || { name, people: new Set<Person>() }
      entry.people.add(p)
      map.set(key, entry)
    }
  }
  return [...map.values()].sort((a, b) => b.people.size - a.people.size || a.name.localeCompare(b.name, 'ru'))
}
export function Directory({ actions }: { actions: Actions }) {
  const { tree, position, edit } = useFamily()
  const { page, profile } = position
  const p = tree.people.find((p) => p.id === profile)
  const [query, setQuery] = useState('')
  const [tag, setTag] = useState('')
  const [mode, setMode] = useState<'list' | 'cards'>(() =>
    localStorage.getItem('rodnya.people.mode') === 'cards' ? 'cards' : 'list',
  )
  const [selectedPlace, setSelectedPlace] = useState('')
  const places = useMemo(() => locations(tree), [tree])
  const matches = places.filter((v) => normalize(v.name).includes(normalize(query)))
  const location = matches.find((v) => v.name === selectedPlace) || matches[0]
  const people = useMemo(
    () => searchPeople(tree.people, query).filter((p) => !tag || p.tags.includes(tag)),
    [tree, query, tag],
  )
  const tags = useMemo(
    () => Array.from(new Set(tree.people.flatMap((p) => p.tags))).sort((a, b) => a.localeCompare(b, 'ru')),
    [tree],
  )
  const photos = useMemo(
    () =>
      tree.people
        .flatMap((p) => p.photos.map((pic, index) => ({ p, pic, index })))
        .filter(({ p, pic }) =>
          normalize([fullName(p), pic.caption, p.birthplace, p.born].join(' ')).includes(normalize(query)),
        ),
    [tree, query],
  )
  const showPhotos = page === 'photos'
  const showPlaces = page === 'places'
  const count = showPhotos
    ? photoCount(photos.length)
    : showPlaces
      ? plural(matches.length, 'место', 'места', 'мест')
      : peopleCount(people.length)
  function change(v: 'list' | 'cards') {
    setMode(v)
    localStorage.setItem('rodnya.people.mode', v)
  }
  if (p) return <Profile key={p.id} p={p} actions={actions} />
  return (
    <main className="scroll-page" key={page}>
      <div className="page-inner">
        <div className="directory-heading">
          <div>
            <button className="text-button tree-location" onClick={actions.showTrees}>
              <Network />
              {tree.title}
            </button>
            <h1>{showPhotos ? 'Фотографии' : showPlaces ? 'Места' : 'Люди'}</h1>
          </div>
          {edit && !showPlaces && !showPhotos && (
            <button className="btn primary" onClick={() => actions.add()}>
              <UserRoundPlus />
              Добавить человека
            </button>
          )}
        </div>
        <div className="filters">
          <Filter
            value={query}
            set={setQuery}
            placeholder={
              showPhotos
                ? 'Имя, место или подпись'
                : showPlaces
                  ? 'Название места'
                  : 'Имя, фамилия, место или год'
            }
          />
          {!showPhotos && !showPlaces && !!tags.length && (
            <select
              aria-label="Метки"
              className="tags-filter"
              value={tag}
              onChange={(e) => setTag(e.target.value)}
            >
              <option value="">Все метки</option>
              {tags.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          )}
          <div className="result-count">{count}</div>
          {!showPhotos && !showPlaces && (
            <div className="display-options">
              <IconButton
                label="Список"
                onClick={() => change('list')}
                className={mode === 'list' ? 'on' : ''}
              >
                <Rows3 />
              </IconButton>
              <IconButton
                label="Плитка"
                className={mode === 'cards' ? 'on' : ''}
                onClick={() => change('cards')}
              >
                <LayoutGrid />
              </IconButton>
            </div>
          )}
        </div>
        {showPhotos ? (
          photos.length ? (
            <Gallery items={photos} open={actions.photo} />
          ) : (
            <div className="empty-note">
              {query
                ? 'По этому запросу фотографий нет.'
                : edit
                  ? 'Открой карточку человека и добавь фотографии. Они появятся здесь.'
                  : 'В этом дереве нет доступных фотографий.'}
            </div>
          )
        ) : showPlaces ? (
          location ? (
            <div className="place-browser">
              <div className="locations">
                {matches.map((item) => (
                  <button
                    className={'location' + (location === item ? ' active' : '')}
                    key={item.name}
                    onClick={() => setSelectedPlace(item.name)}
                  >
                    <MapPin />
                    <b>{item.name}</b>
                    <span>{item.people.size}</span>
                  </button>
                ))}
              </div>
              <div className="place-results">
                <h2>{location.name}</h2>
                <PeopleList items={Array.from(location.people)} actions={actions} />
              </div>
            </div>
          ) : (
            <div className="empty-note">
              {query ? 'Такого места не нашли.' : 'Здесь появятся места из карточек и событий семьи.'}
            </div>
          )
        ) : people.length ? (
          <PeopleList items={people} actions={actions} grid={mode === 'cards'} />
        ) : (
          <div className="empty-note">
            {query || tag
              ? 'Никого не нашли. Попробуй другое имя или сними фильтр.'
              : 'В этом дереве пока нет людей.'}
          </div>
        )}
      </div>
    </main>
  )
}
const sections = ['Родственники', 'Биография', 'События', 'Фото', 'Источники'] as const
function Profile({ p, actions }: { p: Person; actions: Actions }) {
  const { tree, edit, owner, save, go } = useFamily()
  const [tab, setTab] = useState<(typeof sections)[number]>('Родственники')
  const [unlink, setUnlink] = useState<{ p: Person; link: Kin }>()
  const [home, setHome] = useState(false)
  const [info, setInfo] = useState('')
  const g = useMemo(() => graph(tree), [tree])
  const family = relatives(g, p.id)
  const items = p.photos.map((pic, index) => ({ p, pic, index }))
  const events = lifeEvents(p)
  const description = [dates(p, true), ageText(p), p.birthplace].filter(Boolean).join(' · ')
  const editLabel =
    tab === 'Родственники'
      ? 'Добавить'
      : tab === 'Фото'
        ? 'Добавить фото'
        : tab === 'Биография'
          ? 'Изменить'
          : 'Изменить'
  return (
    <main className="scroll-page">
      <article className="profile-content page-inner">
        <div className="profile-nav">
          <button className="text-button" onClick={() => go({ page: 'people', profile: '' })}>
            <ArrowLeft />
            Все люди
          </button>
          <div className="row">
            {owner && (
              <IconButton
                label={tree.home === p.id ? 'Начало дерева' : 'Сделать началом дерева'}
                className={'float' + (tree.home === p.id ? ' home-person' : '')}
                onClick={() =>
                  tree.home === p.id ? setInfo('Древо уже открывается с этой карточки.') : setHome(true)
                }
              >
                <Star fill={tree.home === p.id ? 'currentColor' : 'none'} />
              </IconButton>
            )}
            {edit && (
              <button className="btn outline" onClick={() => actions.editPerson(p.id)}>
                <PenLine />
                Изменить
              </button>
            )}
          </div>
        </div>
        <div className="profile-hero">
          <button
            className="photo-open"
            aria-label="Открыть портрет"
            disabled={!items.length}
            onClick={() => actions.photo(p.id)}
          >
            <Avatar p={p} size={132} />
          </button>
          <h1>{fullName(p)}</h1>
          {(description || (p.deceased && p.deathplace)) && (
            <p>
              {description}
              {p.deceased && p.deathplace ? (
                <>
                  <br />
                  Место смерти · {p.deathplace}
                </>
              ) : null}
            </p>
          )}
          {!!p.tags.length && (
            <div className="row">
              {p.tags.map((t) => (
                <span className="tag" key={t}>
                  {t}
                </span>
              ))}
            </div>
          )}
          <button className="btn primary" onClick={() => actions.center(p.id)}>
            <Network />
            Показать ветвь
          </button>
          {info && <small>{info}</small>}
        </div>
        <div className="tabs profile-tabs">
          {sections.map((section) => (
            <button key={section} className={tab === section ? 'active' : ''} onClick={() => setTab(section)}>
              {section}
            </button>
          ))}
        </div>
        <section className="profile-area">
          <div className="section-title">
            <h2>{tab}</h2>
            {edit && (
              <button
                className="text-button"
                onClick={() =>
                  tab === 'Родственники'
                    ? actions.add(p.id)
                    : actions.editPerson(p.id, tab === 'Биография' ? 'Данные' : tab)
                }
              >
                {tab === 'Родственники' || tab === 'Фото' ? <Plus /> : <PenLine />}
                {editLabel}
              </button>
            )}
          </div>
          {tab === 'Родственники' &&
            (family.length ? (
              <div>
                {family.map((r) => {
                  const link: Kin = { kind: r.kind, a: r.a, b: r.b }
                  const explicit = tree.links.find((l) => kinKey(l) === kinKey(link))
                  return (
                    <div className="kin-row" key={kinKey(link)}>
                      <span className="kind-text">{r.label}</span>
                      <button type="button" className="person-summary" onClick={() => actions.detail(r.p.id)}>
                        <Avatar p={r.p} size={44} />
                        <span>
                          <b>{fullName(r.p)}</b>
                          <small>{[dates(r.p, true), r.p.birthplace].filter(Boolean).join(' · ')}</small>
                        </span>
                      </button>
                      <IconButton
                        label={'Древо от ' + personName(r.p)}
                        onClick={() => actions.center(r.p.id)}
                      >
                        <Network />
                      </IconButton>
                      {edit && explicit ? (
                        <IconButton
                          className="unlink"
                          label={'Убрать связь · ' + personName(r.p)}
                          onClick={() => setUnlink({ p: r.p, link: explicit })}
                        >
                          <Unlink />
                        </IconButton>
                      ) : edit ? (
                        <span />
                      ) : null}
                    </div>
                  )
                })}
              </div>
            ) : (
              <p className="muted">Родственники пока не указаны.</p>
            ))}
          {tab === 'Биография' && <p className="description">{p.bio || 'Биография пока не заполнена.'}</p>}
          {tab === 'События' &&
            (events.length ? (
              <ol className="timeline">
                {events.map((e) => (
                  <li key={e.id}>
                    <time>{clean(e.date) || 'Дата неизвестна'}</time>
                    <div>
                      <h3>{e.title}</h3>
                      {e.place && <small>{e.place}</small>}
                      {e.note && <p className="description">{e.note}</p>}
                    </div>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="muted">Событий пока нет.</p>
            ))}
          {tab === 'Фото' &&
            (items.length ? (
              <Gallery items={items} open={actions.photo} />
            ) : (
              <p className="muted">Фотографий пока нет.</p>
            ))}
          {tab === 'Источники' &&
            (p.sources.length ? (
              <div className="stack">
                {p.sources.map((s) => (
                  <div className="reference" key={s.id}>
                    {s.url ? (
                      <a href={s.url} target="_blank" rel="noreferrer">
                        {s.title || s.url} <ExternalLink size={15} />
                      </a>
                    ) : (
                      <b>{s.title}</b>
                    )}
                    <p className="description">{s.note}</p>
                  </div>
                ))}
              </div>
            ) : (
              <p className="muted">Источники пока не указаны.</p>
            ))}
        </section>
        {unlink && (
          <Confirm
            title="Убрать связь?"
            text={
              personName(p) +
              ' и ' +
              personName(unlink.p) +
              ' останутся в дереве. Изменится только выбранная связь.'
            }
            accept="Убрать связь"
            close={() => setUnlink(undefined)}
            action={async () => {
              await save(
                { ...tree, links: tree.links.filter((l) => kinKey(l) !== kinKey(unlink.link)) },
                'Убрана связь · ' + personName(p) + ' и ' + personName(unlink.p),
              )
              setUnlink(undefined)
            }}
          />
        )}
        {home && (
          <Confirm
            title="Изменить начало дерева?"
            text={'Теперь древо будет открываться от ' + fullName(p) + '. Это увидят все его участники.'}
            accept="Изменить"
            danger={false}
            close={() => setHome(false)}
            action={async () => {
              await save({ ...tree, home: p.id }, 'Изменено начало дерева · ' + fullName(p))
              setHome(false)
            }}
          />
        )}
      </article>
    </main>
  )
}
export function PhotoViewer({
  album,
  close,
  detail,
}: {
  album: { id: string; index: number }
  close: () => void
  detail: Actions['detail']
}) {
  const { tree, position } = useFamily()
  const items = tree.people
    .filter((p) => position.page === 'photos' || p.id === album.id)
    .flatMap((p) => p.photos.map((pic, index) => ({ p, pic, index })))
  const [at, setAt] = useState(() =>
    Math.max(
      0,
      items.findIndex((i) => i.p.id === album.id && i.index === album.index),
    ),
  )
  const [zoom, setZoom] = useState(false)
  const [error, setError] = useState('')
  const ref = useRef<HTMLDialogElement>(null)
  const touch = useRef<{ x: number; y: number } | undefined>(undefined)
  const item = items[at]
  const move = (d: number) => {
    setAt((at + items.length + d) % items.length)
    setZoom(false)
    setError('')
  }
  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    dialog.showModal()
    return () => dialog.close()
  }, [])
  useEffect(() => {
    if (!item) close()
  }, [close, item])
  if (!item) return null
  const p = item.p,
    pic = item.pic
  const name = personName(p) + ' ' + (item.index + 1) + '.jpg'
  async function copyPhoto() {
    try {
      const data = (async () => {
        const picData = await fetch(photoUrl(pic.id, 'screen'))
        if (!picData.ok) throw Error('Снимок недоступен.')
        const source = await createImageBitmap(await picData.blob())
        const canvas = document.createElement('canvas')
        canvas.width = source.width
        canvas.height = source.height
        const ctx = canvas.getContext('2d')
        if (!ctx) throw Error('Не удалось скопировать фотографию.')
        ctx.drawImage(source, 0, 0)
        source.close()
        return new Promise<Blob>((ok, fail) =>
          canvas.toBlob((blob) => (blob ? ok(blob) : fail(new Error())), 'image/png'),
        )
      })()
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': data })])
      setError('Снимок скопирован. Его можно вставить в сообщение.')
    } catch {
      setError('Браузер не смог скопировать снимок. Скачай его, чтобы переслать.')
    }
  }
  async function shareFile() {
    setError('')
    try {
      const data = await fetch(photoUrl(pic.id, 'original'))
      if (!data.ok) throw Error('Не удалось открыть снимок.')
      const file = new File([await data.blob()], name, { type: 'image/jpeg' })
      if (!navigator.canShare?.({ files: [file] })) throw Error('Скачай снимок, чтобы переслать его файлом.')
      await navigator.share({ files: [file], title: personName(p) })
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setError(message(e))
    }
  }
  return (
    <dialog
      className="lightbox"
      ref={ref}
      aria-label="Просмотр фото"
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onKeyDown={(e) => {
        if (e.key === 'ArrowRight') move(1)
        if (e.key === 'ArrowLeft') move(-1)
      }}
    >
      <div className="photo-top">
        <button onClick={() => detail(p.id)}>{personName(p)}</button>
        <div className="spacer" />
        {typeof navigator.share === 'function' ? (
          <IconButton label="Поделиться фото" onClick={shareFile}>
            <Share2 />
          </IconButton>
        ) : (
          typeof ClipboardItem !== 'undefined' &&
          navigator.clipboard && (
            <IconButton label="Скопировать фото" onClick={copyPhoto}>
              <Copy />
            </IconButton>
          )
        )}
        <a className="icon" title="Скачать фото" download={name} href={photoUrl(pic.id, 'original')}>
          <Download />
        </a>
        <IconButton label={zoom ? 'Вписать снимок' : 'Увеличить снимок'} onClick={() => setZoom(!zoom)}>
          {zoom ? <Minimize2 /> : <Maximize2 />}
        </IconButton>
        <IconButton label="Закрыть фото" onClick={close}>
          <X />
        </IconButton>
      </div>
      <div
        className={'photo-body' + (zoom ? ' zoom' : '')}
        onClick={(e) => {
          if (e.target === e.currentTarget) close()
        }}
        onTouchStart={(e) => {
          touch.current =
            e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : undefined
        }}
        onTouchEnd={(e) => {
          if (!touch.current || zoom || e.touches.length) return
          const dx = e.changedTouches[0].clientX - touch.current.x,
            dy = e.changedTouches[0].clientY - touch.current.y
          if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy)) move(dx < 0 ? 1 : -1)
        }}
      >
        <img
          key={pic.id}
          alt={pic.caption || fullName(p)}
          draggable={false}
          onClick={() => setZoom(!zoom)}
          src={photoUrl(pic.id, zoom ? 'original' : 'screen')}
        />
      </div>
      <div className="photo-bottom">
        {items.length > 1 && (
          <IconButton label="Предыдущее фото" onClick={() => move(-1)}>
            <ChevronLeft />
          </IconButton>
        )}
        <div>
          <p role="status">{error || pic.caption || fullName(p)}</p>
          {items.length > 1 && (
            <small>
              {at + 1} из {items.length}
            </small>
          )}
        </div>
        {items.length > 1 && (
          <IconButton label="Следующее фото" onClick={() => move(1)}>
            <ChevronRight />
          </IconButton>
        )}
      </div>
    </dialog>
  )
}
