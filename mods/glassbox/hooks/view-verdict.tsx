// CONTEXT come si apre: l'avviso con quello che conviene fare, cosa pesa, se
// Claude è in carreggiata. Le richieste una per una, le statistiche e l'analisi
// stanno dietro `details`.
import { C } from './palette'
import { fit, len, wrapText } from './ui'
import type { Line } from './ui'
import { roundTokens } from './verdict'
import type { Sign, Verdict, Weigh } from './verdict'
import { BESIDE_MIN, banner, besideLines, blank, cardLines } from './view-cards'
import type { Action, Row, Tone } from './view-cards'

export type VerdictActions = {
  compact: () => void
  fresh: () => void
  approach: () => void
  rewind: () => void
  /** Apre il blocco di una voce nella richiesta letta. */
  open: (at: { message: number; block: number }) => void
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

/** Le voci: il peso e il nome, e il motivo a destra se ci sta (`isWide`), se no sotto. */
function weighRows(w: number, list: readonly Weigh[], isWide: boolean, open: VerdictActions['open']): Row[] {
  const whyW = isWide ? Math.max(0, ...list.map(x => len(x.why))) + 2 : 0
  const nameW = Math.max(6, w - SIZE_W - 3 - whyW)
  return list.flatMap((x, i): Row[] => {
    const size = { text: `${roundTokens(x.tokens).padStart(SIZE_W)}  `, color: x.isWaste ? C.warn : C.dim, bold: true }
    const text = fit(x.name, nameW)
    const at = x.at
    const name = { text, color: C.ink, ...(at ? { key: `weigh:${i}`, label: `Open ${x.name}`, press: () => open(at) } : {}) }
    if (isWide) return [[size, name, { text: `${' '.repeat(nameW - len(text))}${x.why.padStart(whyW)}`, color: C.dim }]]
    return [[size, name], [{ text: `${' '.repeat(SIZE_W + 2)}${fit(x.why, nameW)}`, color: C.dim }]]
  })
}

const signRows = (w: number, list: readonly Sign[]): Row[] =>
  list.flatMap(s => {
    const { mark, color } = SIGN()[s.level]
    return wrapText(s.text, Math.max(8, w - 4)).map((t, i): Row => [{ text: i === 0 ? ` ${mark} ` : '   ', color, bold: true }, { text: t, color: s.level === 'good' ? C.ok : C.ink }])
  })

export function verdictLines(w: number, v: Verdict, act: VerdictActions, bar: readonly Line[], isTight = false): Line[] {
  const actions: Action[] =
    v.state === 'circles'
      ? [
          { key: 'verdict-approach', label: 'new approach', press: act.approach },
          { key: 'verdict-rewind', label: 'rewind', press: act.rewind },
        ]
      : v.state === 'compact' || v.state === 'full'
        ? [
            { key: 'verdict-compact', label: 'compact', press: act.compact },
            { key: 'verdict-fresh', label: 'start fresh', press: act.fresh },
          ]
        : []
  const mark = v.state === 'good' ? '✓' : v.state === 'none' ? '·' : '!'
  const notice = banner(w, TONE[v.state], mark, v.title, v.text, actions, isTight)
  // La barra in cima; con poche righe sotto l'avviso, che ha i pulsanti.
  const out = isTight ? [...notice, ...bar] : [...bar, blank, ...notice]
  if (v.weighs.length === 0 && v.signs.length === 0) return out
  const isCalm = v.signs.every(s => s.level === 'good')
  const weighs = (width: number, isWide: boolean) => ({ title: 'WHAT TAKES SPACE', color: C.turns, rows: v.weighs.length ? weighRows(width, v.weighs, isWide, act.open) : [[{ text: ' nothing yet', color: C.dim }]] })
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
