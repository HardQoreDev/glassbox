// Il titolo in cima alla barra: GLASSBOX in lettere a mezzi blocchi, con una
// sfumatura dal verde acqua al viola come la luce dentro un vetro, la riga di
// sopra più chiara di quella di sotto. A destra la versione e il motto. In un
// pannello stretto resta una riga sola.
import type { RenderElement } from 'claude-code'

import { C } from './palette'
import { fit, len } from './ui'
import type { Els } from './ui'
import type { Seg } from './view-frame'

const LOGO = ['█▀▀ █   ▄▀█ █▀ █▀ █▄▄ █▀█ ▀▄▀', '█▄█ █▄▄ █▀█ ▄█ ▄█ █▄█ █▄█ █ █']
const MOTTO = 'see inside the agent'
// Le tappe della sfumatura vengono dalla palette: in original verde acqua,
// azzurro, viola; nelle tinte sobrie una sola, e il logo è di un colore.
const rgb = (h: string): number[] => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16))
// La riga di sotto ha questa parte della luce di quella di sopra.
const LOWER = 0.78
// A sinistra come il nome delle sezioni, dopo la loro barretta.
const LEFT = '  '

const hex = (c: number[]) => `#${c.map(v => Math.round(v).toString(16).padStart(2, '0')).join('')}`

/** Il colore al punto `t` (da 0 a 1) della sfumatura, con `light` della sua luce. */
export function shade(t: number, light = 1): string {
  const stops = C.brand.map(rgb)
  if (stops.length < 2) return hex((stops[0] ?? [255, 255, 255]).map(v => v * light))
  const x = Math.max(0, Math.min(1, t)) * (stops.length - 1)
  const i = Math.min(stops.length - 2, Math.floor(x))
  const a = stops[i]!
  const b = stops[i + 1]!
  return hex(a.map((v, k) => (v + (b[k]! - v) * (x - i)) * light))
}

// Una riga di testo colonna per colonna lungo la sfumatura; gli spazi restano spazi.
const gradient = (el: Els, text: string, light: number): RenderElement[] => {
  const chars = Array.from(text)
  return chars.map((ch, i) => (ch === ' ' ? <el.Text> </el.Text> : <el.Text color={shade(i / Math.max(1, chars.length - 1), light)}>{ch}</el.Text>))
}

// Il menù delle sezioni, sotto il motto.
const MENU = '≡ sections'

/** Il pezzo a sinistra dell'ultima riga del titolo, e cosa fa un clic. */
export type Badge = { segs: Seg[]; label: string; onPress: () => void }

/** Le due viste del pannello: le finestre in griglia o le sezioni una sotto l'altra. */
export type PaneView = 'grid' | 'list'
export type Views = { current: PaneView; set: (view: PaneView) => void; color: string }
const VIEWS: PaneView[] = ['grid', 'list']
const VIEWS_W = len(VIEWS.join(' · '))

/**
 * Le righe del titolo, l'ultima a staccarlo dalle sezioni: con `onMenu` porta
 * a destra, se ci sta, il pulsante che apre il menù delle sezioni; con `badge`
 * a sinistra, tagliato dove serve, un pulsante che dice uno stato (il gruppo).
 */
export function titleLines(el: Els, width: number, version: string, onMenu?: () => void, badge?: Badge, views?: Views): RenderElement[] {
  const tag = version ? `v${version}` : ''
  const logoW = len(LEFT) + len(LOGO[0]!)
  const row = (key: string, left: RenderElement[], leftW: number, right: string, italic: boolean) => (
    <el.Box key={key} flexDirection="row" height={1} overflow="hidden">
      <el.Text>{LEFT}</el.Text>
      {left}
      {right && width - leftW - len(right) >= 2 ? (
        <el.Text dimColor italic={italic}>{`${' '.repeat(width - leftW - len(right))}${right}`}</el.Text>
      ) : (
        <el.Text> </el.Text>
      )}
    </el.Box>
  )
  const menu = onMenu && width - len(MENU) >= len(LEFT)
  // grid · list sta davanti al menù, se c'è posto per tutti e due.
  const toggle = views && menu && width - len(MENU) - VIEWS_W - 3 >= len(LEFT)
  const right = (menu ? len(MENU) : 0) + (toggle ? VIEWS_W + 3 : 0)
  // Il pezzo a sinistra prende quello che resta, staccato di due colonne dal menù.
  const room = Math.max(0, width - len(LEFT) - (menu ? right + 2 : 1))
  const segs: Seg[] = []
  let used = 0
  for (const s of badge?.segs ?? []) {
    if (used >= room) break
    const text = fit(s.text, room - used)
    segs.push({ ...s, text })
    used += len(text)
  }
  const left =
    badge && segs.length ? (
      <el.Button key="title:badge" plain label={badge.label} onPress={badge.onPress}>
        {segs.map(s => (
          <el.Text color={s.color} dimColor={s.dim} bold={s.bold}>
            {s.text}
          </el.Text>
        ))}
      </el.Button>
    ) : undefined
  const blank =
    menu || left ? (
      <el.Box key="title:gap" flexDirection="row" height={1} overflow="hidden">
        {left ? <el.Text>{LEFT}</el.Text> : undefined}
        {left}
        <el.Text>{' '.repeat(Math.max(1, width - (left ? len(LEFT) + used : 0) - right))}</el.Text>
        {toggle
          ? VIEWS.flatMap((v, i) => [
              ...(i ? [<el.Text dimColor>{' · '}</el.Text>] : []),
              <el.Button key={`title:view-${v}`} plain label={v === 'grid' ? 'Grid view' : 'List view'} onPress={() => views.set(v)}>
                <el.Text color={v === views.current ? views.color : undefined} dimColor={v !== views.current} bold={v === views.current}>
                  {v}
                </el.Text>
              </el.Button>,
            ])
          : undefined}
        {toggle ? <el.Text>{'   '}</el.Text> : undefined}
        {menu ? (
          <el.Button key="title:menu" plain label="Sections" onPress={onMenu}>
            <el.Text dimColor>{MENU}</el.Text>
          </el.Button>
        ) : undefined}
      </el.Box>
    ) : (
      <el.Box key="title:gap" height={1}>
        <el.Text> </el.Text>
      </el.Box>
    )
  if (width < logoW + 1) {
    const word = 'G L A S S B O X'
    return [row('title:0', gradient(el, word, 1), len(LEFT) + len(word), tag, false), blank]
  }
  return [
    row('title:0', gradient(el, LOGO[0]!, 1), logoW, tag, false),
    row('title:1', gradient(el, LOGO[1]!, LOWER), logoW, MOTTO, true),
    blank,
  ]
}
