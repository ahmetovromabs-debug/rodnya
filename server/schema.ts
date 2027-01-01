import { z } from 'zod'
import { validateGraph, type Tree } from '../src/data/model'
export const id = z.string().regex(/^[A-Za-z0-9_-]{1,90}$/)
const field = z.string().max(512)
const note = z.string().max(80000)
const photo = z.object({
  id,
  caption: field,
  x: z.number().min(0).max(100).optional(),
  y: z.number().min(0).max(100).optional(),
  zoom: z.number().min(1).max(3.5).optional(),
})
const person = z
  .object({
    id,
    first: field,
    nameUnavailable: z.boolean().optional(),
    last: field,
    middle: field,
    maiden: field,
    gender: z.enum(['male', 'female', 'unknown']),
    born: field,
    birthplace: field,
    deceased: z.boolean(),
    died: field,
    deathplace: field,
    bio: note,
    photos: z.array(photo).max(500),
    tags: z.array(field).max(100),
    events: z.array(z.object({ id, title: field, date: field, place: field, note })).max(2000),
    sources: z
      .array(
        z.object({
          id,
          title: field,
          url: z
            .string()
            .max(4096)
            .refine((s) => !s || /^https?:\/\/\S+$/i.test(s)),
          note,
        }),
      )
      .max(2000),
  })
  .refine((p) => Boolean((p.first + p.last + p.middle).trim() || p.nameUnavailable), 'Укажи имя или фамилию.')
export const schema = z.object({
  home: z.union([id, z.literal('')]),
  title: z.string().trim().min(1).max(120),
  people: z.array(person).max(10000),
  links: z.array(z.object({ a: id, b: id, kind: z.enum(['parent', 'partner', 'sibling']) })).max(50000),
})
export function parseTree(doc: unknown): Tree {
  const tree = schema.parse(doc)
  validateGraph(tree)
  return tree
}
export class Issue extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}
export function check(value: unknown, message = 'Нет доступа к этому древу.', status = 403): asserts value {
  if (!value) throw new Issue(status, message)
}
