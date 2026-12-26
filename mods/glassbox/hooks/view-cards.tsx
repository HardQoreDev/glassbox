// Le schede delle finestre, nella stessa lingua della griglia: un avviso su
// fondo colorato con i pulsanti pieni, e sotto le schede, con la riga del nome
// sulla tinta della sezione. I colori sono scritti tutti e vengono dalla
// palette, testo compreso: il fondo non è quello del terminale.
import { C, headBg, tint } from './palette'
import { fit, len, wrapText } from './ui'
import type { Els, Line } from './ui'

/** Un pezzo di riga; con `press` è un pulsante, e `key` lo chiama. */
export type Cell = { text: string; /** I pezzi di un pulsante di più colori: `text` è il loro testo insieme. */ parts?: readonly Cell[]; color?: string; bold?: boolean; bg?: string; key?: string; label?: string; press?: () => void }
export type Row = readonly Cell[]
export type Card = { title: string; color: string; rows: readonly Row[] }
export type Tone = 'good' | 'warn' | 'bad'
export type Action = { key: string; label: string; press: () => void }

// Due schede affiancate chiedono almeno queste colonne; sotto, una sull'altra.
export const BESIDE_MIN = 56

/** I colori dell'avviso: la riga del titolo e il corpo, ognuna con il suo testo. */
export function toneColors(tone: Tone): { ink: string; head: string; body: string; text: string } {
  if (tone === 'good') return { ink: C.ok, head: tint(C.ok, 0.14), body: C.tile, text: C.ink }
  if (tone === 'bad') return { ink: C.alertInk, head: tint(C.bad, 0.22), body: C.alertBg, text: C.alertInk }
  return { ink: C.warn, head: tint(C.warn, 0.14, C.waitBg), body: C.waitBg, text: C.ink }
}

/** I colori dei pulsanti pieni: il primo del colore dell'avviso, gli altri neutri. */
export const buttonColors = (tone: Tone, isMain: boolean): { ink: string; ground: string } =>
  isMain ? { ink: C.ground, ground: tone === 'bad' ? C.bad : tone === 'warn' ? C.warn : C.ok } : { ink: C.ink, ground: tint(C.ink, 0.16) }

const cells = (el: Els, row: Row, w: number, bg: string) => {
  const used = row.reduce((n, c) => n + len(c.text), 0)
  const text = (c: Cell) => (
    <el.Text color={c.color ?? C.ink} bold={c.bold} backgroundColor={c.bg ?? bg}>
      {c.text}
    </el.Text>
  )
  return (
    <el.Box width={w} height={1} flexDirection="row" overflow="hidden" backgroundColor={bg}>
      {row.map(c =>
        c.press ? (
          <el.Button key={c.key} plain label={c.label ?? c.text.trim()} onPress={c.press}>
            {c.parts ? c.parts.map(text) : text(c)}
          </el.Button>
        ) : (
          text(c)
        ),
      )}
      {used < w ? <el.Text backgroundColor={bg}>{' '.repeat(w - used)}</el.Text> : null}
    </el.Box>
  )
}

/** Una riga sola, su `bg`. */
export const rowLine = (w: number, row: Row, bg: string): Line => el => cells(el, row, w, bg)

export const blank: Line = el => <el.Text> </el.Text>

/** L'avviso: il segno e il titolo, il testo a capo, i pulsanti (nessuno quando non c'è niente da fare); `isTight` toglie la riga vuota sopra di loro. */
export function banner(w: number, tone: Tone, mark: string, title: string, text: string, actions: readonly Action[], isTight = false): Line[] {
  const { ink, head, body, text: color } = toneColors(tone)
  const out: Line[] = [
    el => cells(el, [{ text: fit(` ${mark} ${title}`, w), color: ink, bold: true }], w, head),
    ...wrapText(text, Math.max(8, w - 4)).map((t): Line => el => cells(el, [{ text: `   ${t}`, color }], w, body)),
  ]
  if (actions.length === 0) return out
  // I pulsanti a capo quando non ci stanno tutti in una riga.
  const rows: Cell[][] = [[{ text: '   ' }]]
  let used = 3
  actions.forEach((a, i) => {
    const { ink: on, ground } = buttonColors(tone, i === 0)
    const wide = len(a.label) + 2
    if (used > 3 && used + 2 + wide > w) {
      rows.push([{ text: '   ' }])
      used = 3
    } else if (used > 3) {
      rows.at(-1)!.push({ text: '  ' })
      used += 2
    }
    rows.at(-1)!.push({ text: ` ${a.label} `, color: on, bg: ground, bold: true, key: a.key, label: a.label, press: a.press })
    used += wide
  })
  if (!isTight) out.push(el => cells(el, [], w, body))
  out.push(...rows.map((r): Line => el => cells(el, r, w, body)))
  return out
}

const cardRow = (card: Card, i: number): { row: Row; bg: string } =>
  i === 0 ? { row: [{ text: ` ${card.title}`, color: card.color, bold: true }], bg: headBg(card.color) } : { row: card.rows[i - 1] ?? [], bg: C.tile }

/** Una scheda a tutta larghezza. */
export const cardLines = (w: number, card: Card): Line[] =>
  Array.from({ length: card.rows.length + 1 }, (_, i): Line => el => {
    const { row, bg } = cardRow(card, i)
    return cells(el, row, w, bg)
  })

/** Due schede affiancate, alte uguali: la prima larga `leftW`, una colonna in mezzo, la seconda il resto. */
export const besideLines = (w: number, leftW: number, left: Card, right: Card): Line[] =>
  Array.from({ length: Math.max(left.rows.length, right.rows.length) + 1 }, (_, i): Line => el => {
    const l = cardRow(left, i)
    const r = cardRow(right, i)
    return (
      <el.Box flexDirection="row" height={1} overflow="hidden">
        {cells(el, l.row, leftW, l.bg)}
        <el.Text> </el.Text>
        {cells(el, r.row, w - leftW - 1, r.bg)}
      </el.Box>
    )
  })
