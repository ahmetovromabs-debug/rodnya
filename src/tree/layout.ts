import { graph, olderFirst, type Tree, type ViewOptions, type Person } from '../data/model'
import { visibleFamily } from './visible'

export type XY = { x: number; y: number }
export type Card = XY & { id: string; rank: number; label: string; person: Person }
export type Connector = {
  type: 'pair' | 'branch' | 'sibling'
  key: string
  points: XY[]
  members: string[]
  heart?: XY
  family?: string
  gap?: boolean
}
export type Chart = {
  cards: Card[]
  lines: Connector[]
  bounds: { x: number; y: number; w: number; h: number }
  width: number
  height: number
  portrait: number
  generations: number
  components: number
  full: boolean
  compact: boolean
}
type Couple = { a: string; b: string; marriage: boolean }
type Block = {
  index: number
  members: string[]
  offset: Map<string, number>
  rank: number
  part: number
  x: number
  half: number
  arcs: Arc[]
}
type Arc = { src: Block; dst: Block; dx: number; child: string; delta: number; at: number }
const mean = (a: number[]) => a.reduce((s, n) => s + n, 0) / Math.max(1, a.length)
const between = (a: number[]) => (a.length ? (Math.min(...a) + Math.max(...a)) / 2 : 0)
const order = (a: string, b: string) => (a < b ? a + ':' + b : b + ':' + a)

/** Connect partners and co-parents into one horizontal group before assigning generations. */
function blocksFor(tree: Tree, ids: Set<string>, full: boolean, compact: boolean) {
  const g = graph(tree)
  const partners = new Map<string, Set<string>>([...ids].map((id) => [id, new Set()]))
  const pairs = new Map<string, Couple>()
  function connect(a: string, b: string, marriage: boolean) {
    if (!ids.has(a) || !ids.has(b) || a === b) return
    partners.get(a)!.add(b)
    partners.get(b)!.add(a)
    const key = order(a, b)
    if (!pairs.has(key) || marriage) pairs.set(key, { a, b, marriage })
  }
  for (const l of tree.links) if (l.kind === 'partner') connect(l.a, l.b, true)
  for (const id of ids) {
    const parents = g.parents(id).filter((p) => ids.has(p.id))
    if (parents.length === 2) connect(parents[0].id, parents[1].id, false)
  }
  const units: Block[] = []
  const owner = new Map<string, Block>()
  const person = (id: string) => g.get.get(id)!
  const degree = (id: string) => partners.get(id)!.size
  for (const first of ids) {
    if (owner.has(first)) continue
    const group = new Set([first])
    for (const id of group) for (const peer of partners.get(id)!) group.add(peer)
    const left = [...group].sort(
      (a, b) =>
        degree(a) - degree(b) ||
        Number(person(b).gender === 'male') - Number(person(a).gender === 'male') ||
        olderFirst(person(a), person(b)),
    )
    const members = [left.shift()!]
    while (left.length) {
      const index = left.findIndex((id) => partners.get(members.at(-1)!)!.has(id))
      members.push(left.splice(Math.max(0, index), 1)[0])
    }
    const a = members[0],
      b = members[1]
    const bothAscend = members.length === 2 && [a, b].every((id) => g.parents(id).some((p) => ids.has(p.id)))
    const span = full ? 144 : compact ? (bothAscend ? 154 : 112) : bothAscend ? 320 : 220
    const offset = new Map(members.map((id, i) => [id, (i - (members.length - 1) / 2) * span]))
    const block: Block = {
      members,
      offset,
      index: units.length,
      rank: 0,
      x: 0,
      part: -1,
      half: ((members.length - 1) * span + (full ? 132 : compact ? 104 : 202)) / 2,
      arcs: [],
    }
    units.push(block)
    for (const id of members) owner.set(id, block)
  }
  function edge(upper: Block, lower: Block, dx: number, child: string, delta: number) {
    if (upper === lower) return
    const at = lower.offset.get(child)!
    upper.arcs.push({ src: upper, dst: lower, dx, child, delta, at })
    lower.arcs.push({ src: lower, dst: upper, dx: at, child, delta: -delta, at: dx })
  }
  for (const id of ids) {
    const ps = g.parents(id).filter((p) => ids.has(p.id))
    if (!ps.length) continue
    const par = owner.get(ps[0].id)!
    edge(par, owner.get(id)!, mean(ps.map((p) => par.offset.get(p.id)!)), id, 1)
  }
  for (const l of tree.links)
    if (l.kind === 'sibling' && ids.has(l.a) && ids.has(l.b)) {
      const left = owner.get(l.a)!,
        right = owner.get(l.b)!
      edge(left, right, left.offset.get(l.a)!, l.b, 0)
    }
  return { units, owner, pairs, g }
}

