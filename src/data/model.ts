import { portable } from './portable'
export type Gender = 'male' | 'female' | 'unknown'
export type Role = 'owner' | 'edit' | 'view'
export type Photo = { id: string; caption: string; x?: number; y?: number; zoom?: number }
export type Milestone = { id: string; title: string; date: string; place: string; note: string }
export type Source = { id: string; title: string; url: string; note: string }
export type Person = {
  id: string
  first: string
  nameUnavailable?: boolean
  last: string
  middle: string
  maiden: string
  gender: Gender
  born: string
  birthplace: string
  deceased: boolean
  died: string
  deathplace: string
  bio: string
  photos: Photo[]
  events: Milestone[]
  sources: Source[]
  tags: string[]
}
export type LinkKind = 'parent' | 'partner' | 'sibling'
export type Kin = { kind: LinkKind; a: string; b: string }
export type Tree = { title: string; home: string; people: Person[]; links: Kin[] }
export type Snapshot = { id: string; version: number; role: Role; withPhotos: boolean; tree: Tree }
export type TreeInfo = { id: string; title: string; role: Role; count: number }
export type Session = {
  trees: TreeInfo[]
  current: Snapshot
  name: string
  sharedBase: string
  local: boolean
}
export type Invite = {
  id: string
  role: 'view' | 'edit'
  withPhotos: boolean
  created: string
  label: string
  guests: number
}
export type Change = { version: number; date: string; author: string; text: string }
export type ViewOptions = {
  up: number
  down: number
  sides: 0 | 1 | 2
  photos: boolean
  years: boolean
  labels: boolean
  add: boolean
  fullNames: boolean
  details: boolean
}
export const defaults: ViewOptions = {
  up: 2,
  down: 1,
  sides: 2,
  photos: true,
  years: true,
  labels: true,
  add: true,
  fullNames: false,
  details: false,
}
export function uid() {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}
export function blankPerson(gender: Gender = 'unknown'): Person {
  return {
    id: uid(),
    first: '',
    last: '',
    middle: '',
    maiden: '',
    gender,
    born: '',
    birthplace: '',
    deceased: false,
    died: '',
    deathplace: '',
    bio: '',
    photos: [],
    events: [],
    sources: [],
    tags: [],
  }
}
export const emptyTree = (title = 'Моё древо'): Tree => ({ title, home: '', people: [], links: [] })
export const personName = (p: Person) =>
  [p.first, p.last].filter(Boolean).join(' ') || p.middle || (p.nameUnavailable ? 'Имя скрыто' : 'Без имени')
export const surname = (p: Person) =>
  [p.last, p.maiden && p.maiden !== p.last ? '(' + p.maiden + ')' : ''].filter(Boolean).join(' ')
export const fullName = (p: Person) =>
  [p.first, p.middle, surname(p)].filter(Boolean).join(' ') ||
  (p.nameUnavailable ? 'Имя скрыто' : 'Без имени')
export const initials = (p: Person) => ((p.first[0] || '') + (p.last[0] || '')).toUpperCase() || '·'
export const year = (d: string) => d.match(/\d{4}/)?.[0] || d
export function dates(p: Person, long = false) {
  const clean = (value: string) => (/^неизвестно$/i.test(value) ? '' : long ? value : year(value))
  const first = clean(p.born),
    last = clean(p.died)
  if (p.deceased) {
    if (first && last) return first + ' — ' + last
    if (last) return 'ум. ' + last
    if (first) return first + ' — ?'
    return ''
  }
  return first ? 'род. ' + first : ''
}
export function compareDate(a: string, b: string) {
  const num = (date: string) => {
    const bits = date.match(/(?:(\d{1,2})\.)?(?:(\d{1,2})\.)?(\d{4})/)
    return bits ? Number(bits[3]) * 10000 + Number(bits[2] || 0) * 100 + Number(bits[1] || 0) : 1e9
  }
  return num(a) - num(b)
}
export const olderFirst = (a: Person, b: Person) =>
  compareDate(a.born, b.born) || personName(a).localeCompare(personName(b), 'ru')
