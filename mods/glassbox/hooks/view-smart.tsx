// Le due schermate dello smart compact: le voci da tenere o lasciare, e la
// scheda di una voce, che dice se serve ancora prima di mostrare il testo.
import type { ApiMessage } from './context'
import type { Item } from './anatomy'
import { host } from './host'
import { C } from './palette'
import { doubts, keepLabel, keeps, keyLine, smart, textOf, totals } from './smart'
import type { Entry, Plan } from './smart'
import { fit, len, oneLine, wrapText } from './ui'
import type { Line } from './ui'
import { barCells } from './vendor/turns'
import { roundTokens } from './verdict'
import { banner, blank, cardLines, rowLine } from './view-cards'
import type { Action, Cell, Row } from './view-cards'

export type SmartActions = {
  back: () => void
  smart: () => void
  pick: (e: Entry) => void
  item: (e: Entry) => void
  ask: () => void
  write: () => void
  reset: () => void
  summarize: (e: Entry) => void
  /** Apre il testo intero di una risposta. */
  open: (x: Item) => void
  again: () => void
  close: () => void
}

const SIZE_W = 5
const PREVIEW = 6
const MAX_TIMES = 6
const pad = (text: string, w: number): string => `${text}${' '.repeat(Math.max(0, w - len(text)))}`
const size = (n: number): string => roundTokens(n).padStart(SIZE_W)

const head = (w: number, title: string, right: string, back: () => void): Line => {
  const name = fit(title, Math.max(4, w - 11 - len(right)))
  return rowLine(w, [{ text: ' ‹ back ', color: C.dim, key: 'smart-back', label: 'back', press: back }, { text: ` ${name}`, color: C.turns, bold: true }, { text: `${right} `.padStart(w - 9 - len(name)), color: C.dim }], C.tile)
}

/** Le voci della prima schermata: un clic su tutta la riga apre la scheda. */
export function entryRows(w: number, list: readonly Entry[], isWide: boolean, open: (e: Entry) => void): Row[] {
  const whyW = isWide ? Math.max(0, ...list.map(e => len(shortWhy(e)))) + 2 : 0
  const nameW = Math.max(6, w - SIZE_W - 3 - whyW)
  return list.flatMap((e, i): Row[] => {
    const parts: Cell[] = [
      { text: `${size(e.tokens)}  `, color: e.fate === 'drop' ? C.warn : C.dim, bold: true },
      { text: pad(fit(e.name, nameW), nameW), color: C.ink },
      ...(isWide ? [{ text: shortWhy(e).padStart(whyW), color: C.dim }] : []),
    ]
    const row: Row = e.items.length ? [{ text: parts.map(p => p.text).join(''), parts, key: `weigh:${i}`, label: `Open ${e.name}`, press: () => open(e) }] : parts
    return isWide ? [row] : [row, [{ text: `${' '.repeat(SIZE_W + 2)}${fit(shortWhy(e), nameW)}`, color: C.dim }]]
  })
}
const shortWhy = (e: Entry): string => (e.what === 'rest' ? 'small ones' : e.fate === 'doubt' ? 'not sure' : e.fate === 'keep' ? 'in use' : /same text/.test(e.why) ? 'extra copies' : /edited/.test(e.why) ? 'out of date' : /failed/.test(e.why) ? 'failed output' : 'old output')

