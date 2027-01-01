import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { portable, draftStorage, saveLocalFile, localCopy } from './portable'
import { api, ApiError, boot, message } from './api'
import { emptyTree, uid, validateGraph, type Tree, type Snapshot, type Session, type TreeInfo } from './model'

export type Page = 'tree' | 'people' | 'places' | 'photos'
type Position = { page: Page; focus: string; all: boolean; profile: string }
function currentPosition(tree: Tree): Position {
  const path = location.pathname.split('/')[1] as Page
  const page = ['tree', 'people', 'places', 'photos'].includes(path) ? path : 'tree'
  const params = new URLSearchParams(location.search)
  const bookmark = new URLSearchParams(location.hash.slice(1))
  const focus = bookmark.get('person') || params.get('person')
  return {
    page,
    focus: tree.people.find((p) => p.id === focus)?.id || tree.home,
    all: (bookmark.get('view') || params.get('view')) === 'all',
    profile: params.get('profile') || '',
  }
}
function address(pos: Position, id: string) {
  const search = new URLSearchParams({ tree: id })
  if (pos.focus) search.set('person', pos.focus)
  if (pos.all) search.set('view', 'all')
  if (pos.profile) search.set('profile', pos.profile)
  return '/' + pos.page + '?' + search
}
export type Notice = (s: string) => void
export type Save = (next: Tree, label: string, expected?: number) => Promise<void>
type Context = {
  data: Session
  snap: Snapshot
  tree: Tree
  position: Position
  edit: boolean
  owner: boolean
  go: (v: Partial<Position>, replace?: boolean) => void
  save: Save
  requestTree: (id: string) => Promise<void>
  makeTree: (tree: Tree) => Promise<void>
  importTree: (file: File, title: string) => Promise<void>
  reload: (doc: Snapshot) => void
  busy: boolean
  notify: Notice
  saveFile?: () => void
  setName: (s: string) => Promise<void>
}
const Provider = createContext<Context | null>(null)
export function useFamily() {
  return useContext(Provider)!
}
let startRequest: Promise<Session> | undefined
export function Workspace({ children }: { children: ReactNode }) {
  return portable ? (
    <PortableWorkspace>{children}</PortableWorkspace>
  ) : (
    <OnlineWorkspace>{children}</OnlineWorkspace>
  )
}
function PortableWorkspace({ children }: { children: ReactNode }) {
  const copy = portable!,
    edit = !!copy.editable
  const [tree, setTree] = useState(copy.tree)
  const [ready, setReady] = useState(!edit)
  const [dirty, setDirty] = useState(false)
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const timer = useRef(0)
  const notify = useCallback((text: string) => {
    setNotice(text)
    clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setNotice(''), 4600)
  }, [])
  const decode = useCallback(
    (doc: Tree = copy.tree): Position => {
      const params = new URLSearchParams(location.hash.slice(1))
      const page = params.get('page') as Page
      const focus = params.get('focus') || copy.focus
      return {
        page: ['tree', 'people', 'photos', 'places'].includes(page) ? page : 'tree',
        focus: doc.people.find((p) => p.id === focus)?.id || doc.home,
        all: params.has('view') ? params.get('view') === 'all' : copy.all,
        profile: params.get('profile') || '',
      }
    },
    [copy],
  )
  const [position, setPosition] = useState(() => decode())
  useEffect(() => {
    if (!edit) return
    let cancelled = false
    draftStorage()
      .then((cached) => {
        if (cancelled || !cached || cached.id !== copy.id) return
        copy.photos = cached.photos
        setTree(cached.tree)
        setPosition(decode(cached.tree))
        notify('Открыты правки из этого браузера')
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setReady(true)
      })
    return () => {
      cancelled = true
    }
  }, [copy, edit, decode, notify])
  useEffect(() => {
    function back() {
      setPosition(decode(tree))
    }
    window.addEventListener('hashchange', back)
    window.addEventListener('popstate', back)
    return () => {
      window.removeEventListener('hashchange', back)
      window.removeEventListener('popstate', back)
    }
  }, [tree, decode])
  useEffect(() => {
    if (!dirty) return
    function confirm(e: BeforeUnloadEvent) {
      e.preventDefault()
      e.returnValue = true
    }
    window.addEventListener('beforeunload', confirm)
    return () => window.removeEventListener('beforeunload', confirm)
  }, [dirty])
  const go = useCallback(
    (part: Partial<Position>, replace = false) => {
      const next = { ...position, ...part }
      const hash = new URLSearchParams({
        page: next.page,
        focus: next.focus,
        view: next.all ? 'all' : 'branch',
        profile: next.profile,
      })
      try {
        history[replace ? 'replaceState' : 'pushState'](null, '', '#' + hash)
      } catch {
        location.hash = hash.toString()
      }
      setPosition(next)
    },
    [position],
  )
  const role = edit ? 'edit' : 'view'
  const snap: Snapshot = { id: 'copy', role, tree, withPhotos: true, version: 1 }
  const data: Session = {
    current: snap,
    local: false,
    sharedBase: '',
    trees: [{ id: 'copy', role, title: tree.title, count: tree.people.length }],
    name: '',
  }
  const readonly = async () => {
    throw Error('Это отдельная копия дерева.')
  }
  const save: Save = async (next) => {
    if (!edit) return readonly()
    if (busy) throw Error('Дождись сохранения изменений.')
    validateGraph(next)
    setBusy(true)
    const home = next.people.some((p) => p.id === position.focus) ? position.focus : next.home
    const profile = next.people.some((p) => p.id === position.profile) ? position.profile : ''
    setTree(next)
    if (position.focus !== home || position.profile !== profile) go({ focus: home, profile }, true)
    try {
      await draftStorage(localCopy(next, home, position.all))
      notify('Правки в этом браузере. Чтобы их переслать, сохрани файл.')
    } catch {
      setDirty(true)
      notify('Браузер не хранит правки. Скачай файл перед закрытием.')
    } finally {
      setBusy(false)
    }
  }
  function saveFile() {
    try {
      saveLocalFile(tree, position.focus, position.all, uid())
      setDirty(false)
      notify('В новом файле все твои правки')
    } catch (e) {
      notify(message(e))
    }
  }
  if (!ready)
    return (
      <main className="splash">
        <p>Открываем файл…</p>
      </main>
    )
  return (
    <Provider.Provider
      value={{
        data,
        position,
        tree,
        snap,
        edit,
        owner: false,
        busy,
        go,
        save,
        saveFile,
        requestTree: readonly,
        makeTree: readonly,
        importTree: readonly,
        reload: () => {},
        notify,
        setName: readonly,
      }}
    >
      {children}
      {notice && (
        <div className="toast" role="status">
          {notice}
        </div>
      )}
    </Provider.Provider>
  )
}