function ranks(units: Block[], seed: Block) {
  const parts: Block[][] = []
  for (const first of [seed, ...units]) {
    if (first.part !== -1) continue
    first.rank = 0
    first.part = parts.length
    const queue = [first]
    let conflict = false
    for (const b of queue)
      for (const arc of b.arcs) {
        const other = arc.dst
        if (other.part !== -1) {
          if (other.rank !== b.rank + arc.delta) conflict = true
          continue
        }
        other.part = first.part
        other.rank = b.rank + arc.delta
        queue.push(other)
      }
    // A union between different generations can make one child two or more rows lower.
    if (conflict) {
      const incoming = new Map(queue.map((b) => [b, b.arcs.filter((a) => a.delta < 0).length]))
      const ready = queue.filter((b) => !incoming.get(b))
      const next = new Map(queue.map((b) => [b, 0]))
      for (const b of ready)
        for (const a of b.arcs)
          if (a.delta > 0) {
            next.set(a.dst, Math.max(next.get(a.dst)!, next.get(b)! + 1))
            incoming.set(a.dst, incoming.get(a.dst)! - 1)
            if (!incoming.get(a.dst)) ready.push(a.dst)
          }
      if (ready.length === queue.length) for (const b of queue) b.rank = next.get(b)! - next.get(first)!
    }
    parts.push(queue)
  }
  return parts
}

/** Project tentative centres onto the available space in a row using isotonic regression. */
function settle(row: Block[], target: (b: Block) => number, gap: (a: Block, b: Block) => number) {
  const pad: number[] = [0]
  const groups: { i: number; n: number; value: number }[] = []
  row.forEach((b, i) => {
    if (i > 0) pad[i] = pad[i - 1] + row[i - 1].half + b.half + gap(row[i - 1], b)
    groups.push({ i, n: 1, value: target(b) - pad[i] })
    while (groups.length > 1 && groups.at(-2)!.value > groups.at(-1)!.value) {
      const right = groups.pop()!,
        left = groups.at(-1)!
      left.value = (left.value * left.n + right.value * right.n) / (left.n + right.n)
      left.n += right.n
    }
  })
  for (const seg of groups) for (let i = seg.i; i < seg.i + seg.n; i++) row[i].x = seg.value + pad[i]
}

/**
 * Adjacent generations have no crossings if every pair of distinct junctions
 * occurs in the same order at both ends. One decision can therefore determine
 * several ancestors' and descendants' positions. A horizontal group can be
 * mirrored as a unit without separating partners.
 */
