import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import {
  attach,
  blankPerson,
  emptyTree,
  graph,
  withoutPerson,
  validateGraph,
  defaults,
  searchPeople,
  dates,
  type Person,
  type Tree,
  type Kin,
} from '../src/data/model'
import { buildChart, strokeLayers } from '../src/tree/layout'
import { visibleFamily } from '../src/tree/visible'
const typed = (id: string, fields: Partial<Person> = {}): Person => ({
  ...blankPerson(),
  id,
  first: id,
  ...fields,
})
const family = (links: Kin[], extra: string[] = []): Tree => {
  const people = Array.from(new Set([...links.flatMap((l) => [l.a, l.b]), ...extra])).map((id) => typed(id))
  return { title: 'Тест', home: people[0]?.id || '', people, links }
}
const child = (a: string, b: string): Kin => ({ a, b, kind: 'parent' })
const pair = (a: string, b: string): Kin => ({ a, b, kind: 'partner' })
test('Расчёт родства проверяет повторы, циклы и двух родителей', () => {
  let t = attach(emptyTree(), '', typed('A'))
  t = attach(t, 'A', typed('B'), 'father')
  t = attach(t, 'A', typed('C'), 'mother')
  t = attach(t, 'A', typed('D'), 'sister')
  t = attach(t, 'A', typed('E'), 'partner')
  t = attach(t, 'A', typed('F'), 'son', 'E')
  assert.equal(graph(t).siblings('D')[0].id, 'A')
  assert.deepEqual(
    graph(t)
      .parents('F')
      .map((p) => p.id),
    ['A', 'E'],
  )
  assert.throws(() => attach(t, 'A', typed('G'), 'father'), /оба родителя/)
  assert.throws(() => attach(t, 'B', typed('F'), 'father'), /предком/)
  assert.throws(() => attach(t, 'A', typed('B'), 'partner'), /прямой линией/)
  assert.throws(() => attach(t, 'A', typed('E'), 'partner'), /уже есть/)
  const deleted = withoutPerson(t, 'A')
  validateGraph(deleted)
  assert.equal(deleted.people.length, 5)
  assert.notEqual(deleted.home, 'A')
  assert.equal(graph(deleted).parents('F')[0].id, 'E')
})
test('Семья в нескольких браках, разные ветви и несвязанные люди', () => {
  const tree = family(
    [
      pair('A', 'B'),
      pair('A', 'C'),
      child('A', 'D'),
      child('B', 'D'),
      child('A', 'E'),
      child('C', 'E'),
      child('D', 'F'),
      child('E', 'G'),
      child('G', 'H'),
      child('H', 'I'),
      pair('K', 'L'),
    ],
    ['J', 'M'],
  )
  const branch = visibleFamily(tree, 'D', false, { ...defaults, sides: 0 })
  assert.deepEqual([...branch.ids].sort(), ['A', 'B', 'D', 'F'])
  const withSides = visibleFamily(tree, 'D', false, defaults)
  assert(withSides.ids.has('G') && !withSides.ids.has('I'))
  for (const p of tree.people)
    for (const compact of [false, true])
      for (const all of [false, true]) {
        const chart = buildChart(tree, p.id, all, defaults, compact)
        assert.equal(new Set(chart.cards.map((c) => c.id)).size, chart.cards.length)
        if (all) assert.equal(chart.cards.length, tree.people.length)
        assert(chart.cards.some((c) => c.id === p.id))
        const { x, y, w, h } = chart.bounds
        for (const c of chart.cards) {
          assert(
            c.x - chart.width / 2 >= x &&
              c.y >= y &&
              c.x + chart.width / 2 <= x + w &&
              c.y + chart.height <= y + h,
          )
          for (const d of chart.cards)
            if (c !== d && c.rank === d.rank) assert(Math.abs(c.x - d.x) >= chart.width)
        }
        for (const l of chart.lines)
          for (const point of l.points) assert(Number.isFinite(point.x) && Number.isFinite(point.y))
      }
})
test('Общий лист не прячет далёких предков или отдельные записи', () => {
  const tree = family(
    Array.from({ length: 120 }, (_, i) => child('a' + (i + 1), 'a' + i)),
    Array.from({ length: 82 }, (_, i) => 'n' + i),
  )
  tree.home = 'a0'
  const chart = buildChart(tree, tree.home, true, { ...defaults, up: 0, down: 0, sides: 0 })
  assert.equal(chart.generations, 121)
  assert.equal(chart.components, 83)
  assert.equal(chart.cards.length, 203)
  assert.equal(chart.lines.length, 120)
  const none = buildChart(emptyTree(), '', true, defaults)
  assert.equal(none.cards.length, 0)
})
test('Поиск допускает е вместо ё, отчество, прежнюю фамилию и места', () => {
  const p = typed('A', {
    first: 'Ё',
    middle: 'Б',
    maiden: 'В',
    birthplace: 'Г',
    tags: ['Д'],
    born: '01.02.1904',
    died: 'Неизвестно',
    deceased: true,
  })
  for (const text of ['Е в', 'Д', 'Б г', '1904']) assert.equal(searchPeople([p], text).length, 1)
  assert.equal(dates(p), '1904 — ?')
})

