// CONTEXT come si apre: l'avviso con quello che conviene fare, cosa pesa, se
// Claude è in carreggiata. Le richieste una per una, le statistiche e l'analisi
// stanno dietro `details`.
import { C } from './palette'
import { fit, len, wrapText } from './ui'
import type { Line } from './ui'
import { totals } from './smart'
import type { Entry, Plan } from './smart'
import { roundTokens } from './verdict'
import type { Sign, Verdict, Weigh } from './verdict'
import { BESIDE_MIN, banner, besideLines, blank, cardLines } from './view-cards'
import type { Action, Row, Tone } from './view-cards'
import { entryRows } from './view-smart'

export type VerdictActions = {
  smart: () => void
  fresh: () => void
  approach: () => void
  rewind: () => void
  /** Apre la scheda di una voce. */
  item: (e: Entry) => void
}

const TONE: Record<Verdict['state'], Tone> = { none: 'good', good: 'good', compact: 'warn', full: 'warn', circles: 'bad' }
const SIGN = (): Record<Sign['level'], { mark: string; color: string }> => ({
  bad: { mark: '!', color: C.bad },
  warn: { mark: '!', color: C.warn },
  info: { mark: '·', color: C.dim },
  good: { mark: '✓', color: C.ok },
})
// Il peso a destra della sua colonna: ` 22k`.
const SIZE_W = 5
// Le voci della conversazione nella prima schermata; le altre sono nello smart compact.
const HOME_ENTRIES = 5
// Quando non è ancora ora, il pulsante c'è lo stesso se c'è almeno questo da lasciare.
const WORTH_TOKENS = 10_000

/** Quello che si carica comunque: il peso e il nome, e il motivo a destra se ci sta (`isWide`), se no sotto. */
function weighRows(w: number, list: readonly Weigh[], isWide: boolean): Row[] {
  const whyW = isWide ? Math.max(0, ...list.map(x => len(x.why))) + 2 : 0
  const nameW = Math.max(6, w - SIZE_W - 3 - whyW)
  return list.flatMap((x): Row[] => {
    const size = { text: `${roundTokens(x.tokens).padStart(SIZE_W)}  `, color: x.isWaste ? C.warn : C.dim, bold: true }
    const text = fit(x.name, nameW)
    const name = { text, color: C.ink }
    if (isWide) return [[size, name, { text: `${' '.repeat(nameW - len(text))}${x.why.padStart(whyW)}`, color: C.dim }]]
    return [[size, name], [{ text: `${' '.repeat(SIZE_W + 2)}${fit(x.why, nameW)}`, color: C.dim }]]
  })
}

const signRows = (w: number, list: readonly Sign[]): Row[] =>
  list.flatMap(s => {
    const { mark, color } = SIGN()[s.level]
    return wrapText(s.text, Math.max(8, w - 4)).map((t, i): Row => [{ text: i === 0 ? ` ${mark} ` : '   ', color, bold: true }, { text: t, color: s.level === 'good' ? C.ok : C.ink }])
  })

export function verdictLines(w: number, v: Verdict, act: VerdictActions, bar: readonly Line[], isTight = false, plan?: Plan, cache = ''): Line[] {
  const actions: Action[] =
    v.state === 'circles'
      ? [
          { key: 'verdict-approach', label: 'new approach', press: act.approach },
          { key: 'verdict-rewind', label: 'rewind', press: act.rewind },
        ]
      : v.state === 'compact' || v.state === 'full'
        ? [
            ...(plan?.entries.length ? [{ key: 'verdict-smart', label: 'smart compact', press: act.smart }] : []),
            { key: 'verdict-fresh', label: 'start fresh', press: act.fresh },
          ]
        : v.state === 'good' && plan && totals(plan).drop >= WORTH_TOKENS
          ? [{ key: 'verdict-smart', label: 'smart compact', press: act.smart }]
          : []
  const mark = v.state === 'good' ? '✓' : v.state === 'none' ? '·' : '!'
  const notice = banner(w, TONE[v.state], mark, v.title, v.state === 'compact' || v.state === 'full' ? [v.text, cache].filter(Boolean).join(' ') : v.text, actions, isTight)
  // La barra in cima; con poche righe sotto l'avviso, che ha i pulsanti.
  const out = isTight ? [...notice, ...bar] : [...bar, blank, ...notice]
  const list = plan?.entries.slice(0, HOME_ENTRIES) ?? []
  if (list.length === 0 && v.weighs.length === 0 && v.signs.length === 0) return out
  const isCalm = v.signs.every(s => s.level === 'good')
  const weighs = (width: number, isWide: boolean) => ({ title: 'WHAT TAKES SPACE', color: C.turns, rows: list.length + v.weighs.length ? [...entryRows(width, list, isWide, act.item), ...weighRows(width, v.weighs, isWide)] : [[{ text: ' nothing yet', color: C.dim }]] })
  const track = (width: number) => ({ title: isCalm ? 'ON TRACK' : 'ON TRACK?', color: C.turns, rows: signRows(width, v.signs) })
  out.push(blank)
  // Affiancate quando i segnali sono i due ✓, che stanno in poche colonne; se
  // c'è qualcosa da dire, i segnali vanno prima e a tutta larghezza.
  if (isCalm && w >= BESIDE_MIN) {
    const left = w - 24
    return [...out, ...besideLines(w, left, weighs(left, false), track(23))]
  }
  const isWide = w >= 46
  const cards = [cardLines(w, track(w)), cardLines(w, weighs(w, isWide))]
  if (isCalm) cards.reverse()
  return [...out, ...cards[0]!, blank, ...cards[1]!]
}
