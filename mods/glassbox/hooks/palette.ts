// Le palette del pannello: i colori di prima (original) e quattro tinte più
// sobrie, da lavoro. Cambiano il colore delle sezioni, l'accento, lo stato e le
// finestre della griglia; il fondo del pannello resta quello del terminale, e
// mist, chiara, è per i terminali con il tema chiaro.
//
// Tutti leggono i colori da `C` mentre disegnano: `usePalette` la riempie con
// quelli della palette scelta, e il disegno dopo li prende. Chi tiene un colore
// in una costante lo ferma a quello di partenza.

export type PaletteId = 'original' | 'night' | 'sand' | 'lavender' | 'mist'

export type Palette = {
  // Il colore di ogni sezione: la barretta, il titolo, la finestra.
  hooks: string
  graph: string
  files: string
  turns: string
  sessions: string
  team: string
  vox: string
  synth: string
  // Il menù e i comandi del pannello; il branch attuale e le cartelle; la guardia.
  accent: string
  link: string
  guard: string
  // Le tappe della sfumatura del logo: una sola, il logo è di un colore.
  brand: string[]
  // Le finestre della griglia: il testo, quello smorzato, il fondo su cui si
  // mescolano le tinte, la riga del valore.
  ink: string
  dim: string
  ground: string
  tile: string
  // La riga del nome, e il valore della finestra aperta: un colore, o quanto
  // del colore della sezione mescolare al fondo.
  head: string | number
  open: string | number
  ok: string
  warn: string
  bad: string
  alertBg: string
  alertInk: string
  waitBg: string
}

// I colori di Glassbox di prima, uno per uno. La finestra aperta prende il 16%
// del colore della sezione: di più, il rosso e il testo smorzato non si leggono.
const ORIGINAL: Palette = {
  hooks: '#4ade80',
  graph: '#59a4f9',
  files: '#f0b429',
  turns: '#a78bfa',
  sessions: '#22d3ee',
  team: '#7ee0a1',
  vox: '#f472b6',
  synth: '#fb923c',
  accent: '#5eead4',
  link: '#59a4f9',
  guard: '#f87171',
  brand: ['#5eead4', '#59a4f9', '#a78bfa'],
  ink: '#e6edf3',
  dim: '#9da7b3',
  ground: '#0d1117',
  tile: '#161b22',
  head: 0.2,
  open: 0.16,
  ok: '#4ade80',
  warn: '#ffb000',
  bad: '#f87171',
  alertBg: '#3b1219',
  alertInk: '#ffd7d7',
  waitBg: '#2a2208',
}

/** Una tinta sobria: le finestre hanno tutte la stessa riga del nome, e il logo è di un colore. */
const sober = (p: Omit<Palette, 'brand' | 'link' | 'guard'> & { brand: string }): Palette => ({ ...p, brand: [p.brand], link: p.graph, guard: p.bad })