function OnlineWorkspace({ children }: { children: ReactNode }) {
  const [data, setData] = useState<Session>()
  const [position, setPosition] = useState<Position>()
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [offline, setOffline] = useState(false)
  const last = useRef<Session | undefined>(undefined),
    lock = useRef(false),
    notifyId = useRef(0)
  const notify = useCallback((text: string) => {
    setNotice(text)
    clearTimeout(notifyId.current)
    notifyId.current = window.setTimeout(() => setNotice(''), 4200)
  }, [])
  const apply = useCallback((s: Session, pos?: Position) => {
    last.current = s
    setData(s)
    setError('')
    setOffline(false)
    if (pos) {
      setPosition(pos)
      history.replaceState(null, '', address(pos, s.current.id))
      sessionStorage.setItem('rodnya.tree', s.current.id)
      if (s.current.role === 'owner') localStorage.setItem('rodnya.tree', s.current.id)
    }
  }, [])
  useEffect(() => {
    startRequest ??= boot()
    startRequest
      .then((s) => apply(s, currentPosition(s.current.tree)))
      .catch((e) => {
        startRequest = undefined
        setError(message(e))
      })
    function back() {
      if (new URLSearchParams(location.hash.slice(1)).has('invite')) {
        location.reload()
        return
      }
      const s = last.current
      if (!s) return
      const id = new URLSearchParams(location.search).get('tree')
      if (id && id !== s.current.id) {
        location.reload()
        return
      }
      setPosition(currentPosition(s.current.tree))
    }
    window.addEventListener('popstate', back)
    return () => window.removeEventListener('popstate', back)
  }, [apply])
  const go = useCallback(
    (v: Partial<Position>, replace = false) => {
      if (!position || !last.current) return
      const next = { ...position, ...v }
      const url = address(next, last.current.current.id)
      if (location.pathname + location.search !== url)
        history[replace ? 'replaceState' : 'pushState'](null, '', url)
      setPosition(next)
    },
    [position],
  )
  const reload = useCallback(
    (snap: Snapshot) => {
      const session = last.current!
      if (snap.id !== session.current.id || snap.version < session.current.version) return
      const next = {
        ...session,
        current: snap,
        trees: session.trees.map((i) =>
          i.id === snap.id
            ? { ...i, title: snap.tree.title, count: snap.tree.people.length, role: snap.role }
            : i,
        ),
      }
      const pos = currentPosition(snap.tree)
      const exists = !pos.profile || snap.tree.people.some((p) => p.id === pos.profile)
      if (!exists) pos.profile = ''
      apply(next, location.pathname + location.search === address(pos, snap.id) ? undefined : pos)
    },
    [apply],
  )
  const active = data?.current.id
  useEffect(() => {
    if (!active) return
    let cancelled = false,
      pending = false
    async function checkUpdates() {
      if (cancelled || document.hidden || pending || lock.current || !last.current) return
      const snap = last.current.current
      pending = true
      try {
        const update = await api<Snapshot | undefined>(
          `/trees/${active}?after=${snap.version}&scope=${snap.role}${Number(snap.withPhotos)}`,
        )
        if (cancelled || lock.current) return
        setOffline(false)
        if (
          update &&
          (update.version > last.current.current.version ||
            update.role !== snap.role ||
            update.withPhotos !== snap.withPhotos)
        ) {
          reload(update)
          notify(update.role !== snap.role ? 'Права доступа изменились' : 'Древо обновлено')
        }
      } catch (e) {
        if (!cancelled) {
          if (e instanceof ApiError && [401, 403, 410].includes(e.status)) setError(message(e))
          else setOffline(true)
        }
      } finally {
        pending = false
      }
    }
    const timer = setInterval(checkUpdates, 4000)
    window.addEventListener('focus', checkUpdates)
    document.addEventListener('visibilitychange', checkUpdates)
    return () => {
      cancelled = true
      clearInterval(timer)
      window.removeEventListener('focus', checkUpdates)
      document.removeEventListener('visibilitychange', checkUpdates)
    }
  }, [active, reload, notify])
  async function saving(f: () => Promise<void>) {
    if (lock.current) throw Error('Дождись сохранения изменений.')
    lock.current = true
    setBusy(true)
    try {
      await f()
    } finally {
      setBusy(false)
      lock.current = false
    }
  }
  async function save(next: Tree, label: string, expected?: number) {
    await saving(async () => {
      const snapshot = last.current!.current
      if (snapshot.role === 'view') throw Error('По этой ссылке можно только смотреть.')
      try {
        const doc = await api<Snapshot>('/trees/' + snapshot.id, 'PUT', {
          tree: next,
          version: expected ?? snapshot.version,
          label,
        })
        reload(doc)
        notify('Изменения сохранены')
      } catch (e) {
        if (e instanceof ApiError && e.status === 409) {
          const fresh = await api<Snapshot>('/trees/' + snapshot.id)
          reload(fresh)
        }
        throw e
      }
    })
  }
  async function requestTree(id: string) {
    await saving(async () => {
      const current = await api<Snapshot>('/trees/' + id)
      apply(
        { ...last.current!, current },
        { page: 'tree', focus: current.tree.home, all: false, profile: '' },
      )
    })
  }
  async function makeTree(tree: Tree = emptyTree()) {
    await saving(async () => {
      const added = await api<{ current: Snapshot; trees: TreeInfo[] }>('/trees', 'POST', { tree })
      apply(
        { ...last.current!, ...added },
        { page: 'tree', focus: added.current.tree.home, all: false, profile: '' },
      )
    })
  }
  async function importTree(file: File, title: string) {
    await saving(async () => {
      const { current, trees, missing } = await api<{
        current: Snapshot
        trees: TreeInfo[]
        missing: number
      }>('/import?title=' + encodeURIComponent(title), 'POST', file)
      apply(
        { ...last.current!, current, trees },
        { page: 'tree', focus: current.tree.home, all: true, profile: '' },
      )
      notify(missing ? 'Дерево загружено. Снимков вне файла — ' + missing : 'Дерево импортировано')
    })
  }
  async function setName(name: string) {
    const changed = await api<{ name: string }>('/name', 'PATCH', { name })
    apply({ ...last.current!, ...changed })
  }
  if (error)
    return (
      <main className="splash">
        <img alt="" src="/mark.svg" />
        <h1>Не удалось открыть древо</h1>
        <p>{error}</p>
        <a className="btn primary" href="/">
          Открыть мои деревья
        </a>
      </main>
    )
  if (!data || !position)
    return (
      <main className="splash">
        <img alt="" src="/mark.svg" />
        <p>Открываем древо…</p>
      </main>
    )
  const snap = data.current
  return (
    <Provider.Provider
      value={{
        data,
        position,
        tree: snap.tree,
        snap,
        edit: snap.role !== 'view',
        owner: snap.role === 'owner',
        busy,
        go,
        save,
        requestTree,
        makeTree,
        importTree,
        reload,
        notify,
        setName,
      }}
    >
      {children}
      {(notice || offline) && (
        <div className={'toast' + (offline ? ' offline' : '')} role="status">
          {offline ? 'Нет связи. Изменения пока не сохранятся.' : notice}
        </div>
      )}
    </Provider.Provider>
  )
}