function planarOrder(rows: Block[][], positions: Map<Block, number>) {
  type Choice = { left: Block; right: Block; adjacent: [Choice, boolean][]; swapped?: boolean }
  const choices = new Map<string, Choice>()
  const blocks = rows.flat()
  if (blocks.length > 240) return
  const side = (a: Block, b: Block, portA: number, portB: number) => {
    const reverse = a === b ? portA > portB : positions.get(a)! > positions.get(b)!
    const [left, right] = reverse ? [b, a] : [a, b]
    const key = left.index + '/' + right.index
    if (!choices.has(key)) choices.set(key, { left, right, adjacent: [] })
    return { entry: choices.get(key)!, reverse }
  }
  for (const row of rows) {
    const arcs = row.flatMap((b) => b.arcs.filter((x) => x.delta > 0))
    if (arcs.length > 120) return
    for (let i = 0; i < arcs.length; i++)
      for (let j = i + 1; j < arcs.length; j++) {
        const a = arcs[i],
          b = arcs[j]
        if (
          (a.src === b.src && a.dx === b.dx) ||
          (a.dst === b.dst && a.at === b.at) ||
          a.dst.rank !== b.dst.rank
        )
          continue
        const up = side(a.src, b.src, a.dx, b.dx),
          down = side(a.dst, b.dst, a.at, b.at)
        const opposite = up.reverse !== down.reverse
        up.entry.adjacent.push([down.entry, opposite])
        down.entry.adjacent.push([up.entry, opposite])
      }
  }
  const sets: Choice[][] = []
  for (const first of choices.values()) {
    if (first.swapped !== undefined) continue
    first.swapped = false
    const queue = [first]
    let inversions = 0
    for (const choice of queue) {
      if (choice.swapped) inversions++
      for (const [next, reverse] of choice.adjacent) {
        const swap = choice.swapped !== reverse
        if (next.swapped !== undefined && next.swapped !== swap) return
        if (next.swapped === undefined) {
          next.swapped = swap
          queue.push(next)
        }
      }
    }
    if (inversions * 2 > queue.length) for (const item of queue) item.swapped = !item.swapped
    sets.push(queue)
  }
  if (sets.length > 1400) return
  sets.sort((a, b) => b.length - a.length)
  const precedes = new Map(blocks.map((b) => [b, new Set<Block>()]))
  const flipped = new Set<Block>()
  function possible(start: Block, end: Block) {
    const visited = new Set([end])
    for (const b of visited) {
      if (b === start) return false
      for (const dest of precedes.get(b)!) visited.add(dest)
    }
    return true
  }
  let remaining = 40000
  function apply(index: number): boolean {
    if (index >= sets.length) return true
    for (const invert of [false, true]) {
      const chosen: [Block, Block][] = []
      for (const item of sets[index]) {
        if (--remaining < 0) return false
        const reverse = item.swapped !== invert
        const [left, right] = reverse ? [item.right, item.left] : [item.left, item.right]
        if (left === right) {
          if (reverse) flipped.add(left)
        } else {
          if (!possible(left, right)) break
          precedes.get(left)!.add(right)
        }
        chosen.push([left, right])
      }
      if (chosen.length === sets[index].length && apply(index + 1)) return true
      for (const [a, b] of chosen)
        if (a === b) flipped.delete(a)
        else precedes.get(a)!.delete(b)
    }
    return false
  }
  if (!apply(0)) return
  const ordered = rows.map((row) => {
    const incoming = new Map(row.map((b) => [b, 0]))
    for (const b of row) for (const to of precedes.get(b)!) incoming.set(to, incoming.get(to)! + 1)
    const result: Block[] = []
    for (let n = 0; n < row.length; n++) {
      const ready = row.find((b) => incoming.get(b) === 0)!
      result.push(ready)
      incoming.delete(ready)
      for (const next of precedes.get(ready)!) incoming.set(next, incoming.get(next)! - 1)
    }
    return result
  })
  return { ordered, flipped }
}

/** A single partner block can have children on both sides. Count crossings at
 * the actual parent junctions, then move whole families without splitting them. */
