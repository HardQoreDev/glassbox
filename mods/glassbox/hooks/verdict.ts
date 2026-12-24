// Il verdetto di CONTEXT: è ora di compattare? cosa pesa? Claude gira in tondo?
// Sono segnali contati sull'ultima richiesta (risposte vecchie, copie in più,
// lo stesso errore più volte), non un giudizio sul lavoro: per questo quando
// Claude si ripete la finestra dice `may be`. Qui ci sono anche i testi che i
// pulsanti scrivono nel prompt: partono solo quando la persona preme Invio.
import type { SessionContextBreakdown } from 'claude-code'

import type { Item } from './anatomy'
import { FULL_SHARE, LONG_LOOP, PRELOAD_SHARE, PRELOAD_TOKENS, UNUSED_MIN_REQUESTS, reclaimable, weightsOf } from './stats'
import type { Calls, Seen } from './stats'
import { oneLine } from './ui'
import type { Ledger } from './vendor/turns'

// È ora di compattare quando almeno metà della conversazione, e tanti token così,
// si può togliere. Più severo dei consigli di stats: provate su sessioni vere,
// le loro soglie accendevano l'avviso in gran parte delle richieste.
export const COMPACT_TOKENS = 50_000
export const COMPACT_SHARE = 0.5
// Lo stesso errore dallo stesso comando tante volte di fila è un giro a vuoto.
export const SAME_ERROR = 3
// Lo stesso file riscritto tante volte per un prompt solo.
export const SAME_FILE = 6
// Sotto questi token una voce non vale una riga.
const MIN_WEIGHT = 1_000
const MAX_WEIGHS = 3
const TASK_W = 80
const WRITERS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit'])

export type State = 'none' | 'good' | 'compact' | 'full' | 'circles'
/** Una voce che pesa: cos'è, perché è lì, e se si può togliere. `at` è il blocco che un clic apre. */
export type Weigh = { name: string; why: string; tokens: number; isWaste: boolean; at?: { message: number; block: number } }
export type Sign = { level: 'bad' | 'warn' | 'info' | 'good'; text: string }
export type Verdict = {
  state: State
  title: string
  text: string
  /** La richiesta letta. */
  n?: number
  weighs: Weigh[]
  signs: Sign[]
  /** Quello che si ripete, per chiedere un'altra strada. */
  stuck?: { what: string; times: number }
}

/** `31k`, `1.2M`: i token senza decimali, per una frase. */
export const roundTokens = (n: number): string => (n < 1_000 ? String(Math.round(n)) : n < 999_500 ? `${Math.round(n / 1_000)}k` : `${(n / 1_000_000).toFixed(1)}M`)

type Group = { items: Item[]; tokens: number }

const subjectOf = (x: Item): string => `${x.tool ?? ''}\u0000${x.on ?? x.label}`

function groupsOf(items: Iterable<Item>, tok: (x: Item) => number): Group[] {
  const groups = new Map<string, Group>()
  for (const x of items) {
    const g = groups.get(subjectOf(x)) ?? { items: [], tokens: 0 }
    g.items.push(x)
    g.tokens += tok(x)
    groups.set(subjectOf(x), g)
  }
  return [...groups.values()].sort((a, b) => b.tokens - a.tokens)
}

const heaviest = (items: readonly Item[]): { message: number; block: number } => {
  const x = items.reduce((a, b) => (b.chars > a.chars ? b : a))
  return { message: x.message, block: x.block }
}

const NOUN: Record<string, string> = { Bash: 'runs', Read: 'reads' }