/** La schermata delle scelte. */
export function smartLines(w: number, p: Plan, act: SmartActions, cache: string): Line[] {
  const { keep, drop } = totals(p)
  const open = doubts(p)
  const unsure = open.reduce((s, e) => s + e.tokens, 0)
  const cells = barCells([p.start, keep, drop], p.start + keep + drop, w - 4)
  const bar: Row = [{ text: '  ' }, ...cells.map((n, i) => ({ text: '█'.repeat(n), color: [C.dim, C.ok, C.warn][i] }))]
  const actions: Action[] = [
    { key: 'smart-write', label: 'write the command', press: act.write },
    ...(open.length > 0 && !smart.isAsking ? [{ key: 'smart-ask', label: `ask ${host.fast} about ${open.length}`, press: act.ask }] : []),
    ...(smart.picks.size > 0 || smart.asked.size > 0 ? [{ key: 'smart-reset', label: 'reset', press: act.reset }] : []),
  ]
  const text = smart.isAsking ? `${host.fast} is reading the items marked not sure…` : smart.note || 'Click an item to change it.'
  const [title, ...rest] = banner(w, 'good', '✓', [`${roundTokens(drop)} to leave out`, ...(unsure > 0 ? [`${roundTokens(unsure)} not sure`] : []), `${roundTokens(keep - unsure)} to keep`].join(' · '), [text, cache].filter(Boolean).join(' '), actions)
  const rows = p.entries.flatMap((e, i): Row[] => {
    const isKept = keeps(e)
    const asked = smart.picks.has(e.id) ? undefined : smart.asked.get(e.id)
    const why = smart.picks.has(e.id) ? 'your choice' : asked ? `${host.fast}: ${asked.why}` : e.fate === 'doubt' ? `not sure: ${e.why}` : e.why
    const isOpen = open.includes(e)
    const mark = isKept ? (isOpen ? '? keep' : '✓ keep') : '✕ drop'
    const nameW = w - 16
    const parts: Cell[] = [
      { text: ` ${mark}`, color: isKept && !isOpen ? C.ok : C.warn, bold: true },
      { text: ` ${size(e.tokens)}  `, color: C.dim },
      { text: pad(fit(e.name, nameW), nameW + 1), color: C.ink },
    ]
    return [[{ text: parts.map(x => x.text).join(''), parts, key: `pick:${i}`, label: `${isKept ? 'Drop' : 'Keep'} ${e.name}`, press: () => act.pick(e) }], [{ text: `${' '.repeat(15)}${fit(why, nameW)}`, color: isOpen ? C.warn : C.dim }]]
  })
  const fixed: Row[] = [
    [{ text: ' · keep', color: C.dim }, { text: ` ${size(p.talk)}  `, color: C.dim }, { text: fit('messages, decisions and calls', w - 16), color: C.dim }],
    [{ text: ' · stay', color: C.dim }, { text: ` ${size(p.start)}  `, color: C.dim }, { text: fit('loaded at the start: comes back', w - 16), color: C.dim }],
  ]
  return [head(w, 'smart compact', `${roundTokens(p.used)} in use`, act.back), blank, title!, rowLine(w, bar, C.tile), ...rest, blank, ...cardLines(w, { title: 'KEEP OR DROP', color: C.turns, rows: [...rows, ...fixed] })]
}

const JUDGE: Record<Entry['fate'], { mark: string; title: string }> = {
  drop: { mark: '!', title: 'You can drop this' },
  doubt: { mark: '?', title: 'Not sure' },
  keep: { mark: '✓', title: 'Still in use' },
}

