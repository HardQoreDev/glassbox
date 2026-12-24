// La vista a griglia: una finestra per sezione, che dice una cosa sola (CONTEXT
// 42%, SESSIONS quanto resta alla cache di questa sessione, FILES quanti file
// sono cambiati...). Un clic apre la sezione sotto la griglia, sotto quelle
// già aperte; un altro la chiude. Sopra la griglia, solo gli avvisi che chiedono qualcosa: un file che
// due sessioni stanno cambiando, una sessione che aspetta una risposta.
//
// I colori delle finestre sono scritti tutti, testo compreso, e vengono dalla
// palette (palette.ts): lo sfondo di una finestra è quello della palette anche
// in un terminale di un altro tema, e il testo del terminale non ci si leggerebbe.
import type { RenderElement } from 'claude-code'

import { C, headBg, hoverBg, openBg } from './palette'
import { fit, len } from './ui'
import type { Els } from './ui'

export type Seg = { text: string; color?: string; dim?: boolean; bold?: boolean }

/** Una finestra della griglia: la sezione, la cosa che dice, un segno quando chiede attenzione. */
export type Tile = {
  id: string
  title: string
  color: string
  value: string
  valueColor?: string
  // Il segno a destra del nome (▲ 1, ◆): c'è un avviso che riguarda questa sezione.
  mark?: Seg
  // La finestra si accende: la guardia ha trovato un file conteso.
  alert?: boolean
}

/** Un avviso sopra la griglia, che apre la sezione che lo riguarda. */
export type Alert = { key: string; icon: string; text: string; color: string; ground: string; press: () => void }

// Una finestra stretta di così tiene ancora il valore più lungo (`no changes`, `↑2 to push`).
const TILE_MIN = 12

/** Quante finestre per riga, e quanto è larga ognuna: quattro se ci stanno, se no due, se no una. */
export function gridShape(width: number): { cols: number; w: number } {
  const cols = [4, 2].find(n => Math.floor((width - (n - 1)) / n) >= TILE_MIN) ?? 1
  return { cols, w: Math.max(1, Math.floor((width - (cols - 1)) / cols)) }
}

const pad = (segs: Seg[], w: number): Seg[] => {
  const used = segs.reduce((n, s) => n + len(s.text), 0)
  return used < w ? [...segs, { text: ' '.repeat(w - used) }] : segs
}

const headOf = (t: Tile, w: number): Seg[] => {
  const mark = t.mark ? len(t.mark.text) + 1 : 0
  const name = fit(t.title, Math.max(1, w - 2 - mark))
  const gap = Math.max(1, w - 1 - len(name) - mark)
  return [
    { text: name, color: t.alert ? C.alertInk : t.color, bold: true },
    { text: ' '.repeat(gap) },
    ...(t.mark ? [{ ...t.mark, bold: true }, { text: ' ' }] : []),
  ]
}

const valueOf = (t: Tile, w: number): Seg[] => pad([{ text: fit(t.value, Math.max(1, w - 2)), color: t.valueColor ?? C.ink, bold: true }], w - 1)