/** Le voci che pesano: prima quello che si può togliere, il resto riempie le righe che avanzano. */
function weighsOf(all: readonly Item[], reclaim: ReturnType<typeof reclaimable>, tok: (x: Item) => number, unused: Weigh[], preloaded: number | undefined, isPreloadHeavy: boolean): Weigh[] {
  const copies = new Set(reclaim.copies)
  const failed = new Set(reclaim.failed)
  const groups = groupsOf(reclaim.all, tok)
  const waste = groups.map((g): Weigh => {
    const first = g.items[0]!
    const name = first.short ?? first.label
    // Il motivo è quello che pesa di più; ogni risposta conta per uno solo.
    const copied = g.items.filter(x => copies.has(x))
    const wrong = g.items.filter(x => !copies.has(x) && failed.has(x))
    const old = g.items.filter(x => !copies.has(x) && !failed.has(x))
    const weight = (l: readonly Item[]) => l.reduce((s, x) => s + tok(x), 0)
    const base = { tokens: g.tokens, isWaste: true, at: heaviest(g.items) }
    if (weight(copied) > 0 && weight(copied) >= Math.max(weight(wrong), weight(old))) {
      const times = all.filter(x => x.kind === 'results' && subjectOf(x) === subjectOf(first)).length
      return { ...base, name: `${name}, ${first.tool === 'Read' ? 'read' : 'run'} ${times} times`, why: `${copied.length} extra ${copied.length === 1 ? 'copy' : 'copies'}` }
    }
    const isWrong = weight(wrong) > weight(old)
    const n = g.items.length
    return { ...base, name: n > 1 ? `${name}, ${n} ${isWrong ? 'failed' : 'old'} ${NOUN[first.tool ?? ''] ?? 'results'}` : name, why: isWrong ? 'failed output' : 'old output' }
  })
  const top = [...waste, ...unused].filter(x => x.tokens >= MIN_WEIGHT).sort((a, b) => b.tokens - a.tokens)
  const shown = top.slice(0, MAX_WEIGHS)
  // Tante risposte piccole insieme pesano più dell'ultima voce: si dicono in una riga sola.
  const kept = new Set(top.slice(0, MAX_WEIGHS - 1))
  const rest = waste.filter(x => !kept.has(x))
  const restTokens = rest.reduce((s, x) => s + x.tokens, 0)
  if (rest.length > 1 && restTokens >= MIN_WEIGHT && restTokens > (shown[kept.size]?.tokens ?? 0))
    shown.splice(kept.size, 1, { name: `${rest.length} ${kept.size ? 'other ' : ''}old results`, why: 'small ones, together', tokens: restTokens, isWaste: true })
  if (shown.length >= MAX_WEIGHS) return shown
  // Il resto: quello che c'è prima della prima domanda, e le risposte ancora buone.
  const live = groupsOf(all.filter(x => x.kind === 'results' && !reclaim.all.has(x)), tok).map((g): Weigh => ({ name: g.items[0]!.short ?? g.items[0]!.label, why: 'in use', tokens: g.tokens, isWaste: false, at: heaviest(g.items) }))
  const start: Weigh[] = preloaded === undefined ? [] : [{ name: 'loaded at the start', why: isPreloadHeavy ? 'a lot: see details' : 'normal', tokens: preloaded, isWaste: isPreloadHeavy }]
  const more = [...start, ...live].filter(x => x.tokens >= MIN_WEIGHT).sort((a, b) => b.tokens - a.tokens)
  return [...shown, ...more.slice(0, MAX_WEIGHS - shown.length)]
}

/** Se Claude si ripete da quando la persona ha scritto: `steps` sono le richieste già risposte di questo prompt. */
function signsOf(items: readonly Item[], steps: number, requests: number): { signs: Sign[]; stuck?: { what: string; times: number } } {
  // Quante volte di fila la stessa cosa è finita con lo stesso errore; un successo azzera.
  const streaks = new Map<string, { what: string; error?: string; times: number; age: number }>()
  for (const x of items) {
    if (x.kind !== 'results') continue
    const was = streaks.get(subjectOf(x))
    streaks.set(subjectOf(x), { what: x.short ?? x.label, error: x.error, times: x.error === undefined ? 0 : was?.error === x.error ? was.times + 1 : 1, age: x.age })
  }
  const stuck = [...streaks.values()].filter(s => s.times >= SAME_ERROR && s.age < steps).sort((a, b) => b.times - a.times)[0]
  const edits = new Map<string, { what: string; times: number }>()
  for (const x of items) {
    if (x.kind !== 'calls' || x.age >= steps || !WRITERS.has(x.tool ?? '') || !x.on) continue
    edits.set(x.on, { what: x.short ?? x.label, times: (edits.get(x.on)?.times ?? 0) + 1 })
  }
  const edited = [...edits.values()].filter(e => e.times >= SAME_FILE).sort((a, b) => b.times - a.times)[0]
  const signs: Sign[] = [stuck ? { level: 'bad', text: `${stuck.what}: same error ${stuck.times} times in a row` } : { level: 'good', text: 'no repeated errors' }]
  if (edited) signs.push({ level: 'warn', text: `${edited.what}: edited ${edited.times} times for one prompt` })
  if (requests > LONG_LOOP) signs.push({ level: 'info', text: `${requests} requests for one prompt` })
  if (signs.length === 1 && !stuck) signs.push({ level: 'good', text: 'no loops' })
  return { signs, ...(stuck ? { stuck: { what: stuck.what, times: stuck.times } } : {}) }
}

const nothing = (text: string): Verdict => ({ state: 'none', title: 'Nothing to say yet', text, weighs: [], signs: [] })

