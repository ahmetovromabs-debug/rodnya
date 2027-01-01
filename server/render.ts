import { resolve } from 'node:path'
import PDFDocument from 'pdfkit'
import SVGtoPDF from 'svg-to-pdfkit'
import { Resvg } from '@resvg/resvg-js'
import { imageSize } from 'image-size'
import { z } from 'zod'
import { buildChart, curve, strokeLayers } from '../src/tree/layout'
import {
  ageText,
  dates,
  defaults,
  fullName,
  personName,
  peopleCount,
  generationCount,
  type Tree,
  type Person,
} from '../src/data/model'
import type { Pictures } from './pictures'
import { check } from './schema'

export const printSchema = z.object({
  format: z.enum(['pdf', 'png', 'svg']),
  all: z.boolean(),
  focus: z.string().max(90),
  options: z
    .object({
      up: z.number().int().min(0).max(999),
      down: z.number().int().min(0).max(999),
      sides: z.union([z.literal(0), z.literal(1), z.literal(2)]),
      photos: z.boolean(),
      years: z.boolean(),
      labels: z.boolean(),
      fullNames: z.boolean(),
      details: z.boolean().default(false),
      add: z.boolean(),
    })
    .default(defaults),
})
export type PrintSettings = z.infer<typeof printSchema>
const normal = resolve('server/fonts/PTSerif-Regular.ttf')
const bold = resolve('server/fonts/PTSerif-Bold.ttf')
const safe = (v: string) =>
  v
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
const widthOf = (s: string) =>
  Array.from(s).reduce(
    (sum, c) => sum + (/[жшщюмфыдЖЩШЮМФЫДРВАНП]/.test(c) ? 0.81 : /[ \-\.i,:;'’]/.test(c) ? 0.31 : 0.59),
    0,
  )
function wrap(s: string, width: number, size: number, count: number) {
  const words = s.split(/\s+/).filter(Boolean)
  const lines: string[] = []
  for (const word of words) {
    const current = lines.at(-1),
      line = current + ' ' + word
    if (!current || (widthOf(line) * size > width && lines.length < count)) lines.push(word)
    else lines[lines.length - 1] = line
  }
  return lines
}
function text(x: number, y: number, value: string, size: number, color: string, strong = false, box = 1e5) {
  const scale = Math.min(size, box / Math.max(1, widthOf(value)))
  return (
    '<text x="' +
    x +
    '" y="' +
    y +
    '" font-size="' +
    scale.toFixed(2) +
    '" font-weight="' +
    (strong ? 'bold' : 'normal') +
    '" fill="' +
    color +
    '" text-anchor="middle">' +
    safe(value) +
    '</text>'
  )
}
function portrait(p: Person, id: number, r: number, pictures: Pictures, photos: boolean) {
  const pic = p.photos[0]
  if (photos && pic) {
    const source = pictures.read(pic.id, 'thumb')
    const { width: w, height: h } = imageSize(source)
    const scale = (2 * r * (pic.zoom ?? 1)) / Math.min(w, h)
    const x = -r + ((2 * r - w * scale) * (pic.x ?? 50)) / 100
    const y = -r + ((2 * r - h * scale) * (pic.y ?? 40)) / 100
    const image = source.toString('base64')
    return `<defs><clipPath id="crop${id}"><circle cx="0" cy="0" r="${r}"/></clipPath></defs>
    <image clip-path="url(#crop${id})" x="${x}" y="${y}" width="${w * scale}" height="${h * scale}" preserveAspectRatio="none" xlink:href="data:image/jpeg;base64,${image}"/>`
  }
  const female = p.gender === 'female'
  const color = female ? '#c793a2' : '#8ba6c8'
  return `<circle r="${r}" fill="${female ? '#f8e9ef' : '#dee9f8'}"/>
  <g transform="scale(${r / 50})"><path fill="${color}" d="${female ? 'M-29 12 C-18 2 -32 -31 0 -31 C32 -31 18 2 29 12 Q22 17 10 16 Q10 23 30 31 A43 43 0 0 1 -30 31 Q-10 23 -10 16 Q-22 17 -29 12Z' : 'M0 -29 Q21 -29 19 -6 Q18 6 10 13 L10 18 Q24 22 32 31 A45 45 0 0 1 -32 31 Q-24 22 -10 18 L-10 13 Q-18 6 -19 -6 Q-21 -29 0 -29Z'}"/></g>`
}
export function vectorSheet(tree: Tree, cfg: PrintSettings, pictures: Pictures) {
  const focus = tree.people.some((p) => p.id === cfg.focus) ? cfg.focus : tree.home
  const chart = buildChart(tree, focus, cfg.all, cfg.options)
  check(chart.cards.length, 'Сначала добавь человека.', 400)
  const { x, y, w, h } = chart.bounds
  const width = Math.max(620, w + 80),
    height = h + 178
  const mid = width / 2
  const title = cfg.all ? tree.title : 'Ветвь · ' + fullName(tree.people.find((p) => p.id === focus)!)
  const serif = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="PT Serif" font-size="16"><rect width="100%" height="100%" fill="white"/>`
  const shapes = [serif]
  shapes.push(text(mid, 61, title, 38, '#1b2b47', true, width - 62))
  shapes.push(
    text(
      mid,
      93,
      [peopleCount(chart.cards.length), generationCount(chart.generations)].join('   ·   '),
      17,
      '#5b6980',
    ),
  )
  shapes.push(`<g transform="translate(${mid - w / 2 - x} ${125 - y})">`)
  const content = new Map(
    chart.cards.map((c) => {
      const full = cfg.options.fullNames
      const role = cfg.options.labels && !!c.label && !cfg.all
      const name = full ? fullName(c.person) : personName(c.person)
      const size = cfg.all ? 14 : 15
      const lines = wrap(name, chart.width - 5, size, full ? 4 : 2)
      const year = cfg.options.years ? dates(c.person, full) : ''
      const extra = cfg.options.details
        ? wrap([c.person.birthplace, ageText(c.person)].filter(Boolean).join(' · '), chart.width - 5, 12, 2)
        : []
      const gap = role ? 27 : 18
      const end =
        c.y + chart.portrait + gap + (lines.length - 1 + Number(!!year)) * (size + 2) + extra.length * 14 + 10
      return [c.id, { role, size, lines, gap, year, end, extra }]
    }),
  )
  for (const line of strokeLayers(chart.lines)) {
    const points =
      line.type === 'branch' && line.members.length === 2
        ? [{ ...line.points[0], y: content.get(line.members[0])!.end }, ...line.points.slice(1)]
        : line.points
    shapes.push(
      `<path fill="none" stroke="${line.gap ? 'white' : '#92a8c4'}" stroke-linecap="${line.gap ? 'butt' : 'round'}" stroke-linejoin="round" stroke-width="${line.gap ? 9 : 1.7}" ${line.type === 'sibling' ? 'stroke-dasharray="6 6"' : ''} d="${curve(points)}"/>`,
    )
  }
  for (const { heart } of chart.lines) {
    if (heart)
      shapes.push(
        `<g transform="translate(${heart.x} ${heart.y})"><circle r="11" fill="white"/><path d="M0 6 C-2 4 -8 0 -7 -4 C-6 -8 -2 -7 0 -4 C2 -7 6 -8 7 -4 C8 0 2 4 0 6Z" fill="#dc8397"/></g>`,
      )
  }
  chart.cards.forEach((card, i) => {
    const p = card.person,
      primary = card.id === focus
    const radius = chart.portrait / 2,
      compact = cfg.all
    const { role: showRole, lines, gap, size, year, extra } = content.get(card.id)!
    const green = p.gender === 'male'
    shapes.push(
      `<g transform="translate(${card.x} ${card.y + radius})"><circle r="${radius}" fill="white" stroke="${primary ? '#3966ce' : '#cbd6e5'}" stroke-width="${primary ? 3 : 1.6}"/>`,
    )
    shapes.push(portrait(p, i, radius - 3, pictures, cfg.options.photos))
    if (showRole) {
      const size = Math.max(52, Math.ceil(widthOf(card.label) * 12) + 16)
      const bg = primary ? '#305dd2' : green ? '#dcf2ea' : '#ffe6ee'
      shapes.push(
        `<rect x="${-size / 2}" y="${radius - 12}" width="${size}" height="22" rx="11" fill="${bg}" stroke="white" stroke-width="2"/>`,
      )
      shapes.push(
        text(0, radius + 3, card.label, 12, primary ? 'white' : green ? '#166448' : '#9e345a', true),
      )
    }
    let top = radius + gap
    for (const line of lines) {
      shapes.push(text(0, top, line, size, '#172a46', true, chart.width - 4))
      top += size + 2
    }
    if (year) {
      shapes.push(text(0, top, year, compact ? 12 : 13, '#52637f', false, chart.width - 4))
      top += size + 2
    }
    for (const entry of extra) {
      shapes.push(text(0, top, entry, 12, '#61728a', false, chart.width - 4))
      top += 14
    }
    shapes.push('</g>')
  })
  shapes.push('</g></svg>')
  return { svg: shapes.join(''), width, height }
}
export async function render(tree: Tree, settings: PrintSettings, pictures: Pictures): Promise<Buffer> {
  const { svg, width, height } = vectorSheet(tree, settings, pictures)
  if (settings.format === 'svg') return Buffer.from(svg)
  if (settings.format === 'png') {
    const scale = Math.min(2.2, 12800 / Math.max(width, height), Math.sqrt(40e6 / (width * height)))
    const image = new Resvg(svg, {
      font: { loadSystemFonts: false, fontFiles: [normal, bold], defaultFontFamily: 'PT Serif' },
      fitTo: { mode: 'zoom', value: scale },
    })
    return Buffer.from(image.render().asPng())
  }
  const ratio = Math.min(1, 14000 / Math.max(width, height))
  const doc = new PDFDocument({
    size: [width * ratio, height * ratio],
    compress: true,
    margin: 0,
    info: { Title: tree.title, Creator: 'Родня', Producer: 'Родня' },
  })
  const result = new Promise<Buffer>((ok, fail) => {
    const out: Buffer[] = []
    doc.on('data', (data) => out.push(data))
    doc.on('end', () => ok(Buffer.concat(out)))
    doc.on('error', fail)
  })
  doc.registerFont('RegularText', normal)
  doc.registerFont('StrongText', bold)
  doc.scale(ratio)
  SVGtoPDF(doc, svg, 0, 0, {
    assumePt: true,
    width,
    height,
    fontCallback: (_family: string, isBold: boolean) => (isBold ? 'StrongText' : 'RegularText'),
  })
  doc.end()
  return result
}