function untangle(rows: Block[][]) {
  const blocks = rows.flat()
  if (blocks.length > 650) return
  const byRow = new Map(blocks.map((b) => [b, 0]))
  const flipped = new Set<Block>()
  const orient = (b: Block) => (flipped.has(b) ? -1 : 1)
  const cmp = (a: Arc, b: Arc) =>
    a.dst === b.dst ? Math.sign(a.at - b.at) * orient(a.dst) : byRow.get(a.dst)! - byRow.get(b.dst)!
  function reindex() {
    for (const row of rows) row.forEach((b, i) => byRow.set(b, i))
  }
  function losses(a: Block, b: Block, priority = 0) {
    let before = 0,
      after = 0
    for (const x of a.arcs) {
      if (!x.delta) continue
      for (const y of b.arcs) {
        if (y.delta !== x.delta || x.dst.rank !== y.dst.rank) continue
        const n = cmp(x, y)
        const major = (arc: Arc) => (arc.dst.arcs.some((edge) => edge.delta === arc.delta) ? 8 : 1)
        const weight = priority === 2 ? major(x) * major(y) : x.delta === priority ? 32 : 1
        if (a === b) {
          if (x.dx <= y.dx) continue
          if (n * orient(a) < 0) before += weight
          else if (n * orient(a) > 0) after += weight
        } else if (n > 0) before += weight
        else if (n < 0) after += weight
      }
    }
    return before - after
  }
  function total() {
    let count = 0
    for (const row of rows) {
      const arcs = row.flatMap((b) => b.arcs.filter((a) => a.delta > 0))
      for (let i = 0; i < arcs.length; i++)
        for (let j = i + 1; j < arcs.length; j++) {
          const a = arcs[i],
            b = arcs[j]
          if (a.dst.rank !== b.dst.rank) continue
          const here = a.src === b.src ? Math.sign(a.dx - b.dx) * orient(a.src) : -1
          if (here * cmp(a, b) < 0) count++
        }
    }
    return count
  }
  function flip(b: Block) {
    if (flipped.has(b)) flipped.delete(b)
    else flipped.add(b)
  }
  function relax(lock: Block | null, priority = 0) {
    for (let i = 0; i < Math.min(blocks.length + 1, 36); i++) {
      let improved = false
      for (const row of i % 2 ? [...rows].reverse() : rows) {
        for (let j = 1; j < row.length; j++) {
          const a = row[j - 1],
            b = row[j]
          if (losses(a, b, priority) > 0) {
            row[j - 1] = b
            row[j] = a
            byRow.set(a, j)
            byRow.set(b, j - 1)
            improved = true
          }
        }
        for (const b of row)
          if (b !== lock && b.members.length > 1 && losses(b, b, priority) > 0) {
            flip(b)
            improved = true
          }
      }
      if (!improved) break
    }
  }
  reindex()
  if (!total()) return
  const candidates = blocks.filter((b) => b.members.length > 2).slice(0, 6)
  const initial = rows.map((row) => [...row])
  const planar = planarOrder(rows, byRow)
  let minimum = Infinity
  let chosen = planar?.ordered ?? initial,
    preferred = planar?.flipped ?? new Set<Block>()
  choose: for (const priority of planar ? [] : [0, 2, 1, -1])
    for (const candidate of [null, ...candidates]) {
      rows.forEach((row, i) => row.splice(0, row.length, ...initial[i]))
      flipped.clear()
      if (candidate) flip(candidate)
      reindex()
      if (priority) relax(candidate, priority)
      relax(candidate)
      const score = total()
      if (score < minimum) {
        minimum = score
        chosen = rows.map((row) => [...row])
        preferred = new Set(flipped)
        if (!minimum) break choose
      }
    }
  rows.forEach((row, i) => row.splice(0, row.length, ...chosen[i]))
  for (const b of preferred) {
    b.members.reverse()
    for (const [id, dx] of b.offset) b.offset.set(id, -dx)
  }
  for (const b of blocks)
    for (const arc of b.arcs) {
      if (preferred.has(arc.src)) arc.dx *= -1
      if (preferred.has(arc.dst)) arc.at *= -1
    }
}