export function plural(n: number, one: string, two: string, many: string) {
  return (
    n +
    ' ' +
    (n % 100 >= 11 && n % 100 <= 14 ? many : n % 10 === 1 ? one : n % 10 >= 2 && n % 10 <= 4 ? two : many)
  )
}
export const peopleCount = (n: number) => plural(n, 'человек', 'человека', 'человек')
export const generationCount = (n: number) => plural(n, 'поколение', 'поколения', 'поколений')
export const photoCount = (n: number) => plural(n, 'фотография', 'фотографии', 'фотографий')
export const normalize = (text: string) => text.toLocaleLowerCase('ru').replace(/ё/g, 'е').trim()
export function searchPeople(people: Person[], q: string) {
  const parts = normalize(q).split(/\s+/).filter(Boolean)
  const score = (p: Person) => {
    const main = normalize(fullName(p))
    const all = [
      main,
      p.birthplace,
      p.deathplace,
      p.bio,
      p.born,
      p.died,
      ...p.tags,
      ...p.events.flatMap((e) => [e.title, e.place, e.note]),
    ]
      .join(' ')
      .toLowerCase()
      .replace(/ё/g, 'е')
    return parts.every((part) => main.includes(part)) ? 0 : parts.every((part) => all.includes(part)) ? 1 : 2
  }
  return people
    .map((p) => ({ p, n: score(p) }))
    .filter(({ n }) => n < 2)
    .sort((a, b) => a.n - b.n || (a.p.last + ' ' + a.p.first).localeCompare(b.p.last + ' ' + b.p.first, 'ru'))
    .map(({ p }) => p)
}
export const photoUrl = (id: string, size: 'thumb' | 'screen' | 'original' = 'thumb') =>
  portable
    ? ((size === 'thumb' ? portable.thumbnails?.[id] : undefined) ?? portable.photos[id])
    : '/api/photo/' + encodeURIComponent(id) + '/' + size
export const relationOptions = [
  ['father', 'Отец', 'отца', 'male'],
  ['mother', 'Мать', 'мать', 'female'],
  ['partner', 'Супруг или супруга', 'супруга или супругу', 'unknown'],
  ['son', 'Сын', 'сына', 'male'],
  ['daughter', 'Дочь', 'дочь', 'female'],
  ['brother', 'Брат', 'брата', 'male'],
  ['sister', 'Сестра', 'сестру', 'female'],
] as const
export type Relation = (typeof relationOptions)[number][0]
export function relationInfo(kind: Relation) {
  return relationOptions.find((x) => x[0] === kind)!
}
export function kinKey(r: Kin) {
  return r.kind + ':' + (r.kind === 'parent' || r.a < r.b ? r.a + ':' + r.b : r.b + ':' + r.a)
}
export function graph(tree: Tree) {
  const get = new Map(tree.people.map((p) => [p.id, p]))
  const index = () => new Map(tree.people.map((p) => [p.id, new Set<string>()]))
  const up = index(),
    down = index(),
    partners = index(),
    parallel = index()
  for (const { kind, a, b } of tree.links) {
    if (!get.has(a) || !get.has(b) || a === b) continue
    if (kind === 'parent') {
      up.get(b)!.add(a)
      down.get(a)!.add(b)
    } else {
      const map = kind === 'partner' ? partners : parallel
      map.get(a)!.add(b)
      map.get(b)!.add(a)
    }
  }
  const people = (ids: Iterable<string>) =>
    Array.from(ids, (id) => get.get(id)!)
      .filter(Boolean)
      .sort(olderFirst)
  const ids = (m: Map<string, Set<string>>, id: string) => Array.from(m.get(id) || [])
  const parents = (id: string) =>
    people(ids(up, id)).sort((a, b) => Number(b.gender === 'male') - Number(a.gender === 'male'))
  const children = (id: string) => people(ids(down, id))
  const spouses = (id: string) => people(ids(partners, id))
  const siblings = (id: string) =>
    people(
      new Set(
        [...ids(parallel, id), ...ids(up, id).flatMap((pid) => ids(down, pid))].filter((k) => k !== id),
      ),
    )
  const peers = (id: string) =>
    people(
      new Set([...ids(partners, id), ...ids(down, id).flatMap((c) => ids(up, c))].filter((k) => k !== id)),
    )
  return { get, up, down, partners, parallel, parents, children, spouses, siblings, peers }
}
export type Graph = ReturnType<typeof graph>
export function relatives(g: Graph, id: string) {
  return [
    ...g
      .parents(id)
      .map((p) => ({
        p,
        label: p.gender === 'female' ? 'Мать' : p.gender === 'male' ? 'Отец' : 'Родитель',
        kind: 'parent' as const,
        a: p.id,
        b: id,
      })),
    ...g
      .spouses(id)
      .map((p) => ({
        p,
        label: p.gender === 'female' ? 'Жена' : p.gender === 'male' ? 'Муж' : 'Супруг(а)',
        kind: 'partner' as const,
        a: id,
        b: p.id,
      })),
    ...g
      .children(id)
      .map((p) => ({
        p,
        label: p.gender === 'female' ? 'Дочь' : p.gender === 'male' ? 'Сын' : 'Ребёнок',
        kind: 'parent' as const,
        a: id,
        b: p.id,
      })),
    ...g
      .siblings(id)
      .map((p) => ({
        p,
        label: p.gender === 'female' ? 'Сестра' : p.gender === 'male' ? 'Брат' : 'Брат или сестра',
        kind: 'sibling' as const,
        a: id,
        b: p.id,
      })),
  ]
}
export function withoutPerson(tree: Tree, id: string): Tree {
  const people = tree.people.filter((p) => p.id !== id)
  const adjacent = relatives(graph(tree), id)[0]?.p.id
  return {
    ...tree,
    people,
    links: tree.links.filter((l) => l.a !== id && l.b !== id),
    home: tree.home === id ? adjacent || people[0]?.id || '' : tree.home,
  }
}
export function attach(tree: Tree, base: string, p: Person, kind?: Relation, coParent?: string): Tree {
  const prior = tree.people.some((v) => v.id === p.id)
  const people = prior ? tree.people.map((old) => (old.id === p.id ? p : old)) : [...tree.people, p]
  const links = [...tree.links],
    seen = new Set(links.map(kinKey))
  function add(type: LinkKind, a: string, b: string) {
    const link = { kind: type, a, b },
      key = kinKey(link)
    if (!seen.has(key)) {
      links.push(link)
      seen.add(key)
    }
  }
  if (kind && base) {
    if (base === p.id) throw Error('Выбери другого человека.')
    const { parents } = graph(tree)
    if (kind === 'father' || kind === 'mother') add('parent', p.id, base)
    if (kind === 'partner') add('partner', base, p.id)
    if (kind === 'son' || kind === 'daughter') {
      add('parent', base, p.id)
      if (coParent) add('parent', coParent, p.id)
    }
    if (kind === 'brother' || kind === 'sister') {
      const common = parents(base)
      if (!parents(p.id).length && common.length) common.forEach((k) => add('parent', k.id, p.id))
      else if (!common.some((k) => parents(p.id).some((s) => s.id === k.id))) add('sibling', base, p.id)
    }
    if (links.length === tree.links.length) throw Error('Эта связь уже есть в дереве.')
  }
  const next = { ...tree, people, links, home: tree.home || p.id }
  validateGraph(next)
  return next
}
export function validateGraph(tree: Tree) {
  const ids = new Set(tree.people.map((p) => p.id))
  if (ids.size !== tree.people.length) throw Error('В дереве есть повторяющиеся записи.')
  if (tree.people.length ? !ids.has(tree.home) : !!tree.home) throw Error('Проверь, от кого строится дерево.')
  const found = new Set<string>()
  for (const l of tree.links) {
    if (!ids.has(l.a) || !ids.has(l.b) || l.a === l.b) throw Error('Проверь родственные связи.')
    if (found.has(kinKey(l))) throw Error('Такая связь уже есть.')
    found.add(kinKey(l))
  }
  const g = graph(tree)
  const counts = new Map([...ids].map((id) => [id, g.up.get(id)!.size]))
  if ([...counts.values()].some((n) => n > 2))
    throw Error('У человека уже указаны оба родителя. Сначала убери лишнюю связь.')
  const queue = [...ids].filter((id) => !counts.get(id))
  for (const id of queue)
    for (const child of g.down.get(id)!) {
      const rest = counts.get(child)! - 1
      counts.set(child, rest)
      if (!rest) queue.push(child)
    }
  if (queue.length !== ids.size) throw Error('Связь замкнёт круг. Человек не может быть своим предком.')
  for (const l of tree.links)
    if (l.kind !== 'parent') {
      for (const [a, b] of [
        [l.a, l.b],
        [l.b, l.a],
      ]) {
        const seen = new Set([a])
        for (const id of seen)
          for (const child of g.down.get(id)!) {
            if (child === b) throw Error('Этот человек уже связан прямой линией родства.')
            seen.add(child)
          }
      }
    }
}