/** Il verdetto sull'ultima richiesta. `compactedAt` è la richiesta dopo la quale la conversazione è stata compattata. */
export function verdictOf(l: Ledger, calls: Calls, breakdown?: SessionContextBreakdown, seen: Seen = {}, compactedAt?: number): Verdict {
  const done = l.turns.filter(t => t.input !== undefined)
  const last = done.at(-1)
  // Come la status line: quello che si è mandato, senza la risposta, sulla finestra del modello.
  const used = last?.input
  if (!last || used === undefined) return nothing('The verdict comes after the first answer.')
  if (compactedAt !== undefined && last.n <= compactedAt) return nothing('Just compacted: the verdict comes with the next request.')
  const window = l.window ?? breakdown?.rawMaxTokens
  const limit = breakdown?.autoCompactThreshold ?? window
  const isFull = limit !== undefined && used > limit * FULL_SHARE
  const inUse = `${roundTokens(used)}${window ? ` of ${roundTokens(window)}` : ''} in use`
  const full = { state: 'full' as const, title: 'The context is getting full', text: `${inUse}: compact at a stopping point${limit !== undefined && limit !== window ? `, or it compacts by itself at ${roundTokens(limit)}` : ''}.` }
  if (seen.sent?.n !== last.n || seen.sent.messages.length === 0)
    return isFull ? { ...full, n: last.n, weighs: [], signs: [] } : nothing('Its messages were not seen going out: the verdict comes with the next request.')

  const preloaded = l.baseline ?? l.system
  const { a, sum, tok, conversation } = weightsOf(seen.sent.messages, last.input, preloaded)
  const reclaim = reclaimable(a.items)
  const old = Math.min(used, sum(reclaim.all))
  const servers = new Map<string, { tokens: number; isUsed: boolean }>()
  for (const t of breakdown?.mcpTools ?? []) {
    if (!t.isLoaded) continue
    const s = servers.get(t.serverName)
    servers.set(t.serverName, { tokens: (s?.tokens ?? 0) + t.tokens, isUsed: s?.isUsed === true || (calls.get(t.name)?.count ?? 0) > 0 })
  }
  const unused =
    done.length < UNUSED_MIN_REQUESTS ? [] : [...servers].filter(([, s]) => !s.isUsed).map(([name, s]): Weigh => ({ name: `${name} MCP server`, why: 'never used', tokens: s.tokens, isWaste: true }))
  const isPreloadHeavy = preloaded !== undefined && (preloaded > PRELOAD_TOKENS || (window !== undefined && preloaded > window * PRELOAD_SHARE))
  const { signs, stuck } = signsOf(a.items, last.step, last.step + 1)
  const base = { n: last.n, weighs: weighsOf(a.items, reclaim, tok, unused, preloaded, isPreloadHeavy), signs }

  if (stuck) return { ...base, state: 'circles', title: 'Claude may be going in circles', text: `${stuck.what} failed ${stuck.times} times in a row with the same error.`, stuck }
  if (isFull) return { ...base, ...full }
  if (old >= COMPACT_TOKENS && old >= conversation * COMPACT_SHARE)
    return { ...base, state: 'compact', title: 'Good moment to compact', text: `${roundTokens(old)} of ${roundTokens(used)} is old or repeated output.` }
  return { ...base, state: 'good', title: 'Keep going', text: `${inUse}, nothing worth compacting yet.` }
}

const listed = (names: readonly string[]): string => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`)

/** Il comando che `compact` scrive nel prompt: cosa tenere e cosa buttare, in una riga. */
export function compactText(v: Verdict, task: string | undefined, files: readonly string[]): string {
  const one = task ? oneLine(task) : ''
  const cut = one.length > TASK_W ? `${one.slice(0, TASK_W - 1)}…` : one
  const keep = [cut ? `the task (${cut})` : 'the task', 'the decisions taken', ...(files.length ? [`the changes to ${listed(files.slice(0, 4).map(oneLine))}${files.length > 4 ? ` and ${files.length - 4} more files` : ''}`] : []), 'the latest result of each command']
  const drop = v.weighs.filter(w => w.isWaste && w.at).map(w => w.name)
  return `/compact Keep ${listed(keep)}. Drop the old output${drop.length ? `: ${drop.join('; ')}` : ''}.`
}

/** Quello che `start fresh` scrive nel prompt: Claude prepara il riassunto da cui ripartire. */
export const freshText = (clear: string): string =>
  `Write a brief to restart this work in a new session, at most 12 lines in one code block: the goal, the decisions taken, the state now, the files that matter, what comes next. I will run ${clear} and paste it.`

/** Quello che `new approach` scrive nel prompt. */
export const approachText = (stuck: { what: string; times: number }): string =>
  `Stop: ${stuck.what} has failed ${stuck.times} times in a row with the same error. Before changing anything else, list what you tried and what each attempt rules out, then propose a different approach.`