test('Возраст учитывает день рождения и неизвестные даты, события не дублируются', async () => {
  const { ageText, lifeEvents } = await import('../src/data/model')
  const p = typed('A', { born: '07.03.1980' })
  assert.equal(ageText(p, new Date(2022, 2, 6)), '41 год')
  assert.equal(ageText(p, new Date(2022, 2, 7)), '42 года')
  assert.equal(ageText({ ...p, deceased: true }), '')
  assert.equal(ageText({ ...p, born: '1980' }), '')
  const record = { id: 'a', title: 'Рождение', note: '1', date: p.born, place: '' }
  assert.equal(lifeEvents({ ...p, events: [record] }).length, 1)
  assert.equal(lifeEvents({ ...p, events: [{ ...record, title: 'Рождение ребёнка' }] }).length, 2)
})
test('Порядок супругов и боковых ветвей не создаёт лишних пересечений', () => {
  const tree = family([
    child('aa', 'a'),
    child('ab', 'a'),
    child('ba', 'b'),
    child('bb', 'b'),
    child('a', 'c'),
    child('b', 'c'),
    child('a', 'd'),
    child('b', 'd'),
    child('e', 'f'),
    child('g', 'f'),
    child('e', 'h'),
    child('g', 'h'),
    child('d', 'i'),
    child('f', 'i'),
    child('h', 'j'),
    child('k', 'j'),
    child('c', 'l'),
    child('m', 'l'),
    child('aa', 'n'),
    child('ab', 'n'),
    child('n', 'o'),
    child('n', 'p'),
    child('p', 'q'),
    child('p', 'r'),
  ])
  tree.home = 'i'
  const chart = buildChart(tree, tree.home, true, defaults)
  const paths = chart.lines.filter((line) => line.type === 'branch')
  for (const a of paths)
    for (const b of paths) {
      const lowerA = a.points.at(-1)!,
        lowerB = b.points.at(-1)!
      if (lowerA.y === lowerB.y) assert((a.points[0].x - b.points[0].x) * (lowerA.x - lowerB.x) >= 0)
    }
  assert.equal(chart.cards.length, tree.people.length)
})
test('На пересечениях семьи не сливаются, супруги не перекрывают разводку к детям', () => {
  const tree = family(
    ['X', 'Y', 'Z'].flatMap((a, i) => {
      const b = a + 'B'
      const next = ['Y', 'Z', 'X'][i]
      return [
        pair(a, b),
        child(a, a + '1'),
        child(b, a + '1'),
        child(a, a + '2'),
        child(b, a + '2'),
        pair(a + '1', next + '2'),
      ]
    }),
  )
  const chart = buildChart(tree, tree.home, true, defaults)
  const layers = strokeLayers(chart.lines)
  assert.equal(new Set(layers.map((l) => l.key)).size, layers.length)
  assert(layers.some((l) => l.gap))
  const families = chart.lines.filter((l) => l.family)
  for (const a of families) {
    const mask = layers.find((l) => l.gap && l.points === a.points)
    assert(mask)
    assert(layers.indexOf(mask) < layers.indexOf(a))
    for (const b of families) {
      if (a.family === b.family) {
        assert(layers.indexOf(mask) < layers.indexOf(b))
        assert.equal(a.points[1].y, b.points[1].y)
        continue
      }
      const range = (l: typeof a) => [l.points[1].x, l.points[2].x].sort((a, b) => a - b)
      const [x0, x1] = range(a),
        [y0, y1] = range(b)
      if (x1 >= y0 && y1 >= x0) assert(Math.abs(a.points[1].y - b.points[1].y) >= 15)
    }
  }
})