/** Ages need both month and day. Do not assign an age from a partial year. */
export function ageText(p: Person, today = new Date()) {
  function parts(s: string) {
    const m = /^(\d\d?)\.(\d\d?)\.(\d{4})$/.exec(s.trim())
    if (!m) return
    const [day, month, year] = m.slice(1).map(Number)
    const d = new Date(Date.UTC(year, month - 1, day))
    if (d.getUTCFullYear() !== year || d.getUTCMonth() + 1 !== month || d.getUTCDate() !== day) return
    return { day, month, year }
  }
  const born = parts(p.born)
  const end = p.deceased
    ? parts(p.died)
    : { day: today.getDate(), month: today.getMonth() + 1, year: today.getFullYear() }
  if (!born || !end) return ''
  const age = end.year - born.year - Number(end.month * 100 + end.day < born.month * 100 + born.day)
  if (age < 1 || age > 125) return ''
  return plural(age, 'год', 'года', 'лет')
}
export function lifeEvents(p: Person) {
  const events = [...p.events]
  function insert(id: string, title: string, date: string, place: string) {
    if (!events.some((e) => e.title === title && e.date === date && e.place === place))
      events.push({ id, title, date, place, note: '' })
  }
  if (p.born || p.birthplace) insert('birth', 'Рождение', p.born, p.birthplace)
  if (p.deceased) insert('death', 'Смерть', p.died, p.deathplace)
  return events.sort((a, b) =>
    a.id === 'birth'
      ? -1
      : b.id === 'birth'
        ? 1
        : a.id === 'death'
          ? 1
          : b.id === 'death'
            ? -1
            : compareDate(a.date, b.date),
  )
}