/** La scheda di una voce: il giudizio, le volte che è entrata, un'anteprima; il testo intero un passo più in là. */
export function itemLines(w: number, p: Plan, e: Entry, messages: readonly ApiMessage[], act: SmartActions): Line[] {
  const isRun = e.what === 'run'
  const newest = e.items.at(-1)!
  const tone = e.fate === 'keep' ? 'good' : 'warn'
  const { mark, title } = JUDGE[e.fate]
  const asked = smart.asked.get(e.id)
  const why = asked ? `${host.fast}: ${asked.why}.` : `${e.why[0]!.toUpperCase()}${e.why.slice(1)}.`
  const shown = e.items.slice(-MAX_TIMES)
  const times = shown.map((x, i): Row => {
    const n = Math.max(1, p.n - x.age)
    const state = x.isError ? 'failed' : isRun ? 'ran' : 'read'
    const lead = ` #${String(n).padEnd(4)}${size(tokensOf(e, x))}  ${state.padEnd(7)}`
    const line = pad(fit(keyLine(textOf(messages, x), isRun), Math.max(4, w - len(lead) - 1)), Math.max(4, w - len(lead)))
    const parts: Cell[] = [{ text: ` #${String(n).padEnd(4)}${size(tokensOf(e, x))}  `, color: C.dim }, { text: state.padEnd(7), color: x.isError ? C.bad : C.dim }, { text: line, color: C.ink }]
    return [{ text: parts.map(c => c.text).join(''), parts, key: `time:${i}`, label: `Full text of #${n}`, press: () => act.open(x) }]
  })
  const hidden = e.items.length - shown.length
  const lines = textOf(messages, newest).split('\n').map(l => l.trimEnd()).filter(Boolean)
  const cut = isRun ? lines.slice(-PREVIEW) : lines.slice(0, PREVIEW)
  const preview = cut.map((t): Row => [{ text: ` ${fit(safe(t), w - 2)}`, color: C.ink }])
  const summary = smart.summaries.get(e.id)
  const text = summary ?? (smart.summing === e.id ? `${host.fast} is reading it…` : '')
  return [
    head(w, e.name, `${roundTokens(e.tokens)} · ${Math.round((e.tokens / Math.max(1, p.used)) * 100)}%`, act.back),
    blank,
    ...banner(w, tone, mark, title, `${why} ${keeps(e) ? 'It will be kept.' : 'It will be left out.'}`, [
      { key: 'item-smart', label: 'smart compact', press: act.smart },
      { key: 'item-pick', label: keepLabel(e), press: () => act.pick(e) },
      ...(summary === undefined && smart.summing === '' ? [{ key: 'item-sum', label: 'summarize', press: () => act.summarize(e) }] : []),
      { key: 'item-full', label: 'full text', press: () => act.open(newest) },
    ]),
    ...(text ? [blank, ...cardLines(w, { title: `SUMMARY BY ${host.fast.toUpperCase()}`, color: C.turns, rows: wrapText(text, w - 3).map((t): Row => [{ text: ` ${t}` }]) })] : []),
    blank,
    ...cardLines(w, { title: 'WHEN IT CAME IN', color: C.turns, rows: [...(hidden > 0 ? [[{ text: ` ${hidden} older ones`, color: C.dim }]] : []), ...times] }),
    blank,
    ...cardLines(w, { title: `PREVIEW · ${isRun ? 'last' : 'first'} lines of #${Math.max(1, p.n - newest.age)}`, color: C.turns, rows: preview.length ? preview : [[{ text: ' no text', color: C.dim }]] }),
  ]
}
// I tab e i controlli romperebbero le colonne; gli spazi in testa invece dicono la struttura.
const safe = (t: string): string => `${' '.repeat(Math.min(12, /^\s*/.exec(t.replaceAll('\t', '  '))![0].length))}${oneLine(t)}`
const tokensOf = (e: Entry, x: Item): number => {
  const chars = e.items.reduce((s, i) => s + i.chars, 0)
  return chars > 0 ? (e.tokens * x.chars) / chars : 0
}

/** Dopo il compact: quanto si è liberato, e se il riassunto nomina quello che andava tenuto. */
export function afterLines(w: number, act: SmartActions): Line[] {
  const a = smart.after
  if (!a) return []
  const lost = a.checks.filter(c => !c.isFound)
  const from = a.before !== undefined && a.now !== undefined ? `${roundTokens(a.before)} → ${roundTokens(a.now)}` : 'Compacted'
  const text = a.checks.length === 0 ? 'No file or command to look for in the summary.' : lost.length ? `The summary does not name ${lost.length} of the ${a.checks.length} you kept.` : 'The summary names every file and command you kept. That does not prove every detail is there.'
  return [
    ...banner(w, lost.length ? 'warn' : 'good', lost.length ? '!' : '✓', from, text, [...(lost.length ? [{ key: 'after-again', label: 'bring them back', press: act.again }] : []), { key: 'after-close', label: 'close', press: act.close }]),
    ...(a.checks.length ? [blank, ...cardLines(w, { title: 'WHAT YOU WANTED TO KEEP', color: C.turns, rows: a.checks.map((c): Row => [{ text: c.isFound ? ' ✓ ' : ' ! ', color: c.isFound ? C.ok : C.warn, bold: true }, { text: fit(c.name, w - 4), color: C.ink }]) })] : []),
    blank,
  ]
}
