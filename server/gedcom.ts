import {
  blankPerson,
  emptyTree,
  graph,
  kinKey,
  type Kin,
  type Person,
  type Tree,
  uid,
} from '../src/data/model'
import { check, parseTree } from './schema'

type Tag = { type: string; value: string; ref?: string; items: Tag[] }
const children = (tag: Tag | undefined, type: string) => tag?.items.filter((t) => t.type === type) || []
const first = (tag: Tag | undefined, type: string) => children(tag, type)[0]
const value = (tag: Tag | undefined, type: string) => first(tag, type)?.value || ''
const months = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC']
function gedDate(date: string) {
  const m = /^(\d\d?)\.(\d\d?)\.(\d{4})$/.exec(date.trim())
  return m && months[Number(m[2]) - 1] ? Number(m[1]) + ' ' + months[Number(m[2]) - 1] + ' ' + m[3] : date
}
function localDate(date: string) {
  const m = /^(\d\d?)\s+([A-Z]{3})\s+(\d{4})$/i.exec(date.trim())
  if (!m) return date
  const month = months.indexOf(m[2].toUpperCase()) + 1
  return month ? [m[1].padStart(2, '0'), String(month).padStart(2, '0'), m[3]].join('.') : date
}
const events: Record<string, string> = {
  RESI: 'Место жительства',
  BURI: 'Захоронение',
  EDUC: 'Образование',
  OCCU: 'Профессия',
  EMIG: 'Эмиграция',
  IMMI: 'Переезд',
  BAPM: 'Крещение',
  CHR: 'Крещение',
  MARR: 'Бракосочетание',
  DIV: 'Развод',
  RETI: 'Выход на пенсию',
  GRAD: 'Выпуск',
  CENS: 'Перепись',
  EVEN: 'Событие',
  FACT: 'Факт',
}
function decode(buffer: Buffer) {
  if (buffer[0] === 255 && buffer[1] === 254) return new TextDecoder('utf-16le').decode(buffer)
  if (buffer[0] === 254 && buffer[1] === 255) return new TextDecoder('utf-16be').decode(buffer)
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer)
  } catch {
    return new TextDecoder('windows-1251').decode(buffer)
  }
}
function readTags(buffer: Buffer) {
  const root: Tag = { items: [], type: '', value: '' }
  const chain = [root]
  let n = 0
  for (const raw of decode(buffer).split(/\r\n?|\n/)) {
    const hit = /^\s*(\d{1,2})\s+(?:(@[^@\s]+@)\s+)?([A-Za-z0-9_]+)(?:\s(.*))?$/.exec(raw)
    if (!hit) continue
    check(++n <= 350000, 'В файле слишком много записей.', 413)
    const [, depth, ref, name, v] = hit
    const parent = chain[+depth]
    if (!parent) continue
    const type = name.toUpperCase(),
      str = (v || '').replaceAll('@@', '@')
    if (type === 'CONT' || type === 'CONC') {
      parent.value += (type === 'CONT' ? '\n' : '') + str
      continue
    }
    const tag = { type, ref, value: str, items: [] }
    parent.items.push(tag)
    chain.length = +depth + 1
    chain.push(tag)
  }
  return root
}
export function readGed(buffer: Buffer, title = 'Семейное древо') {
  const root = readTags(buffer)
  const head = first(root, 'HEAD')
  const ind = children(root, 'INDI')
  check(ind.length, 'В файле GEDCOM нет записей о людях. Выбери другой файл.', 400)
  check(ind.length <= 10000, 'В файле больше 10 000 человек.', 413)
  const indexed = new Map(root.items.map((t) => [t.ref, t]))
  const lookup = (t: Tag) => (t.value.startsWith('@') && indexed.has(t.value) ? indexed.get(t.value)! : t)
  const notes = (t: Tag) =>
    children(t, 'NOTE')
      .map((n) => lookup(n).value)
      .filter(Boolean)
      .join('\n\n')
  const tree = emptyTree((value(head, '_TREE') || title || 'Семейное древо').slice(0, 120))
  const ids = new Map<string, string>()
  const parentsByFamily = new Map<string, string[]>(),
    kidsByFamily = new Map<string, string[]>()
  function relate(map: Map<string, string[]>, key: string, id: string) {
    map.set(key, [...(map.get(key) || []), id])
  }
  for (const rec of ind) {
    check(
      rec.ref && !ids.has(rec.ref),
      'В GEDCOM повторяется номер человека или пропущен идентификатор.',
      400,
    )
    const p = blankPerson(
      value(rec, 'SEX') === 'F' ? 'female' : value(rec, 'SEX') === 'M' ? 'male' : 'unknown',
    )
    ids.set(rec.ref, p.id)
    const name = first(rec, 'NAME')
    const parts = (name?.value || '').split('/')
    const given = (value(name, '_FIRST') || value(name, 'GIVN') || parts[0] || '').trim()
    p.first = given
    p.middle = value(name, '_MIDDLE') || value(rec, '_PATR') || value(rec, '_MARNM_PATR')
    if (!p.middle && !value(name, '_FIRST')) {
      const m = /^(.+?)\s+(\S+(?:ович|евич|овна|евна|инична|ична))$/i.exec(given)
      if (m) {
        p.first = m[1]
        p.middle = m[2]
      }
    }
    const last = (value(name, 'SURN') || parts[1] || '').trim()
    const married = value(rec, '_MARNM') || value(name, '_MARNM')
    p.last = married || last
    p.maiden = value(name, '_MAIDEN') || (married && last !== married ? last : '')
    if (!p.first && !p.last && !p.middle) {
      if (value(rec, '_NAME_UNAVAILABLE') === 'Y') p.nameUnavailable = true
      else p.first = 'Без имени'
    }
    const birth = first(rec, 'BIRT'),
      death = first(rec, 'DEAT')
    p.born = localDate(value(birth, 'DATE'))
    p.birthplace = value(birth, 'PLAC')
    p.died = localDate(value(death, 'DATE'))
    p.deathplace = value(death, 'PLAC')
    p.deceased = !!death && death.value !== 'N'
    p.bio = notes(rec)
    p.tags = children(rec, '_TAG').map((t) => t.value)
    for (const ev of rec.items) {
      if (events[ev.type] || (['BIRT', 'DEAT'].includes(ev.type) && notes(ev))) {
        p.events.push({
          id: uid(),
          title: value(ev, 'TYPE') || events[ev.type] || (ev.type === 'BIRT' ? 'Рождение' : 'Смерть'),
          date: localDate(value(ev, 'DATE')),
          place: value(ev, 'PLAC'),
          note: [ev.value && ev.value !== 'Y' ? ev.value : '', notes(ev)].filter(Boolean).join('\n'),
        })
      }
    }
    for (const src of children(rec, 'SOUR')) {
      const ref = lookup(src)
      const url = value(ref, '_URL') || value(ref, 'WWW')
      p.sources.push({
        id: uid(),
        title: value(ref, 'TITL') || ref.value || 'Источник',
        url: /^https?:\/\/\S+$/i.test(url) ? url : '',
        note: [notes(ref), value(src, 'PAGE'), ref !== src ? notes(src) : ''].filter(Boolean).join('\n'),
      })
    }
    for (const obj of children(rec, 'OBJE')) {
      const source = lookup(obj),
        file = value(source, 'FILE')
      if (file)
        p.photos.push({
          id: file.replace(/\\/g, '/'),
          caption: value(source, 'TITL') || value(first(source, 'FILE'), 'TITL'),
        })
    }
    for (const f of children(rec, 'FAMC')) relate(kidsByFamily, f.value, p.id)
    for (const f of children(rec, 'FAMS')) relate(parentsByFamily, f.value, p.id)
    tree.people.push(p)
  }
  const linkSet = new Set<string>()
  function add(kind: Kin['kind'], a: string, b: string) {
    const link = { kind, a, b },
      key = kinKey(link)
    if (!linkSet.has(key)) {
      tree.links.push(link)
      linkSet.add(key)
    }
  }
  const people = new Map(tree.people.map((p) => [p.id, p]))
  for (const rec of children(root, 'FAM')) {
    const get = (keys: string[], m: Map<string, string[]>) => [
      ...new Set([
        ...keys.flatMap((k) =>
          children(rec, k).flatMap((t) => (ids.has(t.value) ? [ids.get(t.value)!] : [])),
        ),
        ...(m.get(rec.ref || '') || []),
      ]),
    ]
    const ps = get(['HUSB', 'WIFE', '_PARTNER'], parentsByFamily)
    const kids = get(['CHIL'], kidsByFamily)
    if (ps.length === 2 && value(rec, '_COPARENTS') !== 'Y') add('partner', ps[0], ps[1])
    for (const parent of ps) {
      for (const kid of kids) add('parent', parent, kid)
      for (const ev of rec.items.filter((t) => ['MARR', 'DIV'].includes(t.type))) {
        if (value(ev, 'DATE') || value(ev, 'PLAC') || notes(ev))
          people.get(parent)!.events.push({
            id: uid(),
            title: events[ev.type],
            date: localDate(value(ev, 'DATE')),
            place: value(ev, 'PLAC'),
            note: notes(ev),
          })
      }
    }
    if (!ps.length) for (let j = 1; j < kids.length; j++) add('sibling', kids[0], kids[j])
  }
  for (const rec of ind)
    for (const link of children(rec, '_SIBL')) {
      if (ids.has(link.value)) add('sibling', ids.get(rec.ref!)!, ids.get(link.value)!)
    }
  tree.home = ids.get(value(head, '_HOME')) || tree.people[0].id
  // File references are local ZIP entries only. Never fetch a path supplied in a GEDCOM.
  parseTree({ ...tree, people: tree.people.map((p) => ({ ...p, photos: [] })) })
  return tree
}