// Una finestra: un pulsante solo, alto due righe, così il mouse la accende
// tutta, dal nome o dal valore. Dentro un pulsante con dei Box il terminale non
// inverte il testo: tiene libera la prima colonna, dove col mouse sopra disegna
// una barretta. Quella colonna prende il colore dalle due righe dietro.
const tileBox = (el: Els, t: Tile, w: number, isOpen: boolean, press: () => void): RenderElement => {
  const hot = hoverBg(t.color)
  const rows = [
    { segs: headOf(t, w), bg: t.alert ? C.alertBg : headBg(t.color) },
    { segs: valueOf(t, w), bg: isOpen ? openBg(t.color) : C.tile },
  ]
  return (
    <el.Box key={`window:${t.id}`} width={w} height={2} flexDirection="column" overflow="hidden" hover={{ backgroundColor: hot }}>
      <el.Box position="absolute" top={0} left={0} width={w} height={2} flexDirection="column">
        {rows.map(r => (
          <el.Box width={w} height={1} backgroundColor={r.bg} hover={{ backgroundColor: hot }}>
            <el.Text> </el.Text>
          </el.Box>
        ))}
      </el.Box>
      <el.Button key={`tile:${t.id}`} plain label={`${t.title}: ${t.value}`} onPress={press}>
        <el.Box flexDirection="column" width={w - 1}>
          {rows.map(r => (
            <el.Box width={w - 1} height={1} flexDirection="row" overflow="hidden" backgroundColor={r.bg} hover={{ backgroundColor: hot }}>
              {r.segs.map(s => (
                <el.Text color={s.color} dimColor={s.dim} bold={s.bold} hover={{ color: C.ink }}>
                  {s.text}
                </el.Text>
              ))}
            </el.Box>
          ))}
        </el.Box>
      </el.Button>
    </el.Box>
  )
}

/** Quante file di finestre ha la griglia, ognuna alta due righe. */
export const gridRows = (width: number, count: number): number => Math.ceil(count / gridShape(width).cols)

/**
 * La griglia, una fila di finestre dopo l'altra: il nome su una tinta del
 * colore della sezione, e sotto il valore; quelle aperte hanno il valore su una
 * tinta più accesa. `gap` lascia una riga vuota fra una fila e l'altra.
 */
export function gridLines(el: Els, width: number, tiles: Tile[], open: readonly string[], press: (id: string) => void, gap: boolean): RenderElement[] {
  const { cols, w } = gridShape(width)
  const out: RenderElement[] = []
  for (let i = 0; i < tiles.length; i += cols) {
    if (i > 0 && gap)
      out.push(
        <el.Box key={`grid:gap:${i}`} height={1}>
          <el.Text> </el.Text>
        </el.Box>,
      )
    out.push(
      <el.Box key={`grid:${i}`} flexDirection="row" height={2} overflow="hidden">
        {tiles.slice(i, i + cols).flatMap((t, j) => [
          ...(j > 0
            ? [
                <el.Box width={1} height={2}>
                  <el.Text> </el.Text>
                </el.Box>,
              ]
            : []),
          tileBox(el, t, w, open.includes(t.id), () => press(t.id)),
        ])}
      </el.Box>,
    )
  }
  return out
}

/** Gli avvisi sopra la griglia, una riga ciascuno, a tutta larghezza: un clic apre la sezione. */
export function alertLines(el: Els, width: number, alerts: Alert[]): RenderElement[] {
  const open = 'open ›'
  return alerts.map(a => {
    const text = fit(a.text, Math.max(1, width - len(a.icon) - len(open) - 5))
    const gap = Math.max(1, width - 1 - len(a.icon) - 1 - len(text) - len(open) - 1)
    return (
      <el.Box key={`alert-row:${a.key}`} flexDirection="row" height={1} overflow="hidden" backgroundColor={a.ground}>
        <el.Button key={`alert:${a.key}`} plain label={a.text} onPress={a.press}>
          <el.Text color={a.color} bold backgroundColor={a.ground}>{` ${a.icon} `}</el.Text>
          <el.Text color={a.color === C.alertInk ? C.alertInk : C.ink} backgroundColor={a.ground}>
            {text}
          </el.Text>
          <el.Text backgroundColor={a.ground}>{' '.repeat(gap)}</el.Text>
          <el.Text color={a.color} bold backgroundColor={a.ground}>
            {open}
          </el.Text>
          <el.Text backgroundColor={a.ground}> </el.Text>
        </el.Button>
      </el.Box>
    )
  })
}

/** La riga sotto la griglia quando nessuna finestra è aperta. */
export function hintLine(el: Els, width: number): RenderElement {
  return (
    <el.Box key="grid:hint" height={1} overflow="hidden">
      <el.Text dimColor>{fit(' Click a window to open it below.', width)}</el.Text>
    </el.Box>
  )
}
