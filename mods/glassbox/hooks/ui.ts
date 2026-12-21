import type { Elements, EngineInterface, RenderElement } from 'claude-code'

export { cell, fit } from './vendor/turns'

// Gli elementi delle due superfici che il pannello disegna.
export type Els = Elements['terminal'] | Elements['desktop']

// Una riga di sezione, creata solo se cade nella finestra visibile.
export type Line = (el: Els) => RenderElement

/** Ridisegna il pannello: l'unico `ui.render` di questo mod. */
export function redraw($: EngineInterface): void {
  $.ui.invalidate('ui.render')
}

export const len = (text: string): number => Array.from(text).length

// Un testo del pannello non prende caratteri di controllo oltre a tab e a capo:
// uno solo, e il motore rifiuta l'albero intero e il pannello resta vuoto (in pi
// arriverebbe com'è al terminale). Molti testi vengono da fuori: l'output di un
// comando `!` (un editor che non parte scrive le sue sequenze di escape), un
// prompt incollato, un messaggio di commit, un nome di file, gli appunti.
const CONTROL = /[\x00-\x08\x0b-\x1f\x7f-\x9f]/
const CONTROLS = /[\x00-\x08\x0b-\x1f\x7f-\x9f]/g
// Le sequenze di escape del terminale: CSI (colori, cursore, modi), OSC
// (titoli, link) e quelle di uno o due caratteri dopo ESC (`ESC(B`, `ESC=`).
const ESCAPES = /\x1b\[[0-?]*[ -/]*[@-~]|\x9b[0-?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[ -/]*[0-~]/g

/** `text` senza sequenze di escape, `\r\n` come a capo e ogni altro carattere di controllo come U+FFFD. */
export const plain = (text: string): string =>
  CONTROL.test(text) ? text.replace(ESCAPES, '').replace(/\r\n?/g, '\n').replace(CONTROLS, '\ufffd') : text

/** `text` in una riga: senza escape, gli spazi e gli a capo di fila come uno spazio. */
export const oneLine = (text: string): string => plain(text.replace(ESCAPES, '').replace(/\s+/g, ' ').trim())

// Gli elementi che portano testo: i figli stringa, e l'etichetta del pulsante.
const WITH_TEXT = new Set(['Box', 'Text', 'Button'])
// Un'etichetta non va a capo: nemmeno tab e a capo.
const LABEL_CONTROL = /[\x00-\x1f\x7f-\x9f]/

/**
 * L'albero com'è, con i testi ripuliti da `plain` e le etichette dei pulsanti
 * da `oneLine`: l'ultima difesa prima del motore, per un testo da fuori che
 * nessuno ha pulito. Rifà solo i nodi che cambiano; `Code` e `Input` hanno le
 * loro regole e restano come sono.
 */
export function safeTree<T>(node: T): T {
  if (typeof node === 'string') return plain(node) as T
  if (Array.isArray(node)) {
    const out = node.map(safeTree)
    return (out.some((c, i) => c !== node[i]) ? out : node) as T
  }
  if (!node || typeof node !== 'object') return node
  const el = node as { type?: unknown; props?: Record<string, unknown>; children?: unknown }
  if (typeof el.type !== 'string' || !WITH_TEXT.has(el.type)) return node
  const label = el.type === 'Button' ? el.props?.label : undefined
  const props = typeof label === 'string' && LABEL_CONTROL.test(label) ? { ...el.props, label: oneLine(label) } : el.props
  const children = safeTree(el.children)
  return props === el.props && children === el.children ? node : ({ ...el, props, children } as T)
}

// Il colore d'accento e il fondo della riga selezionata, come in VS Code.
export const ACCENT = '#59a4f9'
export const SELECTED_BG = 'ansi256(237)'

/** `2h`, `3d`, `Oct 12`: quanto tempo fa, per i commit. */
export const ago = (ms: number, now: number): string => {
  const s = (now - ms) / 1000
  if (s < 60) return 'now'
  if (s < 3600) return `${Math.floor(s / 60)}m`
  if (s < 86_400) return `${Math.floor(s / 3600)}h`
  if (s < 7 * 86_400) return `${Math.floor(s / 86_400)}d`
  const d = new Date(ms)
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
  return s < 365 * 86_400 ? `${months[d.getMonth()]} ${d.getDate()}` : String(d.getFullYear())
}

/** `text` a capo in righe di `w` colonne, tra le parole quando si può. */
export function wrapText(text: string, w: number): string[] {
  const chars = Array.from(text)
  const out: string[] = []
  let start = 0
  while (chars.length - start > w) {
    let cut = -1
    for (let k = start + w; k > start; k--) {
      if (chars[k] === ' ') {
        cut = k
        break
      }
    }
    if (cut < 0) {
      out.push(chars.slice(start, start + w).join(''))
      start += w
    } else {
      out.push(chars.slice(start, cut).join(''))
      start = cut + 1
    }
  }
  out.push(chars.slice(start).join(''))
  return out
}