export function writeGed(tree: Tree, withPhotos = false) {
  const ids = new Map(tree.people.map((p, i) => [p.id, '@I' + (i + 1) + '@']))
  const g = graph(tree)
  const groups = new Map<string, { parents: Person[]; kids: Person[]; partner: boolean; ref: string }>()
  function pair(ps: Person[]) {
    const key = ps
      .map((p) => p.id)
      .sort()
      .join(':')
    if (!groups.has(key))
      groups.set(key, {
        parents: [...ps].sort(
          (a, b) =>
            Number(b.gender === 'male') - Number(a.gender === 'male') ||
            Number(a.gender === 'female') - Number(b.gender === 'female'),
        ),
        kids: [],
        partner: false,
        ref: '@F' + (groups.size + 1) + '@',
      })
    return groups.get(key)!
  }
  for (const l of tree.links)
    if (l.kind === 'partner') pair([g.get.get(l.a)!, g.get.get(l.b)!]).partner = true
  for (const p of tree.people) {
    const ps = g.parents(p.id)
    if (ps.length) pair(ps).kids.push(p)
  }
  const out = [
    '0 HEAD',
    '1 SOUR Rodnya',
    '1 GEDC',
    '2 VERS 5.5.1',
    '2 FORM LINEAGE-LINKED',
    '1 CHAR UTF-8',
    '1 SUBM @S0@',
  ]
  function field(level: number, key: string, text: string) {
    if (!text) return
    for (const [i, s] of text
      .replaceAll('@', '@@')
      .split(/\r\n?|\n/)
      .entries()) {
      const parts = Array.from(s)
      out.push((i ? level + 1 + ' CONT' : level + ' ' + key) + ' ' + parts.slice(0, 110).join(''))
      for (let j = 110; j < parts.length; j += 110)
        out.push(level + 1 + ' CONC ' + parts.slice(j, j + 110).join(''))
    }
  }
  field(1, '_TREE', tree.title)
  if (tree.home) out.push('1 _HOME ' + ids.get(tree.home))
  out.push('0 @S0@ SUBM', '1 NAME Родня')
  function event(tag: string, date: string, place: string, title = '', note = '') {
    out.push('1 ' + tag + (!date && !place && !title && !note ? ' Y' : ''))
    field(2, 'TYPE', title)
    field(2, 'DATE', gedDate(date))
    field(2, 'PLAC', place)
    field(2, 'NOTE', note)
  }
  const familyRefs = new Map(tree.people.map((p) => [p.id, [] as string[]]))
  for (const { parents, kids, ref } of groups.values()) {
    for (const p of parents) familyRefs.get(p.id)!.push('1 FAMS ' + ref)
    for (const p of kids) familyRefs.get(p.id)!.push('1 FAMC ' + ref)
  }
  for (const p of tree.people) {
    out.push('0 ' + ids.get(p.id) + ' INDI')
    const given = [p.first, p.middle].filter(Boolean).join(' ')
    field(1, 'NAME', given.replaceAll('/', '∕') + ' /' + p.last.replaceAll('/', '∕') + '/')
    field(2, 'GIVN', given)
    field(2, 'SURN', p.last)
    field(2, '_FIRST', p.first)
    field(2, '_MIDDLE', p.middle)
    field(2, '_MAIDEN', p.maiden)
    if (p.nameUnavailable) out.push('1 _NAME_UNAVAILABLE Y')
    out.push('1 SEX ' + (p.gender === 'male' ? 'M' : p.gender === 'female' ? 'F' : 'U'))
    if (p.born || p.birthplace) event('BIRT', p.born, p.birthplace)
    if (p.deceased) event('DEAT', p.died, p.deathplace)
    for (const ev of p.events) event('EVEN', ev.date, ev.place, ev.title, ev.note)
    field(1, 'NOTE', p.bio)
    for (const tag of p.tags) field(1, '_TAG', tag)
    for (const src of p.sources) {
      field(1, 'SOUR', src.title || 'Источник')
      field(2, '_URL', src.url)
      field(2, 'NOTE', src.note)
    }
    for (const file of withPhotos ? p.photos : []) {
      out.push('1 OBJE', '2 FILE photos/' + file.id + '.jpg', '3 FORM jpg')
      field(3, 'TITL', file.caption)
    }
    for (const id of g.parallel.get(p.id)!) if (id > p.id) out.push('1 _SIBL ' + ids.get(id))
    out.push(...familyRefs.get(p.id)!)
  }
  for (const { ref, parents, kids, partner } of groups.values()) {
    out.push('0 ' + ref + ' FAM')
    parents.forEach((p, i) =>
      out.push(
        '1 ' +
          (i === 1 || (parents.length === 1 && p.gender === 'female') ? 'WIFE' : 'HUSB') +
          ' ' +
          ids.get(p.id),
      ),
    )
    if (parents.length === 2 && !partner) out.push('1 _COPARENTS Y')
    for (const p of kids) out.push('1 CHIL ' + ids.get(p.id))
  }
  out.push('0 TRLR')
  return Buffer.from(out.join('\r\n') + '\r\n')
}