function arrange(part: Block[], full: boolean, compact: boolean, person: (id: string) => Person) {
  const layers = new Map<number, Block[]>()
  for (const item of part) {
    if (!layers.has(item.rank)) layers.set(item.rank, [])
    layers.get(item.rank)!.push(item)
  }
  const rows = [...layers.entries()].sort((a, b) => a[0] - b[0]).map(([, row]) => row)
  const gap = (left: Block, right: Block) => {
    const common = left.arcs.some(
      (a) => a.delta < 0 && right.arcs.some((r) => r.delta < 0 && r.dst === a.dst && r.at === a.at),
    )
    if (full) return common ? 16 : 40
    if (compact) return common ? 9 : 23
    if (left.members.length > 1 && right.members.length > 1) return common ? 132 : 150
    return common ? 22 : 96
  }
  const visited = new Set<Block>([part[0]])
  for (const b of part) {
    for (const dir of [-1, 0, 1]) {
      const edges = b.arcs
        .filter((a) => a.delta === dir)
        .sort((a, c) => a.dx - c.dx || olderFirst(person(a.child), person(c.child)))
      edges.forEach(({ dst, dx, at }, i) => {
        if (visited.has(dst)) return
        visited.add(dst)
        dst.x = b.x + dx - at + (i - (edges.length - 1) / 2) * (full ? 255 : 420)
      })
    }
  }
  for (const row of rows) {
    row.sort((a, b) => a.x - b.x)
    settle(row, (b) => b.x, gap)
  }
  const score = (b: Block, dir: number) => {
    const neighbours = b.arcs.filter((a) => a.delta === dir)
    if (!neighbours.length) return b.x
    return between(neighbours.map((a) => a.dst.x + a.at - a.dx))
  }
  const sweeps = Math.min(14, Math.max(4, rows.length * 2))
  for (let turn = 0; turn < sweeps; turn++) {
    const dir = turn % 2 === 0 ? -1 : 1
    for (const row of dir < 0 ? rows : [...rows].reverse()) {
      const values = new Map(row.map((b) => [b, score(b, dir)]))
      const target = (b: Block) => values.get(b)!
      row.sort((a, b) => target(a) - target(b) || a.x - b.x)
      settle(row, target, gap)
    }
  }
  untangle(rows)
  // With the row order fixed, centre the two halves of each family over its children.
  for (let turn = 0; turn < 16; turn++) {
    for (const row of turn % 2 === 0 ? rows : [...rows].reverse()) {
      settle(
        row,
        (b) => {
          const above = b.arcs.some((a) => a.delta < 0),
            below = b.arcs.some((a) => a.delta > 0)
          if (!below) return above ? score(b, -1) : b.x
          if (!above) return score(b, 1)
          return (score(b, -1) + score(b, 1)) / 2
        },
        gap,
      )
    }
  }
}

type Family = { parents: Card[]; children: Card[]; key: string }
const laneSpace = 19

/** Place unrelated families on separate tracks only where their horizontal spans
 * overlap. Keep the junction above any track its children would otherwise cross. */
function assignTracks(cards: Card[], families: Family[]) {
  const routed = families.map(({ parents, children, key }) => {
    const x = mean(parents.map((p) => p.x))
    const ends = children.map((c) => c.x)
    const lo = Math.min(x, ...ends)
    const hi = Math.max(x, ...ends)
    return { key, rank: parents[0].rank, x, ends, lo, hi, lane: 0, priority: 0, separate: false }
  })
  type Track = (typeof routed)[number]
  const rows = new Map<number, Track[]>()
  for (const t of routed) {
    if (!rows.has(t.rank)) rows.set(t.rank, [])
    rows.get(t.rank)!.push(t)
  }
  const spans = (a: Track, x: number) => Number(a.lo < x && x < a.hi)
  const before = (a: Track, b: Track) => spans(a, b.x) + a.ends.reduce((sum, x) => sum + spans(b, x), 0)
  const heights = new Map<number, number>()
  for (const [rank, row] of rows) {
    row.sort((a, b) => a.lo - b.lo)
    if (row.length <= 220) {
      for (let i = 0; i < row.length; i++) {
        const a = row[i]
        for (let j = i + 1; j < row.length && row[j].lo <= a.hi + 10; j++) {
          const b = row[j]
          const delta = before(a, b) - before(b, a)
          a.priority += delta
          b.priority -= delta
        }
      }
      row.sort((a, b) => a.priority - b.priority)
    }
    const used: Track[][] = []
    for (const a of row) {
      for (let lane = 0; lane < used.length; lane++) {
        for (const b of used[lane]) {
          if (a.lo > b.hi + 10 || a.hi + 10 < b.lo) continue
          a.separate = b.separate = true
          a.lane = lane + 1
        }
      }
      ;(used[a.lane] ??= []).push(a)
    }
    heights.set(rank, (used.length - 1) * laneSpace)
  }
  const shift = new Map<number, number>()
  let extra = 0
  for (const rank of [...new Set(cards.map((c) => c.rank))].sort((a, b) => a - b)) {
    shift.set(rank, extra)
    extra += heights.get(rank) ?? 0
  }
  for (const card of cards) card.y += shift.get(card.rank)!
  return new Map(routed.map((t) => [t.key, t]))
}