export const PALETTES: Record<PaletteId, { label: string; colors: Palette }> = {
  original: { label: 'the colours it started with', colors: ORIGINAL },
  night: {
    label: 'deep blue, azure accent',
    colors: sober({
      hooks: '#93c7a2', graph: '#8db2e3', files: '#d4bd8c', turns: '#aaa8e2', sessions: '#7cc0d6', team: '#8fc8bd', vox: '#cfa6d1', synth: '#d6ac90',
      accent: '#7cb7d9', brand: '#d0dbea', ink: '#e2e8f2', dim: '#9aa6ba', ground: '#10151f', tile: '#161d2a', head: '#1a2230', open: '#243046',
      ok: '#86c09a', warn: '#d9b26f', bad: '#e3968f', alertBg: '#2a1c24', alertInk: '#f1d2cf', waitBg: '#272416',
    }),
  },
  sand: {
    label: 'warm grey, sage accent',
    colors: sober({
      hooks: '#a8c290', graph: '#9fb3ce', files: '#d8bb85', turns: '#bdaad1', sessions: '#93bcc0', team: '#9cc2a8', vox: '#d1a6b3', synth: '#d9a585',
      accent: '#9dbcb0', brand: '#e3d8c6', ink: '#ece6dc', dim: '#aaa194', ground: '#171512', tile: '#1f1c18', head: '#23201b', open: '#302b24',
      ok: '#9cbf8a', warn: '#d9ad62', bad: '#e3917f', alertBg: '#2c1c18', alertInk: '#f2d3ca', waitBg: '#2a2418',
    }),
  },
  lavender: {
    label: 'dark violet, lilac accent',
    colors: sober({
      hooks: '#9cc6a6', graph: '#9aafe5', files: '#d6bb8a', turns: '#b4a3e8', sessions: '#8fbfd6', team: '#92c6bd', vox: '#d4a4cc', synth: '#d9a990',
      accent: '#b4a3e8', brand: '#ddd6f0', ink: '#e8e5f0', dim: '#a49fb5', ground: '#15131c', tile: '#1c1a25', head: '#201d2a', open: '#2b2739',
      ok: '#8fc4a0', warn: '#dab26e', bad: '#e5948f', alertBg: '#2c1b24', alertInk: '#f2d1d3', waitBg: '#29231a',
    }),
  },
  mist: {
    label: 'light, for a light terminal',
    colors: sober({
      hooks: '#246640', graph: '#1d5b89', files: '#704e00', turns: '#574796', sessions: '#155d69', team: '#235e4e', vox: '#843366', synth: '#8c4120',
      accent: '#1d5b89', brand: '#1d232b', ink: '#1d232b', dim: '#4f5864', ground: '#eef1f5', tile: '#f9fafc', head: '#e2e7ee', open: '#d6dfea',
      ok: '#246640', warn: '#704e00', bad: '#a0241b', alertBg: '#f9e3e1', alertInk: '#861c14', waitBg: '#f7eccf',
    }),
  },
}

export const PALETTE_IDS = Object.keys(PALETTES) as PaletteId[]

/** I colori di adesso: li legge chi disegna. */
export const C: Palette = { ...ORIGINAL, brand: [...ORIGINAL.brand] }
let current: PaletteId = 'original'

export const paletteNow = (): PaletteId => current

/** Usa la palette `id`; un nome che non c'è (salvato da un'altra versione) vale original. */
export function usePalette(id: unknown): PaletteId {
  current = typeof id === 'string' && id in PALETTES ? (id as PaletteId) : 'original'
  const p = PALETTES[current].colors
  Object.assign(C, p, { brand: [...p.brand] })
  return current
}

/** Il colore `color` con `share` della sua luce, sul fondo della palette. */
export function tint(color: string, share: number, ground = C.ground): string {
  const rgb = (c: string) => (/^#[0-9a-f]{6}$/i.test(c) ? [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16)) : undefined)
  const a = rgb(color)
  const b = rgb(ground)
  if (!a || !b) return C.tile
  return `#${a.map((v, i) => Math.round(v * share + b[i]! * (1 - share)).toString(16).padStart(2, '0')).join('')}`
}

/** Lo sfondo della riga del nome e del valore aperto di una finestra del colore `color`. */
export const headBg = (color: string): string => (typeof C.head === 'number' ? tint(color, C.head) : C.head)
export const openBg = (color: string): string => (typeof C.open === 'number' ? tint(color, C.open) : C.open)

/** Lo sfondo di tutta la finestra sotto il mouse: più acceso di ogni altro, col testo in `C.ink`. */
export const hoverBg = (color: string): string => tint(color, 0.35)

/** Quanto si distinguono due colori, da 1 a 21 (WCAG). */
export function contrast(a: string, b: string): number {
  const lum = (h: string) => {
    const [r, g, bl] = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(x => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4))
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * bl!
  }
  const [x, y] = [lum(a), lum(b)]
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}
