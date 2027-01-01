import { graph, type Graph, type Tree, type ViewOptions, type Person } from '../data/model'

export type Branch = { ids: Set<string>; labels: Map<string, string>; g: Graph }

function generation(n: number, up: boolean, p: Person) {
  const f = p.gender === 'female'
  if (p.gender === 'unknown') return n === 1 ? (up ? 'Родитель' : 'Ребёнок') : up ? 'Предок' : 'Потомок'
  if (n === 1) return up ? (f ? 'Мать' : 'Отец') : f ? 'Дочь' : 'Сын'
  const stem = up ? (f ? 'бабушка' : 'дедушка') : f ? 'внучка' : 'внук'
  const prefix = n > 4 ? 'пра(' + (n - 2) + ')' : 'пра'.repeat(n - 2)
  const str = prefix + stem
  return str.charAt(0).toUpperCase() + str.slice(1)
}
export const partnerTitle = (p: Person) =>
  p.gender === 'female' ? 'Жена' : p.gender === 'male' ? 'Муж' : 'Супруг(а)'
export function visibleFamily(tree: Tree, focus: string, all: boolean, opts: ViewOptions): Branch {
  const g = graph(tree)
  const labels = new Map<string, string>()
  if (!g.get.has(focus)) return { ids: new Set(), labels, g }
  const put = (p: Person, label: string) => {
    if (!labels.has(p.id)) labels.set(p.id, label)
  }
  labels.set(focus, 'В центре')
  for (const spouse of g.spouses(focus)) put(spouse, partnerTitle(spouse))
  if (opts.sides > 0 || all) {
    for (const sib of g.siblings(focus))
      put(sib, sib.gender === 'female' ? 'Сестра' : sib.gender === 'male' ? 'Брат' : 'Брат или сестра')
  }
  function visit(base: string, up: boolean, count: number, lateral = false) {
    let layer = [base]
    const seen = new Set(layer)
    for (let n = 1; n <= count && layer.length; n++) {
      const next: string[] = []
      for (const id of layer)
        for (const p of up ? g.parents(id) : g.children(id)) {
          if (seen.has(p.id)) continue
          seen.add(p.id)
          put(
            p,
            lateral
              ? n === 1
                ? p.gender === 'female'
                  ? 'Племянница'
                  : 'Племянник'
                : ''
              : generation(n, up, p),
          )
          next.push(p.id)
          if (!up) for (const s of g.spouses(p.id)) put(s, partnerTitle(s))
        }
      layer = next
    }
  }
  visit(focus, true, all ? tree.people.length : opts.up)
  visit(focus, false, all ? tree.people.length : opts.down)
  for (const p of g.peers(focus))
    put(p, p.gender === 'male' ? 'Отец ребёнка' : p.gender === 'female' ? 'Мать ребёнка' : 'Родитель')
  if (opts.sides > 1 || all)
    for (const sib of g.siblings(focus)) {
      for (const partner of g.spouses(sib.id))
        put(partner, partnerTitle(partner) + (sib.gender === 'female' ? ' сестры' : ' брата'))
      visit(sib.id, false, all ? tree.people.length : opts.down, true)
    }
  const ids = new Set(all ? tree.people.map((p) => p.id) : labels.keys())
  return { ids, labels, g }
}