/** Draw a narrow gap under each crossing. Siblings share the same background
 * layer so their junctions are always continuous, including during animation. */
export function strokeLayers(lines: Connector[]) {
  const groups = new Map<string, Connector[]>()
  for (const line of lines) {
    const key = line.family ? '>' + line.family : line.key
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key)!.push(line)
  }
  return [...groups.values()].flatMap((group) =>
    group[0].family ? [...group.map((l) => ({ ...l, key: l.key + '#gap', gap: true })), ...group] : group,
  )
}

export function buildChart(
  tree: Tree,
  focus: string,
  full: boolean,
  options: ViewOptions,
  compact = false,
): Chart {
  const { ids, labels } = visibleFamily(tree, focus, full, options)
  const width = full ? 132 : compact ? 104 : 202
  const portrait = full ? 88 : compact ? 86 : 100
  const height =
    (full ? 165 : compact ? 174 : 160) + (options.fullNames ? 49 : 0) + (options.details ? 42 : 0)
  const step = height + (full ? 60 : compact ? 41 : 54)
  if (!ids.size)
    return {
      cards: [],
      lines: [],
      width,
      height,
      portrait,
      bounds: { x: -120, y: -60, w: 240, h: 120 },
      generations: 0,
      components: 0,
      full,
      compact,
    }
  const { units, owner, pairs, g } = blocksFor(tree, ids, full, compact)
  const parts = ranks(units, owner.get(full ? tree.home : focus) || units[0])
  let start = 0
  const rows = Math.max(...units.map((u) => u.rank)) - Math.min(...units.map((u) => u.rank)) + 1
  const singletons: Block[] = []
  for (const [index, part] of parts.entries()) {
    if (index > 0 && part.length === 1 && part[0].members.length === 1) {
      singletons.push(part[0])
      continue
    }
    arrange(part, full, compact, (id) => g.get.get(id)!)
    const left = Math.min(...part.map((b) => b.x - b.half))
    for (const b of part) b.x += start - left
    start = Math.max(...part.map((b) => b.x + b.half)) + width * 0.85
  }
  const baseRank = Math.min(...units.filter((u) => u.part === 0).map((u) => u.rank))
  const columns = Math.max(1, Math.ceil(Math.sqrt(singletons.length * 1.6)))
  singletons.forEach((b, i) => {
    b.x = start + b.half + (i % columns) * (width + 26)
    b.rank = baseRank + Math.floor(i / columns)
  })
  const cards = [...ids].map((id) => {
    const unit = owner.get(id)!
    return {
      id,
      person: g.get.get(id)!,
      x: Math.round(unit.x + unit.offset.get(id)!),
      y: unit.rank * step,
      rank: unit.rank,
      label: labels.get(id) || '',
    }
  })
  const at = new Map(cards.map((c) => [c.id, c]))
  const families = new Map<string, Family>()
  for (const child of cards) {
    const parents = g
      .parents(child.id)
      .map((p) => at.get(p.id)!)
      .filter(Boolean)
    if (!parents.length) continue
    const key = parents.length === 2 ? order(parents[0].id, parents[1].id) : parents[0].id
    if (!families.has(key)) families.set(key, { key, parents, children: [] })
    families.get(key)!.children.push(child)
  }
  const tracks = assignTracks(cards, [...families.values()])
  const lines: Connector[] = []
  const dock = new Map<string, XY>()
  for (const [key, couple] of pairs) {
    const a = at.get(couple.a)!,
      b = at.get(couple.b)!
    const [left, right] = a.x < b.x ? [a, b] : [b, a]
    const unit = owner.get(a.id)!
    const adjacent = Math.abs(unit.members.indexOf(a.id) - unit.members.indexOf(b.id)) === 1
    const y = left.y + portrait / 2
    const meet = { x: (left.x + right.x) / 2, y: adjacent ? y : left.y + height + 6 }
    dock.set(key, meet)
    const points = adjacent
      ? [
          { x: left.x, y },
          { x: right.x, y },
        ]
      : [
          { x: left.x, y: left.y + height - 5 },
          { x: left.x, y: meet.y },
          { x: right.x, y: meet.y },
          { x: right.x, y: left.y + height - 5 },
        ]
    lines.push({
      key,
      type: 'pair',
      points,
      members: [a.id, b.id],
      heart: couple.marriage ? meet : undefined,
    })
  }
  for (const [key, { parents, children }] of families) {
    const par = parents[0]
    const join = dock.get(key) ?? { x: par.x, y: par.y + height - 6 }
    const { lane, separate } = tracks.get(key)!
    const bar = par.y + step - 24 + lane * laneSpace
    for (const child of children) {
      const bottom = child.y - 3
      const points: XY[] = [join, { x: join.x, y: bar }]
      if (child.rank > par.rank + 1) {
        const edge = Math.max(...cards.map((c) => c.x)) + width / 2 + 12
        points.push({ x: edge, y: bar }, { x: edge, y: bottom - 19 }, { x: child.x, y: bottom - 19 })
      } else points.push({ x: child.x, y: bar })
      points.push({ x: child.x, y: bottom })
      lines.push({
        type: 'branch',
        family: separate ? key : undefined,
        key: key + '>' + child.id,
        points,
        members: [...parents.map((p) => p.id), child.id],
      })
    }
  }
  for (const l of tree.links)
    if (l.kind === 'sibling' && at.has(l.a) && at.has(l.b)) {
      const a = at.get(l.a)!,
        b = at.get(l.b)!,
        y = Math.min(a.y, b.y) - 19
      lines.push({
        key: l.a + '~' + l.b,
        type: 'sibling',
        members: [l.a, l.b],
        points: [
          { x: a.x, y: a.y },
          { x: a.x, y },
          { x: b.x, y },
          { x: b.x, y: b.y },
        ],
      })
    }
  const xs = cards.map((n) => n.x),
    ys = cards.map((n) => n.y)
  const x = Math.min(...xs) - width / 2 - 12,
    y = Math.min(...ys) - 26
  return {
    cards,
    lines,
    width,
    height,
    portrait,
    generations: rows,
    components: parts.length,
    full,
    compact,
    bounds: { x, y, w: Math.max(...xs) + width / 2 + 26 - x, h: Math.max(...ys) + height + 8 - y },
  }
}

/** Rounded orthogonal connections for both SVG and vector exports. */
export function curve(points: XY[], radius = 13) {
  let s = 'M' + points[0].x + ',' + points[0].y
  for (let i = 1; i < points.length - 1; i++) {
    const a = points[i - 1],
      b = points[i],
      c = points[i + 1]
    const r = Math.min(radius, Math.hypot(b.x - a.x, b.y - a.y) / 2, Math.hypot(b.x - c.x, b.y - c.y) / 2)
    s += ' L' + (b.x + Math.sign(a.x - b.x) * r) + ',' + (b.y + Math.sign(a.y - b.y) * r)
    if (r)
      s +=
        ' Q' +
        b.x +
        ',' +
        b.y +
        ' ' +
        (b.x + Math.sign(c.x - b.x) * r) +
        ',' +
        (b.y + Math.sign(c.y - b.y) * r)
  }
  return s + ' L' + points.at(-1)!.x + ',' + points.at(-1)!.y
}
