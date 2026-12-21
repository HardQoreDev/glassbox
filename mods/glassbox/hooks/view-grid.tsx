// La vista a griglia: una finestra per sezione, che dice una cosa sola (CONTEXT
// 42%, SESSIONS quanto resta alla cache di questa sessione, FILES quanti file
// sono cambiati...). Un clic apre la sezione sotto la griglia, un altro la
// chiude. Sopra la griglia, solo gli avvisi che chiedono qualcosa: un file che
// due sessioni stanno cambiando, una sessione che aspetta una risposta.
//
// I colori delle finestre sono scritti tutti, testo compreso: lo sfondo di una
// finestra è scuro anche in un terminale chiaro, e il testo del terminale non
// ci si leggerebbe.
import type { RenderElement } from 'claude-code'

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

// Il fondo su cui si mescolano le tinte, il testo chiaro delle finestre.
const GROUND = '#0d1117'
const INK = '#e6edf3'
const DIM = '#9da7b3'
export const TILE_BG = '#161b22'
export const ALERT_BG = '#3b1219'
export const ALERT_INK = '#ffd7d7'
export const WAIT_BG = '#2a2208'

/** Il colore `color` con `share` della sua luce, sul fondo scuro. */
export function tint(color: string, share: number, ground = GROUND): string {
  const rgb = (c: string) => (/^#[0-9a-f]{6}$/i.test(c) ? [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16)) : undefined)
  const a = rgb(color)
  const b = rgb(ground)
  if (!a || !b) return TILE_BG
  return `#${a.map((v, i) => Math.round(v * share + b[i]! * (1 - share)).toString(16).padStart(2, '0')).join('')}`
}

/** Quante finestre per riga, e quanto è larga ognuna: quattro se ci stanno, se no due. */
export function gridShape(width: number): { cols: number; w: number } {
  const cols = width >= 4 * 12 + 3 ? 4 : 2
  return { cols, w: Math.max(6, Math.floor((width - (cols - 1)) / cols)) }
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
    { text: ` ${name}`, color: t.alert ? ALERT_INK : t.color, bold: true },
    { text: ' '.repeat(gap) },
    ...(t.mark ? [{ ...t.mark, bold: true }, { text: ' ' }] : []),
  ]
}

const valueOf = (t: Tile, w: number): Seg[] => pad([{ text: ` ${fit(t.value, Math.max(1, w - 2))}`, color: t.valueColor ?? INK, bold: true }], w)

/**
 * Le righe della griglia: per ogni fila di finestre una riga col nome, su una
 * tinta del colore della sezione, e una col valore; quella aperta ha il valore
 * su una tinta più accesa. `gap` lascia una riga vuota fra una fila e l'altra.
 */
export function gridLines(el: Els, width: number, tiles: Tile[], open: string, press: (id: string) => void, gap: boolean): RenderElement[] {
  const { cols, w } = gridShape(width)
  const out: RenderElement[] = []
  for (let i = 0; i < tiles.length; i += cols) {
    const row = tiles.slice(i, i + cols)
    if (i > 0 && gap)
      out.push(
        <el.Box key={`grid:gap:${i}`} height={1}>
          <el.Text> </el.Text>
        </el.Box>,
      )
    for (const part of ['head', 'value'] as const)
      out.push(
        <el.Box key={`grid:${i}:${part}`} flexDirection="row" height={1} overflow="hidden">
          {row.flatMap((t, j) => {
            const bg = part === 'head' ? (t.alert ? ALERT_BG : tint(t.color, 0.2)) : t.id === open ? tint(t.color, 0.3) : TILE_BG
            const segs = part === 'head' ? headOf(t, w) : valueOf(t, w)
            return [
              ...(j > 0 ? [<el.Text> </el.Text>] : []),
              <el.Box width={w} height={1} overflow="hidden" backgroundColor={bg}>
                <el.Button key={part === 'head' ? `tile:${t.id}` : `tile:${t.id}:value`} plain label={`${t.title}: ${t.value}`} onPress={() => press(t.id)}>
                  {segs.map(s => (
                    <el.Text color={s.color} dimColor={s.dim} bold={s.bold} backgroundColor={bg}>
                      {s.text}
                    </el.Text>
                  ))}
                </el.Button>
              </el.Box>,
            ]
          })}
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
      <el.Box key={`alert:${a.key}`} flexDirection="row" height={1} overflow="hidden" backgroundColor={a.ground}>
        <el.Button key={`alert:${a.key}`} plain label={a.text} onPress={a.press}>
          <el.Text color={a.color} bold backgroundColor={a.ground}>{` ${a.icon} `}</el.Text>
          <el.Text color={a.color === ALERT_INK ? ALERT_INK : INK} backgroundColor={a.ground}>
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
      <el.Text color={DIM}>{fit(' Click a window to open it below; click it again to close it.', width)}</el.Text>
    </el.Box>
  )
}
